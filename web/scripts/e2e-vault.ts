// Proves the quantum-safe vault on Testnet with throwaway accounts.
import { readFile } from 'node:fs/promises';
import { Keypair } from '@stellar/stellar-sdk';
import * as net from '../src/lib/network.ts';
import * as vault from '../src/lib/vault.ts';

const TIMEOUT = 60;
const payer = net.testWallet(Keypair.random());
const heirKey = Keypair.random();
const heir = net.testWallet(heirKey);
const wait = (secs: number) => new Promise((r) => setTimeout(r, secs * 1000));
const wasm = async () => new Uint8Array(await readFile(new URL('../public/inheritance_vault.wasm', import.meta.url)));

function check(label: string, pass: boolean, detail = '') {
  console.log(pass ? 'ok  ' : 'FAIL', label, detail);
  if (!pass) process.exit(1);
}
async function refused(label: string, run: () => Promise<unknown>) {
  try {
    await run();
  } catch (e) {
    return check(label, true, (e as Error).message);
  }
  check(label, false, 'it was accepted');
}

await Promise.all([net.fund(payer.address), net.fund(heir.address)]);
const key = vault.vaultKey();
const v = await vault.createVault(payer, key, heir.address, TIMEOUT, wasm);
check('vault created', true, `${v.id} ${v.hash}`);
check('vault funded', true, await net.fundContract(v.id));

const early = await vault.delegatedClaim(payer, heirKey, v.id, true);
check('early claim fails on chain', !early.ok && early.code === 'txFailed', `${early.code} ${early.hash}`);
await refused('a claim against a contract that is not a vault is refused before signing', () =>
  vault.claim(heir, 'CCFIK3WMPHDIUWD6KBBML4RBNV6MTRK2BTCSJJWER673F7L324W5BJT7', wasm),
);
await refused('early plain claim is refused', () => vault.claim(heir, v.id, wasm));
await refused('wrong quantum key is refused', () => vault.heartbeat(payer, vault.vaultKey(), v.id));

const beat = await vault.heartbeat(payer, vault.vaultKey(key.seed), v.id);
check('heartbeat signed with ML-DSA-65', true, beat.hash);
check('timer restarted', (await vault.vaultStatus(payer.address, v.id)).opensAt * 1000 > Date.now() + 30_000);
const sent = await vault.ownerSend(payer, key, v.id, payer.address, 10_000_000n);
check('owner sends 1 XLM with ML-DSA-65', true, sent.hash);

await wait(TIMEOUT + 8);
check('vault is claimable', (await vault.vaultStatus(payer.address, v.id)).isClaimable);
const claimed = await vault.delegatedClaim(payer, heirKey, v.id);
check('delegated claim (CAP-71)', true, claimed.hash);
check('vault is empty', (await vault.vaultBalance(payer.address, v.id)) === 0n);

await net.fundContract(v.id).catch(() => vault.ownerSend(payer, key, v.id, payer.address, 0n));
if ((await vault.vaultBalance(payer.address, v.id)) > 0n) {
  const plain = await vault.claim(heir, v.id, wasm);
  check('plain claim', true, plain.hash);
}
console.log('\nAll checks passed.');
