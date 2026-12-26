import { useEffect, useState } from 'react';
import { StrKey } from '@stellar/stellar-sdk';
import { fund, lastHandover, txUrl, type Handover, type Wallet } from '../lib/network.ts';
import { familyLink, firstName, nameOf, person, remember } from '../lib/people.ts';
import * as plans from '../lib/plan.ts';
import {
  ActionStatus,
  Addr,
  Avatar,
  CopyButton,
  Dial,
  Edge,
  Verified,
  Windows,
  ago,
  done,
  leftText,
  period,
  useAccount,
  useAction,
  useNow,
  when,
} from '../ui.tsx';

/** How the wallet approves: an extension asks each time, a demo account does not. */
const approver = (wallet: Wallet) => (wallet.kind === 'extension' ? 'Varial' : 'the demo account');

function Person({ address, role }: { address: string; role?: string }) {
  const known = person(address);
  return (
    <div className="person">
      <Avatar address={address} />
      <div>
        {role && <div className="label">{role}</div>}
        <div className="name">{nameOf(address)}</div>
        <div className="sub">
          {known?.relation && <span>{known.relation} ·</span>}
          <Addr value={address} />
          <Verified address={address} />
        </div>
      </div>
    </div>
  );
}

function Approvals({ wallet, step, heir, secs, emergency }: { wallet: Wallet; step: 1 | 2 | 3; heir: string; secs: number; emergency: boolean }) {
  const extension = wallet.kind === 'extension';
  const boxes = [
    {
      title: `Name ${nameOf(heir)} for your account`,
      text: `This records ${firstName(heir, 'them')} as the person allowed to step in if your clock ever reaches zero. Nothing moves today.`,
    },
    ...(emergency
      ? [
          {
            title: 'Set up the emergency unlock',
            text: `This lets ${firstName(heir, 'them')} step in at once if your device is stolen, but only with the emergency code you are about to receive.`,
          },
        ]
      : []),
    {
      title: `Start your ${period(secs)} check-in clock`,
      text: `This saves everything, starts your countdown and creates ${firstName(heir, 'their')}'s private family link.`,
    },
  ];
  const count = ['', 'One', 'Two', 'Three'][boxes.length];
  return (
    <main className="stage">
      <article className="folio" style={{ maxWidth: 1040 }}>
        <div className="folio-left start tone-cobalt">
          <div>
            <span className="pill">{extension ? 'Varial extension' : 'Demo account'}</span>
            <h1>{count} quick confirmations.</h1>
            <p className="soft">
              {extension
                ? `Your Varial browser extension will open ${count.toLowerCase()} separate pop-ups. Axle cannot click them for you because your keys stay strictly on your device.`
                : 'In the demo they are approved for you. With your own account, Varial opens a pop-up for each.'}
            </p>
          </div>
          <div className="glass">
            Each step takes about <strong>5 to 10 seconds</strong> to save. Keep this tab open until all are done.
          </div>
        </div>
        <div className="folio-right" aria-live="polite">
          {boxes.map((box, i) => {
            const state = i + 1 < step ? 'done' : i + 1 === step ? 'active' : 'queued';
            return (
              <div className={`step-box ${state}`} key={box.title}>
                <div className="spread">
                  <span className="kicker" style={state === 'queued' ? { color: 'var(--muted)' } : undefined}>
                    Step {i + 1} of {boxes.length}
                  </span>
                  {state === 'done' && <span className="tag em">✓ Done</span>}
                  {state === 'active' && <span className="tag wait">● {extension ? 'Waiting for Varial' : 'Saving'}</span>}
                  {state === 'queued' && <span className="tag next">Up next</span>}
                </div>
                <h2>{box.title}</h2>
                <p>{box.text}</p>
                {state === 'active' && (
                  <div className="wait-bar">
                    <span>{extension ? 'Check your Varial pop-up window and tap Approve' : 'Saving to the network'}</span>
                    <span className="mono" style={{ color: 'var(--cobalt-deep)' }}>
                      ~5 to 10s
                    </span>
                  </div>
                )}
              </div>
            );
          })}
          <p className="small">If a pop-up closes by accident, nothing is saved and you can simply start again.</p>
        </div>
      </article>
    </main>
  );
}

interface Issued {
  code: string;
  heir: string;
}

