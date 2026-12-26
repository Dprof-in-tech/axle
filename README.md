# Axle

**If you go silent, your family isn't locked out.**

Name a next of kin for the Stellar wallet you already use. If the wallet stays inactive for as long as you choose, they can take it over. Until then nothing moves, nobody else holds your keys, and using your wallet as usual keeps the clock running.

Runs on Stellar Testnet. Test software, not audited: do not use it with real funds.

**Who it is for.** People who hold their own Stellar wallet and whose family would have no way in if they died, lost their recovery phrase, or had their device stolen. Today the family's only route is a recovery phrase written on paper. Axle needs no new wallet, no deposit and no company in the middle, and the family member needs only a link.

**Live demo:** https://axle-gamma.vercel.app (click **Try interactive demo**; no wallet needed).

A 4-minute walkthrough is in [`docs/submission/axle-demo.mp4`](docs/submission/axle-demo.mp4).

## How to run

Needs Node 22.18 or later and pnpm. No environment variables, no accounts, no wallet.

```sh
pnpm dev
```

This installs the web app's dependencies and starts it. The contracts are already deployed on Testnet and their IDs are in the repo, so Rust and the Stellar CLI are only needed to rebuild them (`pnpm build:contract`, `pnpm build:identity`).

Open http://localhost:5173 and click **Try interactive demo**. It needs no wallet: the browser creates two throwaway Testnet wallets, and a switch at the top lets you see your view or the family view.
## What it does

### 1. Next of kin for an existing wallet (no contract, no deposit)

