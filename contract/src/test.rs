#![cfg(test)]
extern crate std;

use ml_dsa::{ExpandedSigningKey, MlDsa65};
use soroban_sdk::{
    auth::{Context, CustomAccountInterface},
    contract, contractimpl,
    crypto::Hash,
    testutils::{Address as _, Ledger as _},
    token::{StellarAssetClient, TokenClient},
    xdr::{
        self, HashIdPreimage, HashIdPreimageSorobanAuthorization, InvokeContractArgs, Limits,
        ScAddress, ScVal, SorobanAddressCredentials, SorobanAddressCredentialsWithDelegates,
        SorobanAuthorizationEntry, SorobanAuthorizedFunction, SorobanAuthorizedInvocation,
        SorobanCredentials, SorobanDelegateSignature, StringM, VecM, WriteXdr,
    },
    Address, Bytes, BytesN, Env, IntoVal, Val, Vec,
};

use crate::{Error, InheritanceVault, InheritanceVaultClient, CONTEXT, MIN_TIMEOUT_SECS};

const START: u64 = 1_800_000_000;
const TIMEOUT: u64 = 60;
const FUNDS: i128 = 1_000;

type Key = ExpandedSigningKey<MlDsa65>;

/// Stands in for the heir's wallet: approves whatever reaches it.
#[contract]
pub struct HeirAccount;

#[contractimpl]
impl CustomAccountInterface for HeirAccount {
    type Signature = ();
    type Error = Error;
    fn __check_auth(_e: Env, _p: Hash<32>, _s: (), _c: Vec<Context>) -> Result<(), Error> {
        Ok(())
    }
}

/// An heir's wallet that refuses, as it would for a bad signature.
#[contract]
pub struct RefusingAccount;

#[contractimpl]
impl CustomAccountInterface for RefusingAccount {
    type Signature = ();
    type Error = Error;
    fn __check_auth(_e: Env, _p: Hash<32>, _s: (), _c: Vec<Context>) -> Result<(), Error> {
        Err(Error::NotTheHeir)
    }
}

struct Setup {
    env: Env,
    key: Key,
    vault: Address,
    heir: Address,
    token: Address,
}

fn key(seed: u8) -> Key {
    ExpandedSigningKey::from_seed(&[seed; 32].into())
}

fn setup_with_heir(make_heir: fn(&Env) -> Address) -> Setup {
    let env = Env::default();
    env.ledger().set_timestamp(START);
    let key = key(1);
    let heir = make_heir(&env);
    let owner = BytesN::<1952>::from_array(&env, &key.verifying_key().encode().into());
    let vault = env.register(InheritanceVault, (owner, heir.clone(), TIMEOUT));
    let token = env
        .register_stellar_asset_contract_v2(Address::generate(&env))
        .address();
    StellarAssetClient::new(&env, &token)
        .mock_all_auths()
        .mint(&vault, &FUNDS);
    env.set_auths(&[]);
    Setup {
        env,
        key,
        vault,
        heir,
        token,
    }
}

fn setup() -> Setup {
    setup_with_heir(|env| env.register(HeirAccount, ()))
}

fn invocation(contract: &Address, name: &str, args: Vec<Val>) -> SorobanAuthorizedInvocation {
    let args: std::vec::Vec<ScVal> = args
        .iter()
        .map(|a| ScVal::try_from_val_in(args.env(), &a))
        .collect();
    SorobanAuthorizedInvocation {
        function: SorobanAuthorizedFunction::ContractFn(InvokeContractArgs {
            contract_address: contract.try_into().unwrap(),
            function_name: StringM::try_from(name).unwrap().into(),
            args: args.try_into().unwrap(),
        }),
        sub_invocations: VecM::default(),
    }
}

trait FromValIn {
    fn try_from_val_in(env: &Env, v: &Val) -> ScVal;
}
impl FromValIn for ScVal {
    fn try_from_val_in(env: &Env, v: &Val) -> ScVal {
        use soroban_sdk::TryFromVal;
        ScVal::try_from_val(env, v).unwrap()
    }
}

