#![no_std]
//! Post-quantum inheritance vault.
//!
//! The vault is a Soroban contract account. Its owner authorizes with an
//! ML-DSA-65 key (CAP-87) and every owner authorization resets an inactivity
//! timer. Once the timer runs out, the heir can move the funds with an
//! ordinary Stellar key, either through CAP-71 delegated auth or `claim`.

use soroban_sdk::{
    auth::{Context, CustomAccountInterface},
    contract, contracterror, contractevent, contractimpl, contracttype,
    crypto::Hash,
    symbol_short,
    token::TokenClient,
    Address, Bytes, BytesN, Env, TryFromVal, Vec,
};

/// Encoded ML-DSA-65 public key size (FIPS 204).
pub const PUBLIC_KEY_LEN: usize = 1952;
/// Encoded ML-DSA-65 signature size (FIPS 204).
pub const SIGNATURE_LEN: usize = 3309;
/// FIPS 204 context string. Owner signatures made for any other application
/// (or with the default empty context) do not verify here.
pub const CONTEXT: &[u8] = b"inheritance-vault/v1";
/// Shortest accepted inactivity period.
pub const MIN_TIMEOUT_SECS: u64 = 30;
/// Roughly one day of ledgers. Skips TTL bumps that would add less than this.
const TTL_SLACK_LEDGERS: u32 = 17_280;

#[contracterror]
#[derive(Debug, Copy, Clone, PartialEq, Eq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    /// The owner's inactivity period has not run out yet.
    OwnerStillActive = 1,
    /// The authorization must carry the heir, and only the heir, as delegate.
    NotTheHeir = 2,
    /// The heir may only authorize token transfers out of the vault.
    HeirActionNotAllowed = 3,
    TimeoutTooShort = 4,
    InvalidHeir = 5,
    NothingToClaim = 6,
}

#[contracttype]
#[derive(Clone)]
enum DataKey {
    Owner,
    Heir,
    Timeout,
    LastHeartbeat,
}

#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Status {
    pub heir: Address,
    pub is_claimable: bool,
    pub last_heartbeat: u64,
    pub seconds_remaining: u64,
    pub timeout_secs: u64,
}

/// The owner authorized something, so the timer restarted.
#[contractevent]
pub struct Heartbeat {
    pub at: u64,
}

#[contractevent]
pub struct PolicyUpdated {
    #[topic]
    pub heir: Address,
    pub timeout_secs: u64,
}

/// The heir's authority was accepted after the timer ran out.
#[contractevent]
pub struct HeirAuthorized {
    #[topic]
    pub heir: Address,
    pub at: u64,
}

#[contract]
pub struct InheritanceVault;

#[contractimpl]
impl InheritanceVault {
    pub fn __constructor(
        env: Env,
        owner: BytesN<PUBLIC_KEY_LEN>,
        heir: Address,
        timeout_secs: u64,
    ) -> Result<(), Error> {
        env.storage().instance().set(&DataKey::Owner, &owner);
        set_policy(&env, &heir, timeout_secs)?;
        record_heartbeat(&env);
        Ok(())
    }

    /// Owner only. Proves the owner is still around; moves nothing.
    pub fn heartbeat(env: Env) {
        // `__check_auth` records the heartbeat for every owner authorization,
        // and rejects the heir for calls to the vault itself.
        env.current_contract_address().require_auth();
    }

    /// Owner only. Replaces the heir and the inactivity period.
    pub fn update_policy(env: Env, heir: Address, timeout_secs: u64) -> Result<(), Error> {
        // Must stay first: `__check_auth` writes to instance storage in its own
        // frame, so nothing may be loaded in this frame before it has run.
        env.current_contract_address().require_auth();
        set_policy(&env, &heir, timeout_secs)?;
        PolicyUpdated { heir, timeout_secs }.publish(&env);
        Ok(())
    }

    /// Heir only, after the timer ran out. Sends the vault's whole balance of
    /// `token` to the heir. Unlike delegated auth, this is a plain call that
    /// any existing wallet can sign.
    pub fn claim(env: Env, token: Address) -> Result<i128, Error> {
        let heir: Address = get(&env, &DataKey::Heir);
        heir.require_auth();
        require_claimable(&env)?;

        let vault = env.current_contract_address();
        let client = TokenClient::new(&env, &token);
        let amount = client.balance(&vault);
        if amount <= 0 {
            return Err(Error::NothingToClaim);
        }
        HeirAuthorized {
            heir: heir.clone(),
            at: env.ledger().timestamp(),
        }
        .publish(&env);
        client.transfer(&vault, &heir, &amount);
        Ok(amount)
    }

