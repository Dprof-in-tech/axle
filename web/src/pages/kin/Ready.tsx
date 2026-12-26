import { nameOf, person } from '../../lib/people.ts';
import type * as plans from '../../lib/plan.ts';
import { ActionStatus, Dial, period, when } from '../../ui.tsx';
import { ownerWords, type Action } from './shared.tsx';

/** The family view once the owner's clock has reached zero. */
export function Ready({ owner, status, action, onStepIn }: { owner: string; status: plans.PlanStatus; action: Action; onStepIn: () => void }) {
  const { plan } = status;
  const short = plan.period < 3600;
  const n = ownerWords(owner);
  return (
    <main className="stage">
      <article className="folio" style={{ maxWidth: 1160 }}>
        <div className="folio-left tone-tangerine">
          <span className="pill">● Clock at zero · Unsealed</span>
          <Dial left={0} total={plan.period} tone="ink" kicker="Ready for you" />
          <div className="caption">
            {period(plan.period)} window finished on
            <br />
            <strong>{when(status.opensAt, short)}</strong>
          </div>
        </div>
        <div className="folio-right">
          <div>
            <div className="eyebrow">
              For <strong>{nameOf(plan.heir)}</strong>
              {person(plan.heir)?.relation && ` · ${person(plan.heir)!.relation}`}
            </div>
            <h1>You can now step in for {person(owner) ? n.owner : 'them'}.</h1>
            <p className="body">
              {n.Owner} has not checked in for {period(plan.period)}. Take your time. Nothing moves until you are
              ready, and you will see everything in the account before moving anything.
            </p>
          </div>
          <div className="box" style={{ display: 'grid', gap: 10, fontSize: 14 }}>
            <div>
              <strong>1. Review what is inside:</strong> See the full balance in plain terms first.
            </div>
            <div>
              <strong>2. Move to your account:</strong> Send everything safely to your own account in one step.
            </div>
          </div>
          <div>
            <button className="btn cobalt lg block" disabled={!!action.busy} onClick={onStepIn}>
              Step in and review account →
            </button>
            <p className="small center" style={{ marginTop: 10 }}>
              Takes 5 to 10 seconds to open · Nothing moves yet
            </p>
            <ActionStatus action={action} />
          </div>
        </div>
      </article>
    </main>
  );
}
