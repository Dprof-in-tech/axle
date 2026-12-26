import { useState } from 'react';
import { fund, type Wallet } from '../lib/network.ts';
import * as plans from '../lib/plan.ts';
import { ActionStatus, Addr, Edge, done, useAccount, useAction } from '../ui.tsx';
import { Archive } from './owner/Archive.tsx';
import { Clock } from './owner/Clock.tsx';
import { EmergencyCard, type Issued } from './owner/EmergencyCard.tsx';
import { Setup } from './owner/Setup.tsx';
import { approver } from './owner/shared.tsx';

/** The owner's side. Picks the screen that matches the account's state on chain. */
export function Owner({ wallet, demoHeir }: { wallet: Wallet; demoHeir?: string }) {
  const { account, loaded, refresh } = useAccount(wallet.address);
  const action = useAction();
  const [editing, setEditing] = useState(false);
  const [issued, setIssued] = useState<Issued | null>(null);

  const status = account ? plans.planStatus(wallet.address, account) : null;
  const takenOver = !!account && !status && !!plans.controller(wallet.address, account);

  if (!loaded || (!account && wallet.kind === 'test')) {
    return (
      <Edge tag="One moment" title="Getting your account ready">
        <p>This takes a few seconds.</p>
      </Edge>
    );
  }
  if (!account) {
    return (
      <Edge tag="Empty account" title="Your account has no funds yet">
        <p>A tiny balance is needed to save your family plan on the network. Add demo funds in one click to continue.</p>
        <button
          className="btn cobalt block"
          disabled={!!action.busy}
          onClick={() =>
            action.run('Adding demo funds…', async () => {
              await fund(wallet.address);
              refresh();
            })
          }
        >
          Add free demo funds
        </button>
        <ActionStatus action={action} />
      </Edge>
    );
  }

  if (issued) return <EmergencyCard wallet={wallet} heir={issued.heir} code={issued.code} onDone={() => setIssued(null)} />;

  if (takenOver) return <Archive wallet={wallet} account={account} />;

  const unsupported = plans.unsupportedReason(wallet.address, account);
  if (!status && unsupported) {
    const others = plans.otherSigners(wallet.address, account);
    if (plans.canRemoveSigners(wallet.address, account)) {
      return (
        <Edge tag="One thing first" tone="warn" title="Another key can sign for this account">
          <p>
            A family plan only works when you are the account's single owner. Right now{' '}
            {others.length === 1 ? 'one other key' : `${others.length} other keys`} can also sign for it:
          </p>
          {others.map((key) => (
            <p key={key}>
              <Addr value={key} />
            </p>
          ))}
          <p>Removing {others.length === 1 ? 'it' : 'them'} takes that access away for good. Only do this if you recognise the key or no longer need it.</p>
          <button
            className="btn ink block"
            disabled={!!action.busy}
            onClick={() =>
              action.run(`Waiting for ${approver(wallet)} to confirm…`, async () => {
                const res = await plans.removeOtherSigners(wallet);
                refresh();
                return done('You are now the only owner of this account.', res);
              })
            }
          >
            Remove {others.length === 1 ? 'the other key' : 'the other keys'}
          </button>
          <ActionStatus action={action} />
        </Edge>
      );
    }
    return (
      <Edge tag="Not supported yet" tone="warn" title="This account can't be protected yet">
        <p>{unsupported}</p>
      </Edge>
    );
  }

  if (!status || editing) {
    return (
      <Setup
        wallet={wallet}
        demoHeir={demoHeir}
        current={status?.plan}
        onBack={status ? () => setEditing(false) : undefined}
        onDone={(fresh) => {
          setIssued(fresh ?? null);
          setEditing(false);
          refresh();
        }}
      />
    );
  }

  if (!status.valid) {
    return (
      <Edge tag="Needs attention" tone="warn" title="Your plan needs saving again">
        <p>The saved plan no longer matches this account, so it cannot work as it is. Saving it again takes a minute.</p>
        <button className="btn cobalt block" onClick={() => setEditing(true)}>
          Review and save again
        </button>
      </Edge>
    );
  }

  return <Clock wallet={wallet} account={account} status={status} onEdit={() => setEditing(true)} refresh={refresh} />;
}
