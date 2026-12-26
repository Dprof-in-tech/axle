import { useEffect, useState } from 'react';
import { StrKey } from '@stellar/stellar-sdk';
import { fund, type Wallet } from '../lib/network.ts';
import { firstName, nameOf, person, remember } from '../lib/people.ts';
import * as plans from '../lib/plan.ts';
import { ActionStatus, Addr, Avatar, CopyButton, Dial, Edge, Verified, done, leftText, period, useAccount, useAction, useNow, when } from '../ui.tsx';

const ASSET_NAMES: Record<string, string> = { XLM: 'Stellar Lumens', USDC: 'US Dollars' };
const money = (amount: string) => Number(amount).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
type Moved = { code: string; amount: string }[];

function Lock() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
      <rect x="4" y="11" width="16" height="10" rx="2" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </svg>
  );
}

export function Kin({
  wallet,
  initialOwner,
  names,
  connect,
}: {
  wallet: Wallet | null;
  initialOwner: string;
  names: { from: string | null; to: string | null; rel: string | null };
  connect: () => void;
}) {
  const [owner, setOwner] = useState(initialOwner);
  const address = owner.trim();
  const valid = StrKey.isValidEd25519PublicKey(address);
  const { account, loaded, refresh } = useAccount(valid ? address : undefined);
  const action = useAction();
  const now = useNow();
  const [moved, setMoved] = useState<Moved | null>(null);
  const [sos, setSos] = useState(false);
  const [code, setCode] = useState('');

  const status = account ? plans.planStatus(address, account) : null;
  const heir = status?.plan.heir;
  // Names travel in the private link. Ones already saved on this device win.
  useEffect(() => {
    if (valid && !person(address)) remember(address, names.from);
    if (heir && !person(heir)) remember(heir, names.to, names.rel);
  }, [valid, address, heir, names.from, names.to, names.rel]);

  const controller = account?.signers.find((s) => s.key !== address && s.weight === 255)?.key;
  const inControl = !!wallet && !!account && wallet.address !== address && plans.isSigner(account, wallet.address);
  const ownerFirst = firstName(address, 'The owner');
  const theirs = person(address) ? `${ownerFirst}'s` : "the owner's";

  if (moved && wallet) {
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
                {theirs[0].toUpperCase() + theirs.slice(1)} balance is now in your account. The receipt at the bottom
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
                  {nameOf(address)} <Addr value={address} />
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
              <button className="btn ink md" onClick={() => setMoved(null)}>
                Done
              </button>
            </div>
          </div>
        </article>
      </main>
    );
  }

  if (inControl && wallet && account) {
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
              <div style={{ fontSize: 13, color: 'var(--muted-dark)', marginBottom: 6 }}>Ready to move from {theirs} account</div>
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
                    const res = await plans.moveFunds(address, wallet);
                    refresh();
                    if (res.ok) setMoved(balances.map((b) => ({ code: b.asset.getCode(), amount: b.amount })));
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

  if (!status && controller) {
    return (
      <Edge tag="Handover complete" title={`${nameOf(controller)} has stepped in`}>
        <p>
          This plan has finished its work. To move the funds, connect the account that was named:{' '}
          <Addr value={controller} />.
        </p>
        {!wallet && (
          <button className="btn cobalt block" onClick={connect}>
            Connect Varial
          </button>
        )}
      </Edge>
    );
  }

  if (!status) {
    return (
      <Edge tag="Family view" title="Open someone's family plan">
        <p>If someone named you, the private link they sent brings you straight here. You can also paste their account address.</p>
        <div>
          <label className="f-lbl" htmlFor="owner">
            <span>Their account address</span>
            {address && !valid && <span className="bad">Not a Stellar address</span>}
          </label>
          <div className="f-input">
            <input id="owner" className="mono" value={owner} onChange={(e) => setOwner(e.target.value)} placeholder="Starts with G" spellCheck={false} autoComplete="off" />
          </div>
        </div>
        {valid && !loaded && <p>Looking it up…</p>}
        {valid && loaded && !account && <p>That account does not exist on the test network.</p>}
        {account && <p>This account has no family plan.</p>}
      </Edge>
    );
  }

  const { plan } = status;
  const left = status.opensAt - now;
  const short = plan.period < 3600;
  const you = wallet?.address === plan.heir;
  const stepIn = (early: boolean) =>
    action.run(early ? 'Asking the network…' : 'Opening the account…', async () => {
      const res = await plans.takeOver(address);
      refresh();
      if (res.code === 'txBadMinSeqAgeOrGap') {
        return { kind: 'bad', text: `The network refused: ${ownerFirst} has been active too recently. This is the safeguard working.` };
      }
      return done('You have stepped in. Nothing has moved yet.', res);
    });
  const people = (
    <div className="pair">
      <div className="box person" style={{ padding: '14px 16px' }}>
        <Avatar address={address} owner small />
        <div>
          <div className="label">Account owner</div>
          <div className="name plain">{nameOf(address)}</div>
          <div className="sub">
            <Addr value={address} /> <Verified address={address} />
          </div>
        </div>
      </div>
      <div className="box person" style={{ padding: '14px 16px' }}>
        <Avatar address={plan.heir} small />
        <div>
          <div className="label">Named family{you && ' (you)'}</div>
          <div className="name plain">
            {nameOf(plan.heir)}
            {person(plan.heir)?.relation && ` · ${person(plan.heir)!.relation}`}
          </div>
          <div className="sub">
            <Addr value={plan.heir} /> <Verified address={plan.heir} />
          </div>
        </div>
      </div>
    </div>
  );

  if (left > 0 || !status.valid) {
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
                Shared with you by <strong>{nameOf(address)}</strong>
              </div>
              <h1>{theirs[0].toUpperCase() + theirs.slice(1)} account is still protected.</h1>
              <p className="body">
                {you ? 'You are' : `${nameOf(plan.heir)} is`} the named family member for this account. Nothing can move
                while the check-in clock is running. This safeguard keeps {ownerFirst === 'The owner' ? 'the owner' : ownerFirst} in
                full control while they are active. You do not need to do anything right now.
              </p>
            </div>
            {people}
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
                <button className="text-link" disabled={!!action.busy || !status.valid} onClick={() => stepIn(true)}>
                  Try anyway and see it refuse
                </button>
              </div>
              <ActionStatus action={action} />
            </div>
            {account && plans.hasEmergency(address, account) && (
              <div className="box" style={{ display: 'grid', gap: 10 }}>
                {!sos ? (
                  <div className="spread">
                    <span style={{ fontSize: 14 }}>
                      <strong>Has {ownerFirst === 'The owner' ? 'the owner' : ownerFirst} told you their device was stolen?</strong>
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
                        const res = await plans.emergencyTakeOver(address, code, wallet);
                        refresh();
                        return done('You have stepped in and the stolen key is switched off. Nothing has moved yet.', res);
                      });
                    }}
                  >
                    <label className="f-lbl" htmlFor="sos-code">
                      <span>Emergency code from {ownerFirst === 'The owner' ? 'the owner' : ownerFirst}</span>
                      <span className="opt">20 letters and numbers</span>
                    </label>
                    <div className="f-input" style={{ background: 'var(--paper)' }}>
                      <input id="sos-code" className="mono" value={code} onChange={(e) => setCode(e.target.value)} placeholder="XXXX-XXXX-XXXX-XXXX-XXXX" spellCheck={false} autoComplete="off" autoCapitalize="characters" />
                    </div>
                    <p className="small">
                      This hands you the account immediately and switches off {theirs} key for good. Only do it if they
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
            )}
          </div>
        </article>
      </main>
    );
  }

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
            <h1>You can now step in for {ownerFirst === 'The owner' ? 'them' : ownerFirst}.</h1>
            <p className="body">
              {ownerFirst} has not checked in for {period(plan.period)}. Take your time. Nothing moves until you are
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
            <button className="btn cobalt lg block" disabled={!!action.busy} onClick={() => stepIn(false)}>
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
