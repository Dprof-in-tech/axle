import type { AccountState, Wallet } from '../../lib/network.ts';
import { familyLink, firstName, nameOf, person } from '../../lib/people.ts';
import * as plans from '../../lib/plan.ts';
import { ActionStatus, Addr, Avatar, CopyButton, Dial, Verified, ago, done, leftText, period, useAction, useNow, when } from '../../ui.tsx';
import { Person, approver } from './shared.tsx';

/** A saved, working plan: the clock at zero, close to zero, or running normally. */
export function Clock({
  wallet,
  account,
  status,
  onEdit,
  refresh,
}: {
  wallet: Wallet;
  account: AccountState;
  status: plans.PlanStatus;
  onEdit: () => void;
  refresh: () => void;
}) {
  const action = useAction();
  const now = useNow();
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
  const summary = (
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
            {summary}
            <div>
              <button className="btn ink lg block" disabled={!!action.busy} onClick={checkIn}>
                <span className="dot" />
                <span>I'm still here, reset to {period(plan.period)}</span>
              </button>
              <div className="spread small" style={{ marginTop: 8 }}>
                <span>Takes 5 to 10 seconds to save</span>
                <button className="text-link" disabled={!!action.busy} onClick={() => onEdit()}>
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
              <button className="btn sm" disabled={!!action.busy} onClick={() => onEdit()}>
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
