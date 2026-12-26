# DoraHacks submission: copy and paste

**Name:** Axle

**Brief description:** A family backup for the Stellar wallet you already use. If you go silent, or your device is stolen, the person you named can step in. No new wallet, no contract, no custodian.

**Tags:** Stellar, Wallet, Inheritance, Account recovery, Security, CAP-21, Soroban, Zero-knowledge, Post-quantum

**Logo:** `docs/submission/axle-logo.png`

**Video:** upload `docs/submission/axle-demo.mp4` to YouTube, then paste the link.

**GitHub repo:** https://github.com/Dprof-in-tech/axle

**Website:** https://axle-gamma.vercel.app

---

## Description (paste into the editor)

## The problem

If you hold your own Stellar wallet and something happens to you, your family is locked out for good. The only fix today is a recovery phrase on paper, which gives whoever finds it everything, immediately. And if your phone or laptop is stolen, there is no way to lock a classic Stellar account from somewhere else.

Existing answers ask you to move: into a new smart wallet, a custodian, or a contract that holds your funds. Most people will not.

## What Axle does

Axle adds a named family member to the wallet you **already use**.

- **Go silent, and they can step in.** You pick a person and a waiting period (6 months by default). If your wallet does nothing for that long, they can take it over. Anything you do with your wallet, or one tap on "I'm still here", resets the clock.
- **Device stolen, and they can step in at once.** You get a one-time emergency code. With that code and their own wallet, your named person takes over in seconds and your stolen key is switched off.
- **Nothing moves until then.** No deposit, no contract holding funds, no server holding keys. Your family member only needs a private link.

Two optional extras, each using something Stellar shipped in 2026:

- **Private identity check.** Prove you are over 18 from an ID document without showing it to anyone. The browser reads the ID on the device, and a Soroban contract verifies a zero-knowledge proof on chain (Protocol 25 BN254 host functions).
- **Long-term savings vault.** A Soroban contract account opened by an ML-DSA-65 post-quantum key (Protocol 30), with its own check-in clock and a delegated-auth claim (Protocol 27).

## How it works

The core feature uses **no smart contract**. Your wallet pre-signs a handover transaction that adds your family member as a signer. Its CAP-21 preconditions make the Stellar network itself reject it until your account's sequence number has not moved for the chosen period. The signed handover is stored as data entries on your own account, so there is no backend and nothing to lose.

The emergency unlock is a second pre-signed handover with no waiting period. It uses CAP-21 `extraSigners`: Stellar accepts it only with the preimage of a hash (your code) **and** a signature from your named person. It also sets your own key's weight to zero. Both handovers share one sequence number, so using either one retires the other, and editing or cancelling the plan retires both.

## What is new

We looked for an inactivity handover that works on an existing classic Stellar account and found none: SEP-30 recovery relies on servers, and passkey smart wallets mean moving to a new account. Bitcoin wallets such as Liana do inactivity timelocks, but with funds moved into a special script. Axle does it for the account you have today, enforced by the network, with one signature at setup.

## What runs today (Testnet)

Everything in the demo is live on Testnet, and the app prints a receipt link for every transaction.

- Emergency handover accepted with 30 days still on the clock: https://stellar.expert/explorer/testnet/tx/d6057d3b4b78a21c2f69be3637c38eb0993ae5ba903bc61e54dc620dcb072c4b
- Handover signed by a real Varial wallet, accepted after 60 seconds of silence: https://stellar.expert/explorer/testnet/tx/daac97249d365f4f2d60a790f957aee43b74566c48468213942275c9dcdb2bc9
- Identity registry contract: CCMLFZQW27XRZDWMWH5Z6VS2PGZWH7PZFXG53UG7RLHBM7XPIL7LHGK5 (proof verified: https://stellar.expert/explorer/testnet/tx/fd0d815928bfe9633613ad45dc084d744356450cf2f1f5b85ce14746d14653af)
- Example vault contract: CD4YEKDEV7BAOCAKZES7D74CK37L2CIMLLB2WNFPDWD3APL5P6GKTGEU (post-quantum check-in: https://stellar.expert/explorer/testnet/tx/7de0f6de6fb35dd68c75d930a0ab3a0f3e9a6627b6e2f0933d84a2fa1b13a5c4)

Seven test suites cover it, including the refusals: early handover, wrong code, wrong person, retired code, forged or replayed proofs, under-age IDs.

## What is not finished (being upfront)

- Testnet only, not audited.
- The identity check uses a specimen ID and a demo issuer key. No real government signs IDs this way yet; real passport chips need a native app.
- The emergency unlock has been signed with the demo wallet only, not yet with a real Varial extension.
- A thief who can already sign may move funds before the code is used. The emergency unlock saves what is left and locks them out.
- A handover gives the whole account, not a share. Single-owner accounts only.
- The vault's post-quantum key lives in browser storage in the demo.

## How to run

```
pnpm dev
```

Open http://localhost:5173 and click **Try interactive demo**. Or use the live copy at https://axle-gamma.vercel.app. No wallet, keys or environment variables needed.

## Tech

Stellar classic transactions with CAP-21 preconditions, Soroban (Rust, soroban-sdk 30.1), Stellar JS SDK 17.5, circom and snarkjs (Groth16 on BN254), ML-DSA-65, React 19, Vite, TypeScript, Varial (Freighter) wallet SDK.
