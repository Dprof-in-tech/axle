import { useEffect, useState } from 'react';
import { lastHandover, txUrl, type AccountState, type Handover, type Wallet } from '../../lib/network.ts';
import { nameOf } from '../../lib/people.ts';
import * as plans from '../../lib/plan.ts';
import { Addr, when } from '../../ui.tsx';

/** The owner's record of a finished plan: someone else now controls the account. */
export function Archive({ wallet, account }: { wallet: Wallet; account: AccountState }) {
  const [handover, setHandover] = useState<Handover | null>(null);
  useEffect(() => {
    lastHandover(wallet.address).then(setHandover, () => {});
  }, [wallet.address]);

  const to = handover?.to ?? plans.controller(wallet.address, account)!;
  const date = handover && new Date(handover.at * 1000);
  const lockedOut = account.signers.find((s) => s.key === wallet.address)?.weight === 0;
  return (
    <main className="stage">
      <article className="folio" style={{ maxWidth: 1040, gridTemplateColumns: 'minmax(260px, 360px) 1fr' }}>
        <div className="folio-left start tone-sand">
          <span className="stamp">{lockedOut ? 'EMERGENCY HANDOVER' : 'HANDOVER COMPLETE'}</span>
          <div>
            <div className="serif" style={{ fontSize: 64, lineHeight: 1 }}>
              {date ? date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : '—'}
            </div>
            {date && (
              <div className="mono small" style={{ fontWeight: 600, marginTop: 8 }}>
                {date.getFullYear()} · {date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}
              </div>
            )}
          </div>
          <p className="small">This family plan has finished its work and is now archived for your records.</p>
        </div>
        <div className="folio-right">
          <div>
            <div className="eyebrow">Archived family plan record</div>
            <h1>{nameOf(to)} stepped in.</h1>
            <p className="body">
              {lockedOut
                ? `${nameOf(to)} used your emergency code to take control of this account at once. The key on this device has been switched off, so nobody holding it can move anything.`
                : `After your inactivity clock reached zero, ${nameOf(to)} took control of this account as planned. Your own key still works too.`}
            </p>
          </div>
          <div className="box rows">
            <div>
              <span>Stepped in</span>
              <span>
                {nameOf(to)} <Addr value={to} />
              </span>
            </div>
            {handover && (
              <div>
                <span>Date completed</span>
                <span>{when(handover.at)}</span>
              </div>
            )}
            <div>
              <span>Plan status</span>
              <span>Completed and closed</span>
            </div>
          </div>
          <div className="spread">
            <span className="small">Need a record of this handover?</span>
            {handover && (
              <a className="btn md" href={txUrl(handover.hash)} target="_blank" rel="noreferrer">
                View receipt ↗
              </a>
            )}
          </div>
        </div>
      </article>
    </main>
  );
}
