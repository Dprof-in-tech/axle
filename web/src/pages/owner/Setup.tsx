import { useState } from 'react';
import { StrKey } from '@stellar/stellar-sdk';
import type { Wallet } from '../../lib/network.ts';
import { person, remember } from '../../lib/people.ts';
import * as plans from '../../lib/plan.ts';
import { ActionStatus, Addr, Verified, Windows, done, period, useAction } from '../../ui.tsx';
import { Approvals } from './Approvals.tsx';
import type { Issued } from './EmergencyCard.tsx';
import { approver } from './shared.tsx';

const initialsOf = (name: string) =>
  name
    .split(' ')
    .map((word) => word[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();

/** The form that creates or changes a plan. */
export function Setup({
  wallet,
  demoHeir,
  current,
  onDone,
  onBack,
}: {
  wallet: Wallet;
  demoHeir?: string;
  current?: plans.Plan;
  onDone: (issued?: Issued) => void;
  onBack?: () => void;
}) {
  const start = current?.heir ?? demoHeir ?? '';
  const [heir, setHeir] = useState(start);
  const [name, setName] = useState(person(start)?.name ?? '');
  const [relation, setRelation] = useState(person(start)?.relation ?? '');
  const [mine, setMine] = useState(person(wallet.address)?.name ?? '');
  const [secs, setSecs] = useState(current?.period ?? (demoHeir ? 60 : 180 * 86400));
  const [step, setStep] = useState<1 | 2 | 3 | null>(null);
  const [emergency, setEmergency] = useState(!!demoHeir);
  const action = useAction();

  const address = heir.trim();
  const valid = StrKey.isValidEd25519PublicKey(address) && address !== wallet.address;
  const shown = name.trim() || 'Your family member';

  if (action.busy && step) return <Approvals wallet={wallet} step={step} heir={address} secs={secs} emergency={emergency} />;

  return (
    <main className="split">
      <aside className="panel tone-cobalt">
        <div>
          <div className="kicker">{current ? 'Edit your plan' : 'Step 1 · Create your plan'}</div>
          <h1>{current ? 'Change your family plan.' : 'Set up your family plan.'}</h1>
          <p className="soft">
            Choose who should step in if you go silent for a long stretch. Nothing leaves your account today, and you
            stay in full control.
          </p>
        </div>
        <div className="sheet" style={{ color: 'var(--ink)', gap: 14 }}>
          <div className="label">Live plan preview</div>
          <div className="person" style={{ paddingBottom: 14, borderBottom: '1.5px solid var(--sand)' }}>
            <div className="avatar" aria-hidden="true">
              {initialsOf(shown)}
            </div>
            <div>
              <div className="name">{shown}</div>
              <div className="sub">
                {relation.trim() && <span>{relation.trim()} ·</span>}
                {valid ? <Addr value={address} /> : <span>No account yet</span>}
              </div>
            </div>
          </div>
          <div className="spread" style={{ fontSize: 13.5 }}>
            <span className="muted">Check-in window</span>
            <strong>{period(secs)}</strong>
          </div>
        </div>
      </aside>
      <section className="side">
        <form
          className="sheet"
          onSubmit={(e) => {
            e.preventDefault();
            remember(address, name, relation);
            remember(wallet.address, mine);
            action.run('Preparing…', async () => {
              try {
                const fresh = emergency ? plans.newEmergencyCode() : undefined;
                const res = await plans.savePlan(wallet, address, secs, setStep, fresh);
                if (res.ok) onDone(fresh ? { code: fresh, heir: address } : undefined);
                return done('Your account is protected. The clock is running.', res);
              } finally {
                setStep(null);
              }
            });
          }}
        >
          <div className="two-col">
            <div>
              <label className="f-lbl" htmlFor="kin-name">
                <span>Their name</span>
              </label>
              <div className="f-input">
                <input id="kin-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Amara Okafor" autoComplete="off" required />
              </div>
            </div>
            <div>
              <label className="f-lbl" htmlFor="kin-relation">
                <span>Relationship</span>
                <span className="opt">Optional</span>
              </label>
              <div className="f-input">
                <input id="kin-relation" value={relation} onChange={(e) => setRelation(e.target.value)} placeholder="Sister" autoComplete="off" />
              </div>
            </div>
          </div>
          <div>
            <label className="f-lbl" htmlFor="kin-address">
              <span>Their account address</span>
              {valid && <span className="ok">● Valid address</span>}
              {address && !valid && <span className="bad">{address === wallet.address ? 'That is your own account' : 'Not a Stellar address'}</span>}
            </label>
            <div className="f-input">
              <input
                id="kin-address"
                className="mono"
                value={heir}
                onChange={(e) => setHeir(e.target.value)}
                placeholder="Starts with G"
                spellCheck={false}
                autoComplete="off"
                required
              />
              {valid && <Verified address={address} />}
            </div>
          </div>
          <div>
            <label className="f-lbl" htmlFor="my-name">
              <span>Your name, so they know who the link is from</span>
              <span className="opt">Optional</span>
            </label>
            <div className="f-input">
              <input id="my-name" value={mine} onChange={(e) => setMine(e.target.value)} placeholder="Isaac" autoComplete="off" />
            </div>
          </div>
          <div>
            <div className="f-lbl">
              <span>How long should the clock wait?</span>
              <span className="opt">Resets whenever you check in</span>
            </div>
            <Windows name="window" value={secs} onChange={setSecs} />
          </div>
          <label className="check box" style={{ alignItems: 'flex-start' }}>
            <input type="checkbox" checked={emergency} onChange={(e) => setEmergency(e.target.checked)} />
            <span>
              <strong>Emergency unlock for a stolen device</strong>
              <span className="small" style={{ display: 'block', marginTop: 2 }}>
                You get a one-time code. If your device is stolen, {name.trim() || 'your named family member'} can use it
                to step in at once and switch off the stolen key. It cannot be undone, so keep the code off your device.
              </span>
            </span>
          </label>
          <div className="box sand">
            <strong>Good to know:</strong> {name.trim() || 'They'} will receive access to your whole account, not a partial
            share. Choose a window long enough that a normal trip or break will not trigger it.
          </div>
          <ActionStatus action={action} />
          <div className="spread">
            <span className="small">
              {onBack ? (
                <button type="button" className="text-link" onClick={onBack}>
                  ← Back without changing
                </button>
              ) : (
                `Next: ${approver(wallet)} confirms ${emergency ? 3 : 2} quick requests.`
              )}
            </span>
            <button className="btn cobalt" disabled={!!action.busy || !valid || !name.trim()}>
              {current ? 'Save changes →' : 'Protect this account →'}
            </button>
          </div>
        </form>
      </section>
    </main>
  );
}