1. The owner picks a next of kin and an inactivity period.
2. Their wallet signs a **handover**: a transaction that adds the next of kin as a signer with full control. Its [CAP-21](https://github.com/stellar/stellar-protocol/blob/master/core/cap-0021.md) preconditions make Stellar reject it until the account's sequence number has not changed for the chosen period.
3. The handover's parameters and signature are stored as two data entries on the owner's own account. The next of kin needs only the owner's address.
4. Every transaction the owner sends restarts the clock. So does the **I'm still here** button.
5. Once the wallet has been silent long enough, anyone can submit the handover. Only the named next of kin gains access, and they can then move the funds to their own wallet.

The owner can change or cancel the plan at any time. Doing so moves the account's sequence number past the old handover, so old copies stop working.

**Emergency unlock for a stolen device (optional).** At setup the owner can also sign a second handover with no waiting period. Stellar only accepts it with two extra things, set as CAP-21 `extraSigners`: an emergency code that only the owner holds (the chain stores its SHA-256), and a signature from the named family member. It also sets the owner's key weight to zero, so whoever holds the stolen device can no longer sign. The code is shown once and never stored. Both handovers share one sequence number, so using either retires the other.

### 2. Quantum-safe vault (Soroban contract, Protocol 30)

A separate contract account for long-term savings, in [`contract/`](contract/src/lib.rs):

- The owner authorizes with an **ML-DSA-65** post-quantum signature, verified on chain by the [CAP-87](https://github.com/stellar/stellar-protocol/blob/master/core/cap-0087.md) host function. Every owner authorization restarts the timer.
- After the timeout, the next of kin can move the funds with an ordinary Stellar key, either as a [CAP-71](https://github.com/stellar/stellar-protocol/blob/master/core/cap-0071-01.md) delegated signer or through a plain `claim()` call. Before the timeout the contract rejects them.
- The next of kin can only transfer tokens out. They cannot change the policy or reset the timer.

### 3. Private identity check (real zero-knowledge proof)

An account can prove its owner is an adult without revealing their date of birth or showing an ID to anyone.

1. The browser reads a photo of the ID on the device ([`web/src/lib/document.ts`](web/src/lib/document.ts)): the machine-readable lines by OCR, with their check digits, and a QR code carrying the issuer's signature if there is one. The photo is never uploaded, and the OCR engine is served by the app itself.
2. It builds a **Groth16 zero-knowledge proof** ([`circuits/adult.circom`](circuits/adult.circom)): "an issuer signed a document with my date of birth, that date is at least 18 years ago, and this proof was made for this account." The issuer's EdDSA signature is checked inside the proof.
3. A Soroban contract ([`identity/`](identity/src/lib.rs)) verifies the proof with Stellar's BN254 host functions and records the account as verified for a year. The account itself must send the proof, so nobody else can replace or downgrade its badge.

Only the proof, the account, today's date and the issuer's public key reach the chain. The date of birth, document number, photo and signature do not.

There are two levels. **Verified** means the ID carried a signature from an issuer the contract trusts, and the printed details matched it. **Photo only** means the date was just read from a photo, which anyone could edit, so nobody vouches for it.

**What is not real:** the only signed IDs are specimens the app prints itself, signed by a stand-in for a government. No real government's signature is checked. A real version would accept documents that carry one (signed QR codes on some national IDs, or passport chips, which need a phone app with NFC). The trusted setup has one contributor. One ID can verify more than one account: the proof shows that an adult's signed ID exists and that the account asked for the badge, not that the ID belongs to that account's owner. A real version would publish a one-way tag of each document so it could be used once. Nothing judges whether a photo shows a genuine physical document.

## Checked on Testnet

| Check | Command |
|---|---|
| Contract unit tests (13) | `pnpm test:contract` |
| Next of kin plan, end to end | `pnpm test:plan` |
| Vault, end to end | `pnpm test:vault` |
| Identity proofs: real, forged, replayed, under-age, untrusted issuer | `pnpm test:identity` |
| Reading ID documents (logic, no network) | `pnpm --dir web test:document` |
| Emergency unlock: wrong code, wrong person, old code, thief locked out | `pnpm --dir web test:emergency` |
| Cleaning up a leftover extra signer | `pnpm --dir web test:signers` |

Both end-to-end scripts create throwaway accounts and print every transaction hash. One vault run:

| Step | Transaction |
|---|---|
| Vault [`CD4YEKDE…KTGEU`](https://stellar.expert/explorer/testnet/contract/CD4YEKDEV7BAOCAKZES7D74CK37L2CIMLLB2WNFPDWD3APL5P6GKTGEU) created | [`4c2a0ae1`](https://stellar.expert/explorer/testnet/tx/4c2a0ae1c4d04d85b6e3368c03e3ba4809c401411141f66f0bf004735bc39d0c) |
| Early claim rejected on chain (contract error 1, owner still active) | [`8807f084`](https://stellar.expert/explorer/testnet/tx/8807f0841797c9b12ff10756d6ddb5befd6221a7ec512a546858fa5d52b915d7) |
| Heartbeat signed with ML-DSA-65 | [`7de0f6de`](https://stellar.expert/explorer/testnet/tx/7de0f6de6fb35dd68c75d930a0ab3a0f3e9a6627b6e2f0933d84a2fa1b13a5c4) |
| Next of kin claims with delegated auth | [`100c08c4`](https://stellar.expert/explorer/testnet/tx/100c08c4fc77bde9b47f3ced3d80d9c1c7c5a0fb8552181b0019df77c2a02837) |
| Next of kin claims with `claim()` | [`e652ca0a`](https://stellar.expert/explorer/testnet/tx/e652ca0aa36913dfcc533ca0a14ffe8e476361fe48f0cbd8b3a0cb8c57cf3fda) |

Identity registry [`CCMLFZQW…LHGK5`](https://stellar.expert/explorer/testnet/contract/CCMLFZQW27XRZDWMWH5Z6VS2PGZWH7PZFXG53UG7RLHBM7XPIL7LHGK5); a proof from a signed ID verified on chain: [`fd0d8159`](https://stellar.expert/explorer/testnet/tx/fd0d815928bfe9633613ad45dc084d744356450cf2f1f5b85ce14746d14653af).

An emergency handover accepted with 30 days still on the clock, using the code and the family member's signature: [`d6057d3b`](https://stellar.expert/explorer/testnet/tx/d6057d3b4b78a21c2f69be3637c38eb0993ae5ba903bc61e54dc620dcb072c4b).

A handover signed by a real Varial (Freighter) wallet and accepted after 60 seconds of silence: [`daac9724`](https://stellar.expert/explorer/testnet/tx/daac97249d365f4f2d60a790f957aee43b74566c48468213942275c9dcdb2bc9).

## Limits

- **The existing-wallet plan is not post-quantum.** Ordinary Stellar accounts sign with Ed25519. Only the vault uses ML-DSA.
- **The vault's fee payer still signs with Ed25519.** Protocol 30 makes contract account authorization post-quantum, not the transaction envelope.
- **A handover gives the whole wallet.** The next of kin becomes a full signer; partial inheritance is not supported. The owner's key keeps working too.
- **Inactivity is not proof of death.** An owner who simply stops using a wallet will hand it over. Pick a long period.
- **Single-owner wallets only.** Shared wallets and custom signing rules are refused. An owner can remove a leftover extra signer from inside the app.
- **A thief who can sign may still get there first.** Someone holding the owner's unlocked wallet can move the funds, or cancel the plan, before the emergency code is used. The emergency unlock saves what is still there and locks the thief out from then on.
- **The emergency unlock has no undo.** The code plus the named person's wallet take the account immediately and switch the owner's key off. Funds return to the owner only through that person.
- **The emergency unlock has only been signed with the demo wallet**, not yet with a real Varial extension.
- **Names are not on chain.** They live in the browser and in the private link.
- **Browser wallets cannot sign CAP-71 delegated authorizations yet**, so the delegated claim uses a key held by the app. `claim()` works with any wallet.
- **The vault key lives in this browser's storage** in the demo. A real product would derive it from a passkey.
- An account that is merged away and re-created could make an old handover valid again. Not handled.

## Roadmap

Not built yet:

- **Check-in reminders.** A wallet that only holds or stakes sends no transactions, so it looks silent. An optional reminder before the clock runs out would cover that owner. It needs a small server, which could only remind and never move anything.
- **Private proof of funds.** Let a fresh account prove its owner holds at least a given amount elsewhere, without revealing the amount or the other account, using the same proof stack as the identity check.
- **One ID, one account.** Publish a one-way tag of each verified document so it cannot verify a second account.
- **Passkey sign-in** for the vault key, in place of browser storage.
- **Passport chips.** Reading a passport's own signed chip needs a phone app with NFC.

## Layout

```
contract/           Soroban vault contract and tests (Rust, soroban-sdk 30.1)
identity/           Soroban contract that verifies the zero-knowledge proof
circuits/           The proof circuit (circom) and its setup script
web/src/lib/        plan.ts (existing-wallet plan), vault.ts, identity.ts, document.ts, wallet.ts
web/src/pages/      Owner, Kin, Vault and Identity screens (React); owner/ and kin/ hold one file per screen state
web/scripts/        Testnet end-to-end checks
```

## Licence

[MIT](LICENSE)