    pub fn get_status(env: Env) -> Status {
        let deadline = deadline(&env);
        let now = env.ledger().timestamp();
        Status {
            heir: get(&env, &DataKey::Heir),
            is_claimable: now >= deadline,
            last_heartbeat: get(&env, &DataKey::LastHeartbeat),
            seconds_remaining: deadline.saturating_sub(now),
            timeout_secs: get(&env, &DataKey::Timeout),
        }
    }

    pub fn owner(env: Env) -> BytesN<PUBLIC_KEY_LEN> {
        get(&env, &DataKey::Owner)
    }

    /// Anyone may pay to keep the vault's state live. Changes nothing else.
    pub fn extend_ttl(env: Env) {
        bump_ttl(&env);
    }
}

#[contractimpl]
impl CustomAccountInterface for InheritanceVault {
    /// The owner's ML-DSA-65 signature, or nothing (void) when the heir
    /// authorizes as a CAP-71 delegate.
    type Signature = Option<BytesN<SIGNATURE_LEN>>;
    type Error = Error;

    #[allow(non_snake_case)]
    fn __check_auth(
        env: Env,
        signature_payload: Hash<32>,
        signature: Self::Signature,
        auth_contexts: Vec<Context>,
    ) -> Result<(), Error> {
        match signature {
            Some(signature) => check_owner(&env, signature_payload, signature),
            None => check_heir(&env, auth_contexts),
        }
    }
}

fn check_owner(
    env: &Env,
    payload: Hash<32>,
    signature: BytesN<SIGNATURE_LEN>,
) -> Result<(), Error> {
    let owner: BytesN<PUBLIC_KEY_LEN> = get(env, &DataKey::Owner);
    // Traps when the signature is not valid.
    env.crypto().ml_dsa_65_verify(
        &owner,
        &payload.into(),
        &signature,
        &Bytes::from_slice(env, CONTEXT),
    );
    record_heartbeat(env);
    Ok(())
}

fn check_heir(env: &Env, auth_contexts: Vec<Context>) -> Result<(), Error> {
    let heir: Address = get(env, &DataKey::Heir);
    // Delegates are unauthenticated input until `delegate_auth` succeeds.
    let delegates = env.custom_account().get_delegated_signers();
    if delegates.len() != 1 || delegates.first() != Some(heir.clone()) {
        return Err(Error::NotTheHeir);
    }
    require_claimable(env)?;
    for context in auth_contexts.iter() {
        if !is_transfer_from_vault(env, &context) {
            return Err(Error::HeirActionNotAllowed);
        }
    }
    env.custom_account().delegate_auth(&heir);
    HeirAuthorized {
        heir,
        at: env.ledger().timestamp(),
    }
    .publish(env);
    Ok(())
}

fn is_transfer_from_vault(env: &Env, context: &Context) -> bool {
    let vault = env.current_contract_address();
    let Context::Contract(call) = context else {
        return false;
    };
    let from = call
        .args
        .first()
        .and_then(|arg| Address::try_from_val(env, &arg).ok());
    call.contract != vault && call.fn_name == symbol_short!("transfer") && from == Some(vault)
}

fn set_policy(env: &Env, heir: &Address, timeout_secs: u64) -> Result<(), Error> {
    if timeout_secs < MIN_TIMEOUT_SECS {
        return Err(Error::TimeoutTooShort);
    }
    if *heir == env.current_contract_address() {
        return Err(Error::InvalidHeir);
    }
    let storage = env.storage().instance();
    storage.set(&DataKey::Heir, heir);
    storage.set(&DataKey::Timeout, &timeout_secs);
    Ok(())
}

fn record_heartbeat(env: &Env) {
    let at = env.ledger().timestamp();
    env.storage().instance().set(&DataKey::LastHeartbeat, &at);
    bump_ttl(env);
    Heartbeat { at }.publish(env);
}

fn bump_ttl(env: &Env) {
    let max = env.storage().max_ttl();
    env.storage()
        .instance()
        .extend_ttl(max.saturating_sub(TTL_SLACK_LEDGERS), max);
}

fn deadline(env: &Env) -> u64 {
    let last: u64 = get(env, &DataKey::LastHeartbeat);
    last.saturating_add(get(env, &DataKey::Timeout))
}

fn require_claimable(env: &Env) -> Result<(), Error> {
    if env.ledger().timestamp() < deadline(env) {
        return Err(Error::OwnerStillActive);
    }
    Ok(())
}

fn get<T: TryFromVal<Env, soroban_sdk::Val>>(env: &Env, key: &DataKey) -> T {
    // Every key is written by the constructor.
    env.storage().instance().get(key).unwrap()
}

mod test;