/** The emergency code, shown once straight after saving. It is not kept anywhere. */
function EmergencyCard({ wallet, heir, code, onDone }: { wallet: Wallet; heir: string; code: string; onDone: () => void }) {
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

function Setup({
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
              {shown
                .split(' ')
                .map((w) => w[0])
                .slice(0, 2)
                .join('')
                .toUpperCase()}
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

export function Owner({ wallet, demoHeir }: { wallet: Wallet; demoHeir?: string }) {
  const { account, loaded, refresh } = useAccount(wallet.address);
  const action = useAction();
  const now = useNow();
  const [editing, setEditing] = useState(false);
  const [handover, setHandover] = useState<Handover | null>(null);
  const [issued, setIssued] = useState<Issued | null>(null);

  const status = account ? plans.planStatus(wallet.address, account) : null;
  const takenOver = !!account && !status && account.signers.some((s) => s.key !== wallet.address && s.weight === 255);
  useEffect(() => {
    if (takenOver) lastHandover(wallet.address).then(setHandover, () => {});
  }, [takenOver, wallet.address]);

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

  if (takenOver) {
    const to = handover?.to ?? account.signers.find((s) => s.key !== wallet.address && s.weight === 255)!.key;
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

  const { plan } = status;
  const heir = plan.heir;
  const left = status.opensAt - now;
  const short = plan.period < 3600;
  const checkIn = () =>
    action.run(`Waiting for ${approver(wallet)} to confirm your check-in…`, async () => {
      const res = await plans.checkIn(wallet);
      refresh();
      return done('Checked in. Your clock is back to full.', res);
    });
  const cancel = () =>
    action.run(`Waiting for ${approver(wallet)} to confirm…`, async () => {
      const res = await plans.cancelPlan(wallet);
      refresh();
      return done('Plan cancelled. Nobody can step in.', res);
    });
  const person_ = (
    <div className="box flex">
      <div className="person">
        <Avatar address={heir} small />
        <div>
          <div className="name plain">
            {nameOf(heir)}
            {person(heir)?.relation && ` · ${person(heir)!.relation}`}
          </div>
          <div className="sub">
            Named family member · <Addr value={heir} />
          </div>
        </div>
      </div>
      <strong style={{ fontSize: 13, color: 'var(--tangerine-deep)' }}>{left > 0 ? `${leftText(left)} left` : 'At zero'}</strong>
    </div>
  );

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

  if (left <= 0) {
    return (
      <main className="stage">
        <article className="folio">
          <div className="folio-left tone-tangerine">
            <span className="pill">● Clock at zero · Unclaimed</span>
            <Dial left={0} total={plan.period} tone="ink" kicker={`Waiting for ${firstName(heir, 'family')}`} />
            <div className="caption">
              Reached zero on
              <br />
              <strong>{when(status.opensAt, short)}</strong>
            </div>
          </div>
          <div className="folio-right">
            <div>
              <div className="eyebrow">
                Status: <strong>Waiting for {nameOf(heir)} to step in</strong>
              </div>
              <h1>Your clock reached zero, nothing has moved yet.</h1>
              <p className="body">
                {nameOf(heir)} has not stepped in yet. Because you are still here, you can reset the clock right now
                and keep full control of your account.
              </p>
            </div>
            <div className="box sand">
              <strong>Your funds are still in your account.</strong> Tapping below immediately closes the handover
              window and resets your clock to {period(plan.period)}.
            </div>
            <div>
              <button className="btn cobalt lg block" disabled={!!action.busy} onClick={checkIn}>
                I'm still here, reclaim my account
              </button>
              <p className="small center" style={{ marginTop: 10 }}>
                Takes 5 to 10 seconds · Resets your window immediately
              </p>
              <ActionStatus action={action} />
            </div>
          </div>
        </article>
      </main>
    );
  }

  if (left / plan.period < 0.25) {
    return (
      <main className="stage">
        <article className="folio">
          <div className="folio-left tone-tangerine">
            <span className="pill">● Check-in needed soon</span>
            <Dial left={left} total={plan.period} tone="ink" kicker="Almost at zero" />
            <div className="caption">
              Handover unlocks on
              <br />
              <strong>{when(status.opensAt, short)}</strong>
            </div>
          </div>
          <div className="folio-right">
            <div>
              <div className="eyebrow">
                Last checked in <strong>{ago(status.lastActive, now)}</strong>
              </div>
              <h1>Your clock is almost at zero.</h1>
              <p className="body">
                In {leftText(left)}, {nameOf(heir)} will be able to step in and take over your account. If you are
                here and well, tap below to reset your clock back to a full {period(plan.period)}.
              </p>
            </div>
            {person_}
            <div>
              <button className="btn ink lg block" disabled={!!action.busy} onClick={checkIn}>
                <span className="dot" />
                <span>I'm still here, reset to {period(plan.period)}</span>
              </button>
              <div className="spread small" style={{ marginTop: 8 }}>
                <span>Takes 5 to 10 seconds to save</span>
                <button className="text-link" disabled={!!action.busy} onClick={() => setEditing(true)}>
                  Edit or cancel plan
                </button>
              </div>
              <ActionStatus action={action} />
            </div>
          </div>
        </article>
      </main>
    );
  }

  const link = familyLink(wallet.address, heir);
  return (
    <main className="split" style={{ gridTemplateColumns: 'minmax(340px, 37.5%) 1fr' }}>
      <section className="panel centered tone-cobalt">
        <div className="panel-top">
          <span className="pill-em">
            <span className="dot" />
            Protected
          </span>
          <span className="soft">Checked in {ago(status.lastActive, now)}</span>
        </div>
        <Dial left={left} total={plan.period} tone="cobalt" kicker="Protected" labels="#FFFFFF" />
        <div className="center">
          <div className="serif" style={{ fontSize: 25, marginBottom: 4 }}>
            Ready to hand over {when(status.opensAt, short)}
          </div>
          <div className="soft" style={{ fontSize: 13 }}>
            Resets automatically whenever you use your account
          </div>
        </div>
        <div style={{ width: '100%' }}>
          <button className="btn ink lg block" disabled={!!action.busy} onClick={checkIn}>
            <span className="dot" />
            <span>I'm still here</span>
          </button>
          <div className="center soft" style={{ fontSize: 12, marginTop: 8 }}>
            Resets your clock back to {period(plan.period)}
          </div>
        </div>
      </section>
      <section className="side">
        <div className="sheet">
          <div className="spread" style={{ paddingBottom: 16, borderBottom: '1.5px solid var(--sand)' }}>
            <h1>Your family plan</h1>
            <span className="tag em" style={{ borderRadius: 6, borderWidth: 1.5 }}>
              Active
            </span>
          </div>
          <div className="spread">
            <Person address={heir} role="Named family member" />
            <div className="actions">
              <button className="btn sm" disabled={!!action.busy} onClick={() => setEditing(true)}>
                Edit plan
              </button>
              <button className="btn sm" disabled={!!action.busy} onClick={cancel}>
                Cancel
              </button>
            </div>
          </div>
          <div className="rows" style={{ borderTop: '1.5px solid var(--sand)', borderBottom: '1.5px solid var(--sand)', padding: '6px 0' }}>
            <div>
              <span>Inactivity window</span>
              <span>{period(plan.period)}</span>
            </div>
            <div>
              <span>Last checked in</span>
              <span>{when(status.lastActive, short)}</span>
            </div>
            <div>
              <span>What {firstName(heir, 'they')} receives at zero</span>
              <span>Full access to this account</span>
            </div>
            <div>
              <span>If your device is stolen</span>
              <span>{plans.hasEmergency(wallet.address, account) ? `${firstName(heir, 'They')} can step in at once with your emergency code` : 'No emergency unlock · add one with Edit plan'}</span>
            </div>
          </div>
          <div>
            <div className="f-lbl">
              <span>Private link to share with {firstName(heir, 'them')}</span>
            </div>
            <div className="actions" style={{ flexWrap: 'nowrap' }}>
              <div className="f-input" style={{ flex: 1, minWidth: 0 }}>
                <input readOnly value={link} aria-label="Private family link" onFocus={(e) => e.target.select()} />
                <span style={{ fontSize: 11.5, color: 'var(--cobalt-deep)', fontWeight: 700 }}>Private</span>
              </div>
              <CopyButton text={link} label="Copy link" />
            </div>
            <p className="small" style={{ marginTop: 10 }}>
              Send this link to {firstName(heir, 'them')} now so they know where to go if they ever need it. There is no
              file, password or recovery phrase to keep safe.
            </p>
          </div>
          <ActionStatus action={action} />
        </div>
        <aside className="secondary-row">
          <div>
            <div className="label">Optional · Secondary</div>
            <h3>Long-term savings vault</h3>
            <p>A separate savings pot for money left untouched for years, protected by post-quantum signatures.</p>
          </div>
          <a className="btn md" href="#/vault">
            Open vault →
          </a>
        </aside>
        <aside className="secondary-row">
          <div>
            <div className="label">Optional · Identity</div>
            <h3>
              Prove you're an adult, privately <Verified address={wallet.address} />
            </h3>
            <p>Earn a Verified mark from your ID without showing it to anyone. It never leaves this device.</p>
          </div>
          <a className="btn md" href="#/identity">
            Verify →
          </a>
        </aside>
      </section>
    </main>
  );
}
