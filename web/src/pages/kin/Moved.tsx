import type { Wallet } from '../../lib/network.ts';
import { nameOf } from '../../lib/people.ts';
import { ActionStatus, Addr, useNow, when } from '../../ui.tsx';
import { money, ownerWords, type Action } from './shared.tsx';

export type MovedFunds = { code: string; amount: string }[];

/** Confirmation after the family member has moved the funds to their own account. */
export function Moved({ owner, wallet, moved, action, onDone }: { owner: string; wallet: Wallet; moved: MovedFunds; action: Action; onDone: () => void }) {
  const now = useNow();
  const n = ownerWords(owner);
  return (
    <main className="stage">
      <article className="folio" style={{ maxWidth: 1080, gridTemplateColumns: 'minmax(260px, 380px) 1fr' }}>
        <div className="folio-left tone-emerald center">
          <span className="pill">Transfer complete</span>
          <div className="check-ring">
            <svg width="52" height="52" viewBox="0 0 24 24" fill="none" stroke="#0E100F" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <polyline points="20 6 9 17 4 12" />
            </svg>
          </div>
          <div>
            {moved.map((m) => (
              <div className="serif tabular" style={{ fontSize: 34, lineHeight: 1.1 }} key={m.code}>
                {money(m.amount)} <small style={{ fontSize: 16 }}>{m.code}</small>
              </div>
            ))}
            <div style={{ fontSize: 13, fontWeight: 600, marginTop: 4 }}>Moved safely · Test funds</div>
          </div>
        </div>
        <div className="folio-right">
          <div>
            <div className="eyebrow">Completed {when(now)}</div>
            <h1>Everything has been moved safely to your account.</h1>
            <p className="body">
              {n.Theirs} balance is now in your account. The receipt at the bottom
              of the page is the permanent record.
            </p>
          </div>
          <div className="box rows">
            {moved.map((m) => (
              <div key={m.code}>
                <span>Moved</span>
                <span>
                  {money(m.amount)} {m.code}
                </span>
              </div>
            ))}
            <div>
              <span>From</span>
              <span>
                {nameOf(owner)} <Addr value={owner} />
              </span>
            </div>
            <div>
              <span>To</span>
              <span>
                {nameOf(wallet.address)} <Addr value={wallet.address} />
              </span>
            </div>
          </div>
          <ActionStatus action={action} />
          <div className="spread">
            <span className="small">A small reserve stays behind to keep the old account open.</span>
            <button className="btn ink md" onClick={onDone}>
              Done
            </button>
          </div>
        </div>
      </article>
    </main>
  );
}
