import { useState } from 'react';
import type { AccountState, Wallet } from '../../lib/network.ts';
import { nameOf } from '../../lib/people.ts';
import * as plans from '../../lib/plan.ts';
import { ActionStatus, CopyButton, Dial, done, leftText, when } from '../../ui.tsx';
import { People, ownerWords, type Action } from './shared.tsx';

function Lock() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
      <rect x="4" y="11" width="16" height="10" rx="2" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </svg>
  );
}

/** Lets the named person take over at once with the owner's emergency code. */
function EmergencyForm({ owner, wallet, you, action, refresh }: { owner: string; wallet: Wallet | null; you: boolean; action: Action; refresh: () => void }) {
  const [sos, setSos] = useState(false);
  const [code, setCode] = useState('');
  const n = ownerWords(owner);
  return (
    <div className="box" style={{ display: 'grid', gap: 10 }}>
      {!sos ? (
        <div className="spread">
          <span style={{ fontSize: 14 }}>
            <strong>Has {n.owner} told you their device was stolen?</strong>
          </span>
          <button className="btn sm" onClick={() => setSos(true)}>
            Use emergency code
          </button>
        </div>
      ) : (
        <form
          style={{ display: 'grid', gap: 10 }}
          onSubmit={(e) => {
            e.preventDefault();
            if (!wallet) return;
            action.run('Checking the code and stepping in…', async () => {
              const res = await plans.emergencyTakeOver(owner, code, wallet);
              refresh();
              return done('You have stepped in and the stolen key is switched off. Nothing has moved yet.', res);
            });
          }}
        >
          <label className="f-lbl" htmlFor="sos-code">
            <span>Emergency code from {n.owner}</span>
            <span className="opt">20 letters and numbers</span>
          </label>
          <div className="f-input" style={{ background: 'var(--paper)' }}>
            <input id="sos-code" className="mono" value={code} onChange={(e) => setCode(e.target.value)} placeholder="XXXX-XXXX-XXXX-XXXX-XXXX" spellCheck={false} autoComplete="off" autoCapitalize="characters" />
          </div>
          <p className="small">
            This hands you the account immediately and switches off {n.theirs} key for good. Only do it if they
            asked you to. Make sure it was really them.
          </p>
          {!you && <p className="small" style={{ color: 'var(--danger)' }}>Connect the account that was named in this plan to use the code.</p>}
          <div className="actions">
            <button className="btn ink md" disabled={!!action.busy || !you || !plans.normalizeCode(code)}>
              Step in now
            </button>
            <button type="button" className="text-link" onClick={() => setSos(false)}>
              Not now
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

/** The family view while the owner's clock is still running: nothing can be done yet. */
export function Safeguard({
  owner,
  wallet,
  account,
  status,
  left,
  action,
  refresh,
  onTry,
}: {
  owner: string;
  wallet: Wallet | null;
  account: AccountState;
  status: plans.PlanStatus;
  left: number;
  action: Action;
  refresh: () => void;
  onTry: () => void;
}) {
  const { plan } = status;
  const short = plan.period < 3600;
  const you = wallet?.address === plan.heir;
  const n = ownerWords(owner);
  return (
    <main className="stage">
      <article className="folio" style={{ maxWidth: 1160 }}>
        <div className="folio-left tone-emerald">
          <span className="pill">Safeguard active · Too early</span>
          <Dial left={left} total={plan.period} tone="emerald" kicker="Still protected" />
          <div className="caption">
            Earliest date you can step in
            <br />
            <strong>{when(status.opensAt, short)}</strong>
          </div>
        </div>
        <div className="folio-right">
          <div>
            <div className="eyebrow">
              Shared with you by <strong>{nameOf(owner)}</strong>
            </div>
            <h1>{n.Theirs} account is still protected.</h1>
            <p className="body">
              {you ? 'You are' : `${nameOf(plan.heir)} is`} the named family member for this account. Nothing can move
              while the check-in clock is running. This safeguard keeps {n.owner} in
              full control while they are active. You do not need to do anything right now.
            </p>
          </div>
          <People owner={owner} heir={plan.heir} you={you} />
          <div>
            <div className="actions">
              <CopyButton text={location.href} label="Save this link" />
              <button className="btn locked md" style={{ flex: 1 }} disabled>
                <Lock />
                <span>Step in · Unlocks in {leftText(left)}</span>
              </button>
            </div>
            <div className="spread small" style={{ marginTop: 8 }}>
              <span>The network itself enforces the wait, not this page.</span>
              <button className="text-link" disabled={!!action.busy || !status.valid} onClick={onTry}>
                Try anyway and see it refuse
              </button>
            </div>
            <ActionStatus action={action} />
          </div>
          {plans.hasEmergency(owner, account) && <EmergencyForm owner={owner} wallet={wallet} you={you} action={action} refresh={refresh} />}
        </div>
      </article>
    </main>
  );
}
