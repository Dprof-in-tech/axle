import { fund, type AccountState, type Wallet } from '../../lib/network.ts';
import { nameOf, person } from '../../lib/people.ts';
import * as plans from '../../lib/plan.ts';
import { ActionStatus, Addr, Avatar, Verified, done } from '../../ui.tsx';
import type { MovedFunds } from './Moved.tsx';
import { money, ownerWords, type Action } from './shared.tsx';

const ASSET_NAMES: Record<string, string> = { XLM: 'Stellar Lumens', USDC: 'US Dollars' };

/** The family member now controls the account and can move what is in it. */
export function Control({
  owner,
  wallet,
  account,
  action,
  refresh,
  onMoved,
}: {
  owner: string;
  wallet: Wallet;
  account: AccountState;
  action: Action;
  refresh: () => void;
  onMoved: (moved: MovedFunds) => void;
}) {
  const n = ownerWords(owner);
  const balances = plans.movable(account);
  const xlm = balances.find((b) => b.asset.isNative());
  return (
    <main className="stage">
      <article className="folio wide-left">
        <div className="folio-left start tone-ink" style={{ alignItems: 'stretch' }}>
          <div>
            <div className="spread" style={{ marginBottom: 16 }}>
              <span className="tag em" style={{ border: 0 }}>
                ● You are in control
              </span>
              <span className="mono" style={{ fontSize: 11, color: 'var(--tangerine)', fontWeight: 700 }}>
                TEST FUNDS
              </span>
            </div>
            <div style={{ fontSize: 13, color: 'var(--muted-dark)', marginBottom: 6 }}>Ready to move from {n.theirs} account</div>
            <div className="total" style={{ marginBottom: 26 }}>
              {xlm ? money(xlm.amount) : '0.00'} <small>XLM</small>
            </div>
            {balances.map((b) => (
              <div className="arow" key={b.asset.toString()}>
                <div>
                  <div style={{ fontSize: 16, fontWeight: 700 }}>{ASSET_NAMES[b.asset.getCode()] ?? b.asset.getCode()}</div>
                  <div className="mono" style={{ fontSize: 11, color: 'var(--muted-dark)' }}>
                    {b.asset.getCode()}
                  </div>
                </div>
                <div className="mono">{money(b.amount)}</div>
              </div>
            ))}
          </div>
          <div style={{ fontSize: 12.5, color: 'var(--muted-dark)', paddingTop: 16, borderTop: '1px solid #2A302C' }}>
            These are Testnet funds with no real value.
          </div>
        </div>
        <div className="folio-right">
          <div>
            <div className="kicker">Final step · Move funds</div>
            <h1 style={{ marginTop: 8 }}>{balances.length ? 'Move everything to your own account.' : 'Nothing is left to move.'}</h1>
            <p className="body">
              {balances.length
                ? 'Your account is filled in below so you do not have to copy any long addresses. Everything transfers together in one step.'
                : 'Everything has already been moved. A small reserve stays behind to keep the old account open.'}
            </p>
          </div>
          <div className="box">
            <div className="label" style={{ marginBottom: 10 }}>
              Destination account (pre-filled)
            </div>
            <div className="spread">
              <div className="person">
                <Avatar address={wallet.address} small />
                <div>
                  <div className="name plain">{person(wallet.address) ? `${nameOf(wallet.address)}'s account` : 'Your account'}</div>
                  <div className="sub">
                    <Addr value={wallet.address} />
                  </div>
                </div>
              </div>
              <Verified address={wallet.address} />
            </div>
          </div>
          <div>
            <button
              className="btn cobalt lg block"
              disabled={!!action.busy || balances.length === 0}
              onClick={() =>
                action.run('Moving everything to your account…', async () => {
                  await fund(wallet.address);
                  const res = await plans.moveFunds(owner, wallet);
                  refresh();
                  if (res.ok) onMoved(balances.map((b) => ({ code: b.asset.getCode(), amount: b.amount })));
                  return done('Everything was moved to your account.', res);
                })
              }
            >
              Move everything to your account →
            </button>
            <p className="small center" style={{ marginTop: 10 }}>
              Takes 5 to 10 seconds to finish · You will receive a receipt
            </p>
            <ActionStatus action={action} />
          </div>
        </div>
      </article>
    </main>
  );
}
