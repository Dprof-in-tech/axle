import type { Wallet } from '../../lib/network.ts';
import { firstName, nameOf } from '../../lib/people.ts';
import { period } from '../../ui.tsx';

/** The waiting screen while the wallet confirms each request of a new or changed plan. */
export function Approvals({ wallet, step, heir, secs, emergency }: { wallet: Wallet; step: 1 | 2 | 3; heir: string; secs: number; emergency: boolean }) {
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
