import { useEffect, useState } from 'react';
import { StrKey } from '@stellar/stellar-sdk';
import { fromHex, fundContract, toHex, type Wallet } from '../lib/network.ts';
import { firstName, nameOf } from '../lib/people.ts';
import * as vaults from '../lib/vault.ts';
import { ActionStatus, Addr, Windows, leftText, period, useAction, useNow, xlm } from '../ui.tsx';

const STORE = 'next-of-kin.vault';
interface Saved {
  id: string;
  /** Hex seed of the owner's ML-DSA-65 key. Absent when only watching. */
  seed?: string;
}
const load = (): Saved | null => JSON.parse(localStorage.getItem(STORE) ?? 'null');
const wasm = async () =>
  new Uint8Array(await (await fetch(`${import.meta.env.BASE_URL}inheritance_vault.wasm`)).arrayBuffer());

const Back = () => (
  <a className="text-link back" href="#/">
    ← Back to your plan
  </a>
);

export function Vault({ wallet, demoHeir }: { wallet: Wallet; demoHeir?: string }) {
  const [saved, setSaved] = useState<Saved | null>(load);
  const [status, setStatus] = useState<vaults.VaultStatus | null>(null);
  const [heir, setHeir] = useState(demoHeir ?? '');
  const [secs, setSecs] = useState(demoHeir ? 60 : 180 * 86400);
  const [watch, setWatch] = useState('');
  const action = useAction();
  const now = useNow();
  const [tick, setTick] = useState(0);
  const refresh = () => setTick((t) => t + 1);

  const keep = (next: Saved | null) => {
    if (next) localStorage.setItem(STORE, JSON.stringify(next));
    else localStorage.removeItem(STORE);
    setStatus(null);
    setSaved(next);
  };

  const id = saved?.id;
  const payer = wallet.address;
  useEffect(() => {
    if (!id) return;
    let live = true;
    const read = () =>
      vaults.vaultStatus(payer, id).then(
        (s) => live && setStatus(s),
        () => {},
      );
    read();
    const timer = setInterval(read, 5000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [id, payer, tick]);

  if (!saved) {
    const valid = StrKey.isValidEd25519PublicKey(heir.trim());
    return (
      <main className="stage">
        <Back />
        <div className="cards">
          <form
            className="vcard"
            onSubmit={(e) => {
              e.preventDefault();
              action.run('Creating your vault. Confirm each request…', async (step) => {
                const key = vaults.vaultKey();
                const made = await vaults.createVault(wallet, key, heir.trim(), secs, wasm);
                keep({ id: made.id, seed: toHex(key.seed) });
                step('Adding 10,000 test XLM…');
                await fundContract(made.id);
                refresh();
                return { kind: 'good', text: 'Savings vault created and funded.', hash: made.hash };
              });
            }}
          >
            <div className="spread">
              <span className="kicker" style={{ color: 'var(--muted)' }}>
                Optional · Secondary
              </span>
              <span className="tag">Post-quantum protected</span>
            </div>
            <h2>Set aside long-term savings.</h2>
            <p className="muted">
              A quiet pot for money you plan to leave untouched for years. It is opened by a post-quantum key made in
              this browser, so it stays safe even if today's signatures are one day broken. It has its own check-in
              clock.
            </p>
            <div>
              <label className="f-lbl" htmlFor="vault-heir">
                <span>Who should receive it?</span>
                {valid && <span className="ok">● {nameOf(heir.trim())}</span>}
              </label>
              <div className="f-input" style={{ background: 'var(--paper)' }}>
                <input id="vault-heir" className="mono" value={heir} onChange={(e) => setHeir(e.target.value)} placeholder="Their account address, starts with G" spellCheck={false} autoComplete="off" required />
              </div>
            </div>
            <div>
              <div className="f-lbl">
                <span>How long should the clock wait?</span>
              </div>
              <Windows name="vault-window" value={secs} onChange={setSecs} />
            </div>
            <div className="vin">
              <div className="small">Starting deposit</div>
              <div className="amount">
                10,000.00 <small style={{ fontSize: 14 }}>test XLM</small>
              </div>
            </div>
            <button className="btn ink block" disabled={!!action.busy || !valid}>
              Create savings vault
            </button>
            <ActionStatus action={action} />
          </form>
          <div className="vcard paper" style={{ alignSelf: 'start' }}>
            <span className="kicker">Named on someone's vault?</span>
            <h2>Open a savings vault.</h2>
            <p className="muted">Paste the vault ID they shared with you.</p>
            <div className="f-input">
              <input aria-label="Vault ID" className="mono" value={watch} onChange={(e) => setWatch(e.target.value)} placeholder="Starts with C" spellCheck={false} />
            </div>
            <button type="button" className="btn block" disabled={!StrKey.isValidContract(watch.trim())} onClick={() => keep({ id: watch.trim() })}>
              Open vault
            </button>
          </div>
        </div>
      </main>
    );
  }

  const key = saved.seed ? vaults.vaultKey(fromHex(saved.seed)) : null;
  const isHeir = status?.heir === wallet.address;
  const left = status ? status.opensAt - now : 0;
  const open = !!status && left <= 0;
  const act = (label: string, text: string, fn: () => Promise<{ ok: boolean; code: string; hash: string }>) =>
    action.run(label, async () => {
      const res = await fn();
      refresh();
      return res.ok
        ? { kind: 'good', text, hash: res.hash }
        : { kind: 'bad', text: 'The vault refused it on the network: the owner is still active.', hash: res.hash };
    });
  const balance = status ? xlm(status.balance) : '…';

  return (
    <main className="stage">
      <Back />
      <div className="cards">
        <div className={`vcard ${open ? 'paper' : ''}`}>
          <div className="spread">
            <span className="kicker" style={{ color: open ? 'var(--tangerine-deep)' : 'var(--emerald-deep)' }}>
              {open ? 'Ready to claim' : 'Vault running'}
            </span>
            {open ? <span className="tag wait">Unsealed</span> : <span className="tag">Post-quantum protected</span>}
          </div>
          <h2>{open ? 'This savings vault is ready.' : 'Protected for the long term.'}</h2>
          <div className={`vin ${open ? 'dark' : ''}`}>
            <div className="spread small" style={open ? { color: 'var(--muted-dark)' } : undefined}>
              <span>Vault balance · Test funds</span>
              {!open && <strong style={{ color: 'var(--emerald-deep)' }}>● Locked</strong>}
            </div>
            <div className="amount">
              {balance} <small style={{ fontSize: 14 }}>XLM</small>
            </div>
          </div>
          {status ? (
            <p className="muted">
              {open ? 'The clock reached zero. ' : `${leftText(left)} left on a ${period(status.timeoutSecs)} clock. `}
              {isHeir ? 'You are' : `${nameOf(status.heir)} is`} named to receive it. Vault <Addr value={saved.id} />.
            </p>
          ) : (
            <p className="muted">Reading the vault…</p>
          )}
          {key && (
            <>
              <div className="actions">
                <button
                  className="btn ink md"
                  style={{ flex: 1 }}
                  disabled={!!action.busy}
                  onClick={() => act('Signing with your post-quantum key…', 'Checked in with a quantum-safe signature.', () => vaults.heartbeat(wallet, key, saved.id))}
                >
                  <span className="dot" />
                  I'm still here
                </button>
                <button
                  className="btn md"
                  style={{ flex: 1 }}
                  disabled={!!action.busy}
                  onClick={() =>
                    act('Signing with your post-quantum key…', 'Withdrew 1 XLM to your account.', () =>
                      vaults.ownerSend(wallet, key, saved.id, wallet.address, 10_000_000n),
                    )
                  }
                >
                  Withdraw 1 XLM
                </button>
              </div>
              <details className="quiet">
                <summary>Back up your vault key</summary>
                <p>Anyone with this can empty the vault. Without it, only {status ? firstName(status.heir, 'your named family') : 'your named family'} can.</p>
                <code>{saved.seed}</code>
              </details>
            </>
          )}
          {isHeir && (
            <>
              <button
                className="btn cobalt block"
                disabled={!!action.busy || !open}
                onClick={() => act('Moving the vault to your account…', 'The vault was moved to your account.', () => vaults.claim(wallet, saved.id, wasm))}
              >
                {open ? 'Move vault to your account →' : `Unlocks in ${leftText(left)}`}
              </button>
              {wallet.keypair && (
                <div className="spread small">
                  <span>For judges: the same claim through delegated auth (CAP-71). Early, the contract refuses it on the network.</span>
                  <button
                    className="text-link"
                    disabled={!!action.busy}
                    onClick={() =>
                      act('Claiming with delegated auth…', 'Claimed with delegated auth (CAP-71).', () =>
                        vaults.delegatedClaim(wallet, wallet.keypair!, saved.id, !status?.isClaimable),
                      )
                    }
                  >
                    Claim with delegated auth
                  </button>
                </div>
              )}
            </>
          )}
          <ActionStatus action={action} />
          <button className="text-link" style={{ alignSelf: 'flex-start' }} onClick={() => keep(null)}>
            {key ? 'Forget this vault on this device' : 'Close this vault'}
          </button>
        </div>
        {key && (
          <div className="vcard paper" style={{ alignSelf: 'start' }}>
            <span className="kicker">Share with {status ? firstName(status.heir, 'them') : 'them'}</span>
            <h2>Their way in.</h2>
            <p className="muted">They open "Savings vault" in Axle and paste this vault ID. It only works once the clock reaches zero.</p>
            <code className="mono" style={{ fontSize: 11.5, overflowWrap: 'anywhere' }}>
              {saved.id}
            </code>
          </div>
        )}
      </div>
    </main>
  );
}
