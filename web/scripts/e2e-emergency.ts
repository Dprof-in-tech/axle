// Checks the emergency unlock (stolen device) on Testnet with throwaway accounts.
import { Asset, Keypair, Operation, TransactionBuilder } from '@stellar/stellar-sdk';
import * as net from '../src/lib/network.ts';
import * as plans from '../src/lib/plan.ts';

const owner = net.testWallet(Keypair.random());
const heir = net.testWallet(Keypair.random());
const stranger = net.testWallet(Keypair.random());
function check(label: string, pass: boolean, detail = '') {
  console.log(pass ? 'ok  ' : 'FAIL', label, detail);
  if (!pass) process.exit(1);
}
async function refused(label: string, run: () => Promise<net.Outcome>) {
  try {
    const res = await run();
    check(label, !res.ok, res.code);
  } catch (e) {
    check(label, true, (e as Error).message.slice(0, 70));
  }
}
const settle = () => new Promise((r) => setTimeout(r, 4000));
const account = async () => (await net.readAccount(owner.address))!;
const DAY = 86400;

await Promise.all([owner, heir, stranger].map((w) => net.fund(w.address)));
const code = plans.newEmergencyCode();
check('codes are 20 characters in groups of 4', /^([0-9A-Z]{4}-){4}[0-9A-Z]{4}$/.test(code), code);
check('typing it loosely still matches', plans.normalizeCode(code.toLowerCase().replaceAll('-', ' ')) === code.replaceAll('-', ''));
check('a short code is not accepted', plans.normalizeCode(code.slice(0, 10)) === null);

const steps: number[] = [];
check('plan saved with three approvals', (await plans.savePlan(owner, heir.address, 180 * DAY, (n) => steps.push(n), code)).ok && steps.join() === '1,2,3');
await settle();
check('the account shows an emergency unlock', plans.hasEmergency(owner.address, await account()));
await refused('the ordinary handover is still refused (6 months to go)', () => plans.takeOver(owner.address));
await refused('a wrong code is refused', () => plans.emergencyTakeOver(owner.address, plans.newEmergencyCode(), heir));
await refused('the right code in a stranger\'s hands is refused', () => plans.emergencyTakeOver(owner.address, code, stranger));

// Replacing the plan must retire the old code.
const second = plans.newEmergencyCode();
check('plan replaced with a new code', (await plans.savePlan(owner, heir.address, 180 * DAY, () => {}, second)).ok);
await settle();
await refused('the old code no longer works', () => plans.emergencyTakeOver(owner.address, code, heir));
check('checking in leaves it armed', (await plans.checkIn(owner)).ok);
await settle();
check('still armed', plans.hasEmergency(owner.address, await account()));

const started = Date.now();
const done = await plans.emergencyTakeOver(owner.address, second, heir);
check('code + named person: accepted at once', done.ok, `${done.hash} in ${Date.now() - started} ms`);
await settle();
const after = await account();
check('the stolen key is switched off', after.signers.find((s) => s.key === owner.address)?.weight === 0);
check('the plan is cleared', plans.planStatus(owner.address, after) === null && !plans.hasEmergency(owner.address, after));
const steal = new TransactionBuilder(await net.server.getAccount(owner.address), { fee: '100000', networkPassphrase: net.PASSPHRASE })
  .addOperation(Operation.payment({ destination: stranger.address, asset: Asset.native(), amount: '5000' }))
  .setTimeout(300)
  .build();
await refused('a thief with the old key cannot move funds', async () => net.submit(await net.signWith(owner, steal)));
const moved = await plans.moveFunds(owner.address, heir);
check('the named person moves the funds to safety', moved.ok, moved.hash);

// A plan saved without a code, then cancelled.
const other = net.testWallet(Keypair.random());
await net.fund(other.address);
await plans.savePlan(other, heir.address, 180 * DAY, () => {}, plans.newEmergencyCode());
await settle();
check('saving again without a code removes the emergency unlock', (await plans.savePlan(other, heir.address, 180 * DAY)).ok);
await settle();
check('no emergency unlock is left', !plans.hasEmergency(other.address, (await net.readAccount(other.address))!));
console.log('\nAll checks passed.');
