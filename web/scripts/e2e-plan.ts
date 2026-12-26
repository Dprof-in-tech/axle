// Proves the next-of-kin plan on Testnet with throwaway accounts.
import { Asset, Keypair, Operation, TransactionBuilder } from '@stellar/stellar-sdk';
import * as net from '../src/lib/network.ts';
import * as plan from '../src/lib/plan.ts';

const PERIOD = 60;
const owner = net.testWallet(Keypair.random());
const heir = net.testWallet(Keypair.random());
const second = net.testWallet(Keypair.random());
const issuer = net.testWallet(Keypair.random());
const TOKEN = new Asset('GOLD', issuer.address);
const wait = (secs: number) => new Promise((r) => setTimeout(r, secs * 1000));
const settle = () => wait(3); // let Horizon catch up with the ledger

function check(label: string, pass: boolean, detail = '') {
  console.log(pass ? 'ok  ' : 'FAIL', label, detail);
  if (!pass) process.exit(1);
}
const expect = (label: string, got: net.Outcome, want: string) => check(label, got.code === want, `${got.code} ${got.hash}`);

async function send(source: net.Wallet, ops: ReturnType<typeof Operation.payment>[], others: net.Wallet[] = []) {
  const b = new TransactionBuilder(await net.server.getAccount(source.address), { fee: '10000', networkPassphrase: net.PASSPHRASE }).setTimeout(60);
  ops.forEach((o) => b.addOperation(o));
  let tx = b.build();
  for (const w of [source, ...others]) tx = await net.signWith(w, tx);
  return net.submit(tx);
}
const status = async (w: net.Wallet) => plan.planStatus(w.address, (await net.readAccount(w.address))!);

await Promise.all([owner, heir, second, issuer].map((w) => net.fund(w.address)));
expect('owner holds an issued token', await send(owner, [
  Operation.changeTrust({ asset: TOKEN }),
  Operation.payment({ source: issuer.address, destination: owner.address, asset: TOKEN, amount: '25' }),
], [issuer]), 'txSuccess');

// A handover that leaks before it is stored must be useless, even for an
// account with no recorded activity.
const fresh = net.testWallet(Keypair.random());
await net.fund(fresh.address);
const seq = (await net.readAccount(fresh.address))!.sequence;
const early = await net.signWith(fresh, plan.buildHandover(fresh.address, { heir: heir.address, period: PERIOD, minSequence: seq + 1n, sequence: seq + 100n }));
expect('unstored handover is refused', await net.submit(early), 'txBadSeq');

expect('plan saved for the wrong heir', await plan.savePlan(owner, second.address, PERIOD), 'txSuccess');
await settle();
const old = (await status(owner))!;
check('plan reads back as valid', old.valid && old.plan.heir === second.address);
const oldTx = plan.buildHandover(owner.address, old.plan);
oldTx.addSignature(owner.address, (await net.readAccount(owner.address))!.data['next_of_kin.sig']);

expect('plan replaced', await plan.savePlan(owner, heir.address, PERIOD), 'txSuccess');
await settle();
const now = (await status(owner))!;
check('new plan is valid', now.valid && now.plan.heir === heir.address);
expect('takeover refused at once', await plan.takeOver(owner.address), 'txBadMinSeqAgeOrGap');

await wait(35);
expect('owner checks in', await plan.checkIn(owner), 'txSuccess');
await wait(35);
expect('takeover refused after check-in', await plan.takeOver(owner.address), 'txBadMinSeqAgeOrGap');
await wait(32);
expect('replaced heir is refused', await net.submit(oldTx), 'txBadSeq');
expect('takeover works after silence', await plan.takeOver(owner.address), 'txSuccess');
await settle();
const after = (await net.readAccount(owner.address))!;
check('next of kin is a signer, plan is cleared', plan.isSigner(after, heir.address) && !plan.planStatus(owner.address, after));
expect('next of kin moves everything', await plan.moveFunds(owner.address, heir), 'txSuccess');
await settle();
const heirAccount = (await net.readAccount(heir.address))!;
check('token arrived', heirAccount.balances.some((b) => b.asset_code === 'GOLD' && b.balance === '25.0000000'));
check('nothing movable is left', plan.movable((await net.readAccount(owner.address))!).length === 0);

expect('second owner saves a plan', await plan.savePlan(second, heir.address, PERIOD), 'txSuccess');
await settle();
const cancelled = (await status(second))!;
const cancelledTx = plan.buildHandover(second.address, cancelled.plan);
cancelledTx.addSignature(second.address, (await net.readAccount(second.address))!.data['next_of_kin.sig']);
expect('second owner cancels', await plan.cancelPlan(second), 'txSuccess');
expect('cancelled handover is refused', await net.submit(cancelledTx), 'txBadSeq');
console.log('\nAll checks passed.');
