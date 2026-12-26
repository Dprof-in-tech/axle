import { useEffect, useState } from 'react';
import { StrKey } from '@stellar/stellar-sdk';
import type { Wallet } from '../lib/network.ts';
import { nameOf, person, remember } from '../lib/people.ts';
import * as plans from '../lib/plan.ts';
import { Addr, Edge, done, useAccount, useAction, useNow } from '../ui.tsx';
import { Control } from './kin/Control.tsx';
import { Moved, type MovedFunds } from './kin/Moved.tsx';
import { Ready } from './kin/Ready.tsx';
import { Safeguard } from './kin/Safeguard.tsx';
import { ownerWords } from './kin/shared.tsx';

/** The family member's side. Picks the screen that matches the owner's account on chain. */
export function Kin({
  wallet,
  initialOwner,
  names,
  connect,
}: {
  wallet: Wallet | null;
  initialOwner: string;
  names: { from: string | null; to: string | null; rel: string | null };
  connect: () => void;
}) {
  const [owner, setOwner] = useState(initialOwner);
  const address = owner.trim();
  const valid = StrKey.isValidEd25519PublicKey(address);
  const { account, loaded, refresh } = useAccount(valid ? address : undefined);
  const action = useAction();
  const now = useNow();
  const [moved, setMoved] = useState<MovedFunds | null>(null);

  const status = account ? plans.planStatus(address, account) : null;
  const heir = status?.plan.heir;
  // Names travel in the private link. Ones already saved on this device win.
  useEffect(() => {
    if (valid && !person(address)) remember(address, names.from);
    if (heir && !person(heir)) remember(heir, names.to, names.rel);
  }, [valid, address, heir, names.from, names.to, names.rel]);

  const controller = account ? plans.controller(address, account) : undefined;
  const inControl = !!wallet && !!account && wallet.address !== address && plans.isSigner(account, wallet.address);

  if (moved && wallet) return <Moved owner={address} wallet={wallet} moved={moved} action={action} onDone={() => setMoved(null)} />;

  if (inControl && wallet && account) {
    return <Control owner={address} wallet={wallet} account={account} action={action} refresh={refresh} onMoved={setMoved} />;
  }

  if (!status && controller) {
    return (
      <Edge tag="Handover complete" title={`${nameOf(controller)} has stepped in`}>
        <p>
          This plan has finished its work. To move the funds, connect the account that was named:{' '}
          <Addr value={controller} />.
        </p>
        {!wallet && (
          <button className="btn cobalt block" onClick={connect}>
            Connect Varial
          </button>
        )}
      </Edge>
    );
  }

  if (!status) {
    return (
      <Edge tag="Family view" title="Open someone's family plan">
        <p>If someone named you, the private link they sent brings you straight here. You can also paste their account address.</p>
        <div>
          <label className="f-lbl" htmlFor="owner">
            <span>Their account address</span>
            {address && !valid && <span className="bad">Not a Stellar address</span>}
          </label>
          <div className="f-input">
            <input id="owner" className="mono" value={owner} onChange={(e) => setOwner(e.target.value)} placeholder="Starts with G" spellCheck={false} autoComplete="off" />
          </div>
        </div>
        {valid && !loaded && <p>Looking it up…</p>}
        {valid && loaded && !account && <p>That account does not exist on the test network.</p>}
        {account && <p>This account has no family plan.</p>}
      </Edge>
    );
  }

  const left = status.opensAt - now;
  const stepIn = (early: boolean) =>
    action.run(early ? 'Asking the network…' : 'Opening the account…', async () => {
      const res = await plans.takeOver(address);
      refresh();
      if (res.code === 'txBadMinSeqAgeOrGap') {
        return { kind: 'bad', text: `The network refused: ${ownerWords(address).Owner} has been active too recently. This is the safeguard working.` };
      }
      return done('You have stepped in. Nothing has moved yet.', res);
    });

  if (left > 0 || !status.valid) {
    return <Safeguard owner={address} wallet={wallet} account={account!} status={status} left={left} action={action} refresh={refresh} onTry={() => stepIn(true)} />;
  }
  return <Ready owner={address} status={status} action={action} onStepIn={() => stepIn(false)} />;
}
