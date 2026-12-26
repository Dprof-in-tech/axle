// Checks the zero-knowledge identity badge on Testnet with throwaway accounts.
import { fileURLToPath } from 'node:url';
import { Keypair } from '@stellar/stellar-sdk';
import { Signer } from '../src/lib/eddsa.ts';
import * as id from '../src/lib/identity.ts';
import * as net from '../src/lib/network.ts';

const artifacts = {
  wasm: fileURLToPath(new URL('../public/zk/adult.wasm', import.meta.url)),
  zkey: fileURLToPath(new URL('../public/zk/adult.zkey', import.meta.url)),
};
const a = net.testWallet(Keypair.random());
const b = net.testWallet(Keypair.random());
function check(label: string, pass: boolean, detail = '') {
  console.log(pass ? 'ok  ' : 'FAIL', label, detail);
  if (!pass) process.exit(1);
}
async function refused(label: string, run: () => Promise<unknown>) {
  try {
    await run();
  } catch (e) {
    return check(label, true, (e as Error).message.slice(0, 80));
  }
  check(label, false, 'it was accepted');
}
const yearsAgo = (years: number, days = 0) =>
  new Date(Date.now() - (years * 365.25 + days) * 86_400_000).toISOString().slice(0, 10);
const settle = () => new Promise((r) => setTimeout(r, 3000));

await Promise.all([net.fund(a.address), net.fund(b.address)]);
check('not verified to begin with', (await id.badge(a.address)) === null);

await refused('a signed ID for a 17 year old yields no proof', () =>
  id.prove(a.address, id.issue('signed', yearsAgo(17), 'X1'), artifacts),
);
await refused('nor one a week short of 18', () =>
  id.prove(a.address, id.issue('signed', yearsAgo(18, -7), 'X2'), artifacts),
);
const adult = id.issue('signed', yearsAgo(34), 'SPEC12345');
await refused('an ID whose birth date was edited yields no proof', () =>
  id.prove(a.address, { ...adult, dob: yearsAgo(40) }, artifacts),
);

const zkp = await id.prove(a.address, adult, artifacts);
check('proof made from a signed ID', zkp.proof.a.length + zkp.proof.b.length + zkp.proof.c.length === 256, `${zkp.millis} ms`);

await refused('the proof does not work for another wallet', () => id.submitProof(b, b.address, zkp));
await refused('a tampered proof is rejected', () => id.submitProof(a, a.address, { ...zkp, proof: { ...zkp.proof, c: zkp.proof.a } }));
await refused('a changed date is rejected', () => id.submitProof(a, a.address, { ...zkp, today: zkp.today - 1 }));
await refused('a stale date is rejected', () => id.submitProof(a, a.address, { ...zkp, today: zkp.today - 30 }));
await refused('claiming another issuer signed it is rejected', () =>
  id.submitProof(a, a.address, { ...zkp, issuer: id.ISSUERS.read.publicKey }),
);

// A perfectly valid proof, but from an issuer the registry has never heard of.
const selfMade = id.issueWith(new Signer('someone printing their own IDs'), yearsAgo(50), 'FAKE1');
check('a home-made ID has no trusted issuer', id.levelOf(selfMade) === null);
const selfProof = await id.prove(a.address, selfMade, artifacts);
await refused('a proof from a home-made ID is rejected on chain', () => id.submitProof(a, a.address, selfProof));

const saved = await id.submitProof(a, a.address, zkp);
check('Stellar verified the real proof', saved.ok, saved.hash);
const read = await id.submitProof(b, b.address, await id.prove(b.address, id.issue('read', yearsAgo(25), 'P7'), artifacts));
check('a birth date only read from a photo also verifies', read.ok, read.hash);
await settle();
const badgeA = await id.badge(a.address);
check('signed ID gives the "signed" level for a year', badgeA?.level === 'signed' && badgeA.until > Date.now() / 1000 + 364 * 86400);
check('a photo gives only the "read" level', (await id.badge(b.address))?.level === 'read');
console.log('\nAll checks passed.');
process.exit(0);
