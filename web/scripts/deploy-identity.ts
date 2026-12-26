// Deploys the identity registry to Testnet from a throwaway account and
// records its ID for the web app.
import { readFile, writeFile } from 'node:fs/promises';
import { Address, Keypair, Operation, hash } from '@stellar/stellar-sdk';
import { ISSUERS, issuerKey, verificationKey } from '../src/lib/identity.ts';
import { fund, testWallet } from '../src/lib/network.ts';
import { invoke } from '../src/lib/soroban.ts';

const here = (path: string) => new URL(path, import.meta.url);
const deployer = testWallet(Keypair.random());
await fund(deployer.address);
const wasm = new Uint8Array(await readFile(here('../public/identity_registry.wasm')));
const key = JSON.parse(await readFile(here('../../circuits/verification_key.json'), 'utf8'));

const upload = await invoke(deployer, Operation.uploadContractWasm({ wasm }));
if (!upload.outcome.ok) throw new Error(`Upload failed: ${upload.outcome.code}`);
const created = await invoke(
  deployer,
  Operation.createCustomContract({
    address: Address.fromString(deployer.address),
    wasmHash: hash(wasm as never),
    salt: crypto.getRandomValues(new Uint8Array(32)) as never,
    constructorArgs: [verificationKey(key), issuerKey(ISSUERS.signed.publicKey), issuerKey(ISSUERS.read.publicKey)],
  }),
);
if (!created.outcome.ok) throw new Error(`Deploy failed: ${created.outcome.code}`);
const contractId = Address.fromScVal(created.result!).toString();
await writeFile(here('../src/lib/identity.json'), JSON.stringify({ contractId, deployTx: created.outcome.hash }, null, 2) + '\n');
console.log('Identity registry:', contractId, created.outcome.hash);
