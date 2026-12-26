#![no_std]
//! Identity registry.
//!
//! Marks a wallet as "verified adult" when it presents a Groth16
//! zero-knowledge proof (see ../circuits/adult.circom) that an issuer signed a
//! document whose date of birth makes its holder over 18. The date of birth,
//! the document and the signature never reach the chain.
//!
//! The registry trusts two issuer keys, at different levels:
//! - `Signed`: the key that signs ID documents (in the demo, a specimen ID).
//! - `Read`: a key held by the web app, which signs whatever date of birth it
//!   read from a photo. That proves nothing about the document being genuine.

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype,
    crypto::bn254::{Bn254Fr, Bn254G1Affine, Bn254G2Affine},
    vec, Address, BytesN, Env, Vec, U256,
};

pub const VALID_SECS: u64 = 365 * 86_400;
const DAY_SECS: u64 = 86_400;
/// Public inputs of the circuit: today, wallet, issuer key x, issuer key y.
const PUBLIC_INPUTS: u32 = 4;
const TTL_SLACK_LEDGERS: u32 = 17_280;

#[contracterror]
#[derive(Debug, Copy, Clone, PartialEq, Eq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    /// The proof was made for a different day than today.
    StaleDate = 1,
    InvalidProof = 2,
    MalformedKey = 3,
    /// The document was signed by a key this registry does not trust.
    UnknownIssuer = 4,
}

#[contracttype]
#[derive(Clone)]
pub struct VerificationKey {
    pub alpha: Bn254G1Affine,
    pub beta: Bn254G2Affine,
    pub gamma: Bn254G2Affine,
    pub delta: Bn254G2Affine,
    pub ic: Vec<Bn254G1Affine>,
}

#[contracttype]
#[derive(Clone)]
pub struct Proof {
    pub a: Bn254G1Affine,
    pub b: Bn254G2Affine,
    pub c: Bn254G1Affine,
}

/// An issuer's EdDSA public key on Baby Jubjub.
#[contracttype]
#[derive(Clone, PartialEq, Eq)]
pub struct IssuerKey {
    pub x: U256,
    pub y: U256,
}

/// How much a verification is worth.
#[contracttype]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u32)]
pub enum Level {
    /// The date of birth was read from a photo. Nobody vouches for it.
    Read = 1,
    /// The date of birth was signed by the document's issuer.
    Signed = 2,
}

#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Badge {
    pub expires: u64,
    pub level: Level,
}

#[contracttype]
enum DataKey {
    Key,
    SignedIssuer,
    ReadIssuer,
    Verified(Address),
}

#[contractevent]
pub struct IdentityVerified {
    #[topic]
    pub wallet: Address,
    pub expires: u64,
    pub level: Level,
}

#[contract]
pub struct IdentityRegistry;

#[contractimpl]
impl IdentityRegistry {
    pub fn __constructor(
        env: Env,
        key: VerificationKey,
        signed_issuer: IssuerKey,
        read_issuer: IssuerKey,
    ) -> Result<(), Error> {
        if key.ic.len() != PUBLIC_INPUTS + 1 {
            return Err(Error::MalformedKey);
        }
        let storage = env.storage().instance();
        storage.set(&DataKey::Key, &key);
        storage.set(&DataKey::SignedIssuer, &signed_issuer);
        storage.set(&DataKey::ReadIssuer, &read_issuer);
        Ok(())
    }

    /// Checks the proof and marks `wallet` as verified for a year. The wallet
    /// must authorize the call, so nobody else can replace or downgrade its
    /// badge with a proof that names it.
    pub fn verify(
        env: Env,
        wallet: Address,
        proof: Proof,
        today: u32,
        issuer: IssuerKey,
    ) -> Result<Badge, Error> {
        wallet.require_auth();
        let now = env.ledger().timestamp();
        // Yesterday is accepted so that a proof made just before midnight UTC
        // can still be submitted. A date in the future never is: it would let
        // someone a day short of 18 pass.
        let ledger_day = now / DAY_SECS;
        let today_day = u64::from(today);
        if today_day > ledger_day || ledger_day - today_day > 1 {
            return Err(Error::StaleDate);
        }

        let storage = env.storage().instance();
        let signed: IssuerKey = storage.get(&DataKey::SignedIssuer).unwrap();
        let read: IssuerKey = storage.get(&DataKey::ReadIssuer).unwrap();
        let level = if issuer == signed {
            Level::Signed
        } else if issuer == read {
            Level::Read
        } else {
            return Err(Error::UnknownIssuer);
        };

        let inputs = vec![
            &env,
            Bn254Fr::from_u256(U256::from_u32(&env, today)),
            wallet_as_field(&env, &wallet),
            Bn254Fr::from_u256(issuer.x),
            Bn254Fr::from_u256(issuer.y),
        ];
        let key: VerificationKey = storage.get(&DataKey::Key).unwrap();
        if !groth16_holds(&env, key, proof, inputs) {
            return Err(Error::InvalidProof);
        }

        let badge = Badge {
            expires: now + VALID_SECS,
            level,
        };
        let entry = DataKey::Verified(wallet.clone());
        let storage = env.storage().persistent();
        storage.set(&entry, &badge);
        keep(&env, &entry);
        IdentityVerified {
            wallet,
            expires: badge.expires,
            level,
        }
        .publish(&env);
        Ok(badge)
    }

    /// Keeps a wallet's badge and the registry itself from being archived.
    /// Storage can be kept alive for less than a year at a time, so a badge
    /// needs this called once during its life. Anyone may call it.
    pub fn keep_alive(env: Env, wallet: Address) {
        let entry = DataKey::Verified(wallet);
        if env.storage().persistent().has(&entry) {
            keep(&env, &entry);
        }
    }

    /// The wallet's current verification, or nothing if it has none.
    pub fn badge(env: Env, wallet: Address) -> Option<Badge> {
        let badge: Badge = env.storage().persistent().get(&DataKey::Verified(wallet))?;
        (badge.expires > env.ledger().timestamp()).then_some(badge)
    }
}

/// Extends the badge and the registry's own instance and code to the longest
/// lifetime the network allows.
fn keep(env: &Env, entry: &DataKey) {
    let max = env.storage().max_ttl();
    let threshold = max.saturating_sub(TTL_SLACK_LEDGERS);
    env.storage().persistent().extend_ttl(entry, threshold, max);
    env.storage().instance().extend_ttl(threshold, max);
}

/// The wallet as a field element: SHA-256 of its address text, with the top
/// byte cleared so that it is below the field modulus.
fn wallet_as_field(env: &Env, wallet: &Address) -> Bn254Fr {
    let mut digest = env.crypto().sha256(&wallet.to_string().to_bytes()).to_array();
    digest[0] = 0;
    Bn254Fr::from_bytes(BytesN::from_array(env, &digest))
}

fn groth16_holds(env: &Env, key: VerificationKey, proof: Proof, inputs: Vec<Bn254Fr>) -> bool {
    let bn = env.crypto().bn254();
    let mut vk_x = key.ic.get_unchecked(0);
    for (input, point) in inputs.iter().zip(key.ic.iter().skip(1)) {
        vk_x = bn.g1_add(&vk_x, &bn.g1_mul(&point, &input));
    }
    bn.pairing_check(
        vec![env, -proof.a, key.alpha, vk_x, proof.c],
        vec![env, proof.b, key.beta, key.gamma, key.delta],
    )
}