impl Setup {
    fn client(&self) -> InheritanceVaultClient<'_> {
        InheritanceVaultClient::new(&self.env, &self.vault)
    }

    fn token(&self) -> TokenClient<'_> {
        TokenClient::new(&self.env, &self.token)
    }

    fn at(&self, secs_after_start: u64) {
        self.env.ledger().set_timestamp(START + secs_after_start);
    }

    fn sign_as_owner(&self, key: &Key, context: &[u8], call: SorobanAuthorizedInvocation) {
        let nonce = 7;
        let signature_expiration_ledger = 100;
        let preimage = HashIdPreimage::SorobanAuthorization(HashIdPreimageSorobanAuthorization {
            network_id: xdr::Hash(self.env.ledger().network_id().to_array()),
            nonce,
            signature_expiration_ledger,
            invocation: call.clone(),
        });
        let bytes = preimage.to_xdr(Limits::none()).unwrap();
        let payload = self
            .env
            .crypto()
            .sha256(&Bytes::from_slice(&self.env, &bytes))
            .to_array();
        let signature = key.sign_deterministic(&payload, context).unwrap().encode();
        self.env.set_auths(&[SorobanAuthorizationEntry {
            credentials: SorobanCredentials::Address(SorobanAddressCredentials {
                address: (&self.vault).try_into().unwrap(),
                nonce,
                signature_expiration_ledger,
                signature: ScVal::Bytes(signature.to_vec().try_into().unwrap()),
            }),
            root_invocation: call,
        }]);
    }

    fn sign_as_delegates(&self, delegates: &[&Address], call: SorobanAuthorizedInvocation) {
        let mut addresses: std::vec::Vec<ScAddress> =
            delegates.iter().map(|d| (*d).try_into().unwrap()).collect();
        addresses.sort();
        let delegates: std::vec::Vec<_> = addresses
            .into_iter()
            .map(|address| SorobanDelegateSignature {
                address,
                signature: ScVal::Void,
                nested_delegates: VecM::default(),
            })
            .collect();
        self.env.set_auths(&[SorobanAuthorizationEntry {
            credentials: SorobanCredentials::AddressWithDelegates(
                SorobanAddressCredentialsWithDelegates {
                    address_credentials: SorobanAddressCredentials {
                        address: (&self.vault).try_into().unwrap(),
                        nonce: 9,
                        signature_expiration_ledger: 100,
                        signature: ScVal::Void,
                    },
                    delegates: delegates.try_into().unwrap(),
                },
            ),
            root_invocation: call,
        }]);
    }

    fn heartbeat_call(&self) -> SorobanAuthorizedInvocation {
        invocation(&self.vault, "heartbeat", Vec::new(&self.env))
    }

    fn token_call(&self, name: &str, to: &Address, amount: i128) -> SorobanAuthorizedInvocation {
        let args = (self.vault.clone(), to.clone(), amount).into_val(&self.env);
        invocation(&self.token, name, args)
    }

    /// The heir moves `FUNDS` to itself through delegated auth.
    fn delegated_claim(&self, delegates: &[&Address]) -> bool {
        self.sign_as_delegates(delegates, self.token_call("transfer", &self.heir, FUNDS));
        self.token()
            .try_transfer(&self.vault, &self.heir, &FUNDS)
            .is_ok()
    }

    /// `__check_auth` errors reach callers as a generic auth failure; the
    /// vault's own code only shows up in the diagnostic events.
    fn assert_vault_error(&self, expected: Error) {
        let needle = std::format!("Error(Contract, #{})", expected as u32);
        let events = self.env.host().get_diagnostic_events().unwrap();
        assert!(
            events
                .0
                .iter()
                .any(|e| std::format!("{e}").contains(&needle)),
            "no diagnostic event reports {needle}"
        );
    }
}

#[test]
fn starts_with_a_full_timer() {
    let s = setup();
    let status = s.client().get_status();
    assert_eq!(status.heir, s.heir);
    assert_eq!(status.last_heartbeat, START);
    assert_eq!(status.timeout_secs, TIMEOUT);
    assert_eq!(status.seconds_remaining, TIMEOUT);
    assert!(!status.is_claimable);
}

#[test]
fn owner_heartbeat_resets_the_timer() {
    let s = setup();
    s.at(40);
    s.sign_as_owner(&s.key, CONTEXT, s.heartbeat_call());
    s.client().heartbeat();

    let status = s.client().get_status();
    assert_eq!(status.last_heartbeat, START + 40);
    assert_eq!(status.seconds_remaining, TIMEOUT);

    // Past the original deadline, but not the new one.
    s.at(99);
    assert!(!s.delegated_claim(&[&s.heir]));
    s.assert_vault_error(Error::OwnerStillActive);
}

#[test]
fn owner_transfer_also_resets_the_timer() {
    let s = setup();
    let to = Address::generate(&s.env);
    s.at(30);
    s.sign_as_owner(&s.key, CONTEXT, s.token_call("transfer", &to, 100));
    s.token().transfer(&s.vault, &to, &100);
    assert_eq!(s.token().balance(&to), 100);
    assert_eq!(s.client().get_status().last_heartbeat, START + 30);
}

#[test]
fn heartbeat_rejects_missing_wrong_and_foreign_signatures() {
    let s = setup();
    s.at(10);
    assert!(s.client().try_heartbeat().is_err());

    s.sign_as_owner(&key(2), CONTEXT, s.heartbeat_call());
    assert!(s.client().try_heartbeat().is_err());

    // Right key, but signed for some other application.
    s.sign_as_owner(&s.key, b"", s.heartbeat_call());
    assert!(s.client().try_heartbeat().is_err());

    // Right key, but signed for a different call.
    s.sign_as_owner(&s.key, CONTEXT, s.token_call("transfer", &s.heir, 1));
    assert!(s.client().try_heartbeat().is_err());

    assert_eq!(s.client().get_status().last_heartbeat, START);
}

