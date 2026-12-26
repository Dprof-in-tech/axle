// Checks that an account with a leftover extra signer can be cleaned up and then protected.
import { Keypair, Operation, TransactionBuilder } from '@stellar/stellar-sdk';
import * as net from '../src/lib/network.ts';
import * as plans from '../src/lib/plan.ts';

const owner = net.testWallet(Keypair.random());
const extra = Keypair.random();
const heir = Keypair.random();
function check(label: string, pass: boolean, detail = '') {
  console.log(pass ? 'ok  ' : 'FAIL', label, detail);
  if (!pass) process.exit(1);
}
const settle = () => new Promise((r) => setTimeout(r, 4000));
await net.fund(owner.address);
const tx = new TransactionBuilder(await net.server.getAccount(owner.address), { fee: '100000', networkPassphrase: net.PASSPHRASE })
  .addOperation(Operation.setOptions({ signer: { ed25519PublicKey: extra.publicKey(), weight: 1 } }))
  .setTimeout(300)
  .build();
check('extra signer added', (await net.submit(await net.signWith(owner, tx))).ok);
await settle();
let account = (await net.readAccount(owner.address))!;
check('the account is refused for a plan', plans.unsupportedReason(owner.address, account) !== null);
check('and can be cleaned up by its owner', plans.canRemoveSigners(owner.address, account));
let refused = false;
try {
  await plans.savePlan(owner, heir.publicKey(), 60);
} catch {
  refused = true;
}
check('saving a plan is refused meanwhile', refused);
const removed = await plans.removeOtherSigners(owner);
check('other signer removed', removed.ok, removed.hash);
await settle();
account = (await net.readAccount(owner.address))!;
check('the owner is the only signer', plans.otherSigners(owner.address, account).length === 0 && plans.unsupportedReason(owner.address, account) === null);
check('a plan can now be saved', (await plans.savePlan(owner, heir.publicKey(), 60)).ok);
console.log('\nAll checks passed.');
