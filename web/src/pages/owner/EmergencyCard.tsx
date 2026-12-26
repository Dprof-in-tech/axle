import { useState } from 'react';
import type { Wallet } from '../../lib/network.ts';
import { firstName, nameOf, person } from '../../lib/people.ts';
import { CopyButton } from '../../ui.tsx';

export interface Issued {
  code: string;
  heir: string;
}

/** The emergency code, shown once straight after saving. It is not kept anywhere. */
export function EmergencyCard({ wallet, heir, code, onDone }: { wallet: Wallet; heir: string; code: string; onDone: () => void }) {
  const [saved, setSaved] = useState(false);
  return (
    <main className="stage">
      <article className="folio" style={{ maxWidth: 1040 }}>
        <div className="folio-left start tone-tangerine">
          <span className="pill">● Shown only once</span>
          <div>
            <h1>Your emergency code.</h1>
            <p style={{ fontSize: 15, lineHeight: 1.58 }}>
              If your device is ever stolen, give this code to {nameOf(heir)}. With it,
              they can step in at once and switch off the stolen key.
            </p>
          </div>
          <div className="box" style={{ background: 'rgba(14,16,15,0.12)', fontSize: 13 }}>
            Keep it on paper or in a password manager. <strong>Never on the device it protects.</strong>
          </div>
        </div>
        <div className="folio-right">
          <div>
            <div className="eyebrow">Your account is protected. One last thing.</div>
            <div className="code-card" id="emergency-card">
              <div className="label">Axle emergency code</div>
              <div className="code" aria-label="Emergency code">
                {code}
              </div>
              <div className="small">
                For the account of {person(wallet.address)?.name ?? 'the owner'} · To be used by {nameOf(heir)} · Read it out; dashes and
                capitals do not matter.
              </div>
            </div>
          </div>
          <div className="box sand">
            <strong>Treat it like a key.</strong> On its own it does nothing: it only works together with{' '}
            {firstName(heir, 'their')}'s own account. Together they take over immediately, with no waiting period
            and no undo. Axle cannot show it again; to replace it, edit your plan.
          </div>
          <div className="actions">
            <CopyButton text={code} label="Copy code" />
            <button type="button" className="btn md" onClick={() => print()}>
              Print
            </button>
          </div>
          <div>
            <label className="check">
              <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} />
              <span>I have saved this code somewhere other than this device</span>
            </label>
            <button className="btn cobalt lg block" style={{ marginTop: 12 }} disabled={!saved} onClick={onDone}>
              Continue to my plan →
            </button>
          </div>
        </div>
      </article>
    </main>
  );
}