#[test]
fn delegated_claim_opens_exactly_at_the_deadline() {
    let s = setup();
    s.at(TIMEOUT - 1);
    assert!(!s.delegated_claim(&[&s.heir]));
    s.assert_vault_error(Error::OwnerStillActive);
    assert_eq!(s.token().balance(&s.vault), FUNDS);

    s.at(TIMEOUT);
    assert!(s.client().get_status().is_claimable);
    assert!(s.delegated_claim(&[&s.heir]));
    assert_eq!(s.token().balance(&s.heir), FUNDS);
    assert_eq!(s.token().balance(&s.vault), 0);
    // The heir acting is not a sign of life from the owner.
    assert_eq!(s.client().get_status().last_heartbeat, START);
}

#[test]
fn delegated_claim_needs_the_heir_and_nobody_else() {
    let s = setup();
    let stranger = s.env.register(HeirAccount, ());
    s.at(TIMEOUT);
    for delegates in [&[][..], &[&stranger][..], &[&s.heir, &stranger][..]] {
        assert!(!s.delegated_claim(delegates));
        s.assert_vault_error(Error::NotTheHeir);
    }
    assert_eq!(s.token().balance(&s.vault), FUNDS);
}

#[test]
fn delegated_claim_fails_when_the_heirs_own_check_fails() {
    let s = setup_with_heir(|env| env.register(RefusingAccount, ()));
    s.at(TIMEOUT);
    assert!(!s.delegated_claim(&[&s.heir]));
    assert_eq!(s.token().balance(&s.vault), FUNDS);
}

#[test]
fn heir_cannot_touch_the_policy_or_the_timer() {
    let s = setup();
    s.at(TIMEOUT);

    s.sign_as_delegates(&[&s.heir], s.heartbeat_call());
    assert!(s.client().try_heartbeat().is_err());
    s.assert_vault_error(Error::HeirActionNotAllowed);

    let args = (s.heir.clone(), 30u64).into_val(&s.env);
    s.sign_as_delegates(&[&s.heir], invocation(&s.vault, "update_policy", args));
    assert!(s.client().try_update_policy(&s.heir, &30).is_err());
    s.assert_vault_error(Error::HeirActionNotAllowed);
}

#[test]
fn heir_cannot_authorize_other_token_calls() {
    let s = setup();
    s.at(TIMEOUT);
    s.sign_as_delegates(&[&s.heir], s.token_call("burn", &s.heir, 1));
    let args = (s.vault.clone(), 1i128).into_val(&s.env);
    s.sign_as_delegates(&[&s.heir], invocation(&s.token, "burn", args));
    assert!(s.token().try_burn(&s.vault, &1).is_err());
    s.assert_vault_error(Error::HeirActionNotAllowed);
}

#[test]
fn plain_claim_follows_the_same_timer() {
    let s = setup();
    let client = s.client();
    s.at(TIMEOUT - 1);
    assert_eq!(
        client.mock_all_auths().try_claim(&s.token),
        Err(Ok(Error::OwnerStillActive))
    );
    s.at(TIMEOUT);
    s.env.set_auths(&[]);
    assert!(client.try_claim(&s.token).is_err());

    assert_eq!(client.mock_all_auths().claim(&s.token), FUNDS);
    assert_eq!(s.env.auths()[0].0, s.heir);
    assert_eq!(s.token().balance(&s.heir), FUNDS);
    assert_eq!(
        client.mock_all_auths().try_claim(&s.token),
        Err(Ok(Error::NothingToClaim))
    );
}

#[test]
fn owner_who_returns_late_takes_back_control() {
    let s = setup();
    s.at(TIMEOUT + 500);
    assert!(s.client().get_status().is_claimable);
    s.sign_as_owner(&s.key, CONTEXT, s.heartbeat_call());
    s.client().heartbeat();
    assert!(!s.client().get_status().is_claimable);
    assert!(!s.delegated_claim(&[&s.heir]));
}

#[test]
fn owner_can_replace_heir_and_timeout() {
    let s = setup();
    let new_heir = s.env.register(HeirAccount, ());
    s.at(20);
    let args = (new_heir.clone(), 90u64).into_val(&s.env);
    s.sign_as_owner(&s.key, CONTEXT, invocation(&s.vault, "update_policy", args));
    s.client().update_policy(&new_heir, &90);

    let status = s.client().get_status();
    assert_eq!(status.heir, new_heir);
    assert_eq!(status.timeout_secs, 90);
    // Both the policy and the heartbeat from the same call must survive.
    assert_eq!(status.last_heartbeat, START + 20);

    s.at(110);
    assert!(!s.delegated_claim(&[&s.heir]));
    s.assert_vault_error(Error::NotTheHeir);
}

#[test]
fn policy_is_validated() {
    let s = setup();
    let client = s.client();
    assert_eq!(
        client
            .mock_all_auths()
            .try_update_policy(&s.heir, &(MIN_TIMEOUT_SECS - 1)),
        Err(Ok(Error::TimeoutTooShort))
    );
    assert_eq!(
        client
            .mock_all_auths()
            .try_update_policy(&s.vault, &TIMEOUT),
        Err(Ok(Error::InvalidHeir))
    );
    // A huge timeout must not overflow into a claimable vault.
    client.mock_all_auths().update_policy(&s.heir, &u64::MAX);
    assert!(!client.get_status().is_claimable);
}
