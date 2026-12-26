import { useEffect, useState } from 'react';
import { fund, type Wallet } from './lib/network.ts';
import { nameOf, person, remember } from './lib/people.ts';
import { connectExtension, localTestWallet } from './lib/wallet.ts';
import { Identity } from './pages/Identity.tsx';
import { Kin } from './pages/Kin.tsx';
import { Owner } from './pages/Owner.tsx';
import { Vault } from './pages/Vault.tsx';
import { Dial, Edge, Receipts } from './ui.tsx';

function route() {
  const [path, query = ''] = location.hash.replace(/^#\/?/, '').split('?');
  return { page: path === 'kin' || path === 'vault' || path === 'identity' ? path : 'owner', params: new URLSearchParams(query) };
}

const Logo = () => (
  <svg width="26" height="26" viewBox="0 0 26 26" fill="none" aria-hidden="true">
    <circle cx="13" cy="13" r="11" fill="#1F4BFF" stroke="#0E100F" strokeWidth="1.6" />
    <circle cx="13" cy="13" r="6.5" fill="#FFFFFF" stroke="#0E100F" strokeWidth="1.3" />
    <line x1="6.5" y1="13" x2="19.5" y2="13" stroke="#0E100F" strokeWidth="1.5" />
    <circle cx="13" cy="13" r="2.2" fill="#FF7A33" stroke="#0E100F" strokeWidth="1" />
  </svg>
);

const STEPS = [
  ['01 / Name someone', 'Pick who steps in', 'Add their name, relationship, and account address.'],
  ['02 / Set your clock', 'Choose a long window', '6 months is the default so normal travel never triggers it.'],
  ['03 / Share one link', 'Keep them informed', 'No shared passwords, no moving money somewhere new.'],
];

function ConnectProblem({ message, retry, demo }: { message: string; retry: () => void; demo: () => void }) {
  const missing = message.includes('was found');
  const network = message.includes('Switch it');
  return (
    <Edge
      tag={missing ? 'Extension needed' : network ? 'Wrong network' : 'Approval declined'}
      tone={missing ? '' : network ? 'warn' : 'danger'}
      title={missing ? 'Varial is not installed' : network ? 'Switch to Testnet' : 'Confirmation did not go through'}
    >
      <p>
        {missing
          ? 'Axle connects to the Varial browser extension (formerly Freighter). Install it, or explore the full app right now with the interactive demo.'
          : network
            ? 'Axle currently runs on the test network with demo funds. Switch your Varial extension to Testnet to keep going.'
            : `Nothing changed on your account. You can safely try again whenever you are ready. (${message})`}
      </p>
      <button className="btn cobalt block" onClick={demo}>
        Try interactive demo
      </button>
      <button className="btn ink block" onClick={retry}>
        Try again
      </button>
    </Edge>
  );
}

export function App() {
  const [{ page, params }, setRoute] = useState(route);
  const [wallet, setWallet] = useState<Wallet | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    const onChange = () => setRoute(route());
    addEventListener('hashchange', onChange);
    return () => removeEventListener('hashchange', onChange);
  }, []);

  const demo = wallet?.kind === 'test';
  const demoOwner = localTestWallet('A');
  const demoKin = localTestWallet('B');
  const actAs = (who: 'owner' | 'kin') => {
    setError('');
    if (!person(demoOwner.address)) remember(demoOwner.address, 'Isaac');
    if (!person(demoKin.address)) remember(demoKin.address, 'Amara Okafor', 'Sister');
    setWallet(who === 'owner' ? demoOwner : demoKin);
    location.hash = who === 'owner' ? '#/' : `#/kin?owner=${demoOwner.address}`;
    // Testnet hands out free funds, so the demo needs no setup.
    fund(demoOwner.address).catch(() => {});
    fund(demoKin.address).catch(() => {});
  };
  const connect = () => {
    setError('');
    connectExtension().then(setWallet, (e) => setError(e.message));
  };
  const isKin = wallet?.address === demoKin.address;

  return (
    <>
      <header className="topbar">
        <a className="brand" href="#/">
          <Logo />
          <span className="brand-name">Axle</span>
        </a>
        <div className="topbar-right">
          {demo && (
            <div className="role-switch" role="group" aria-label="Demo: whose view">
              <button className={`seg ${isKin ? '' : 'active'}`} aria-pressed={!isKin} onClick={() => actAs('owner')}>
                <span className="wide">Your view</span>
                <span className="narrow">You</span>
              </button>
              <button className={`seg ${isKin ? 'active' : ''}`} aria-pressed={isKin} onClick={() => actAs('kin')}>
                <span className="wide">Family view</span>
                <span className="narrow">Family</span>
              </button>
              <span className="demo-tag">DEMO</span>
            </div>
          )}
          {wallet ? (
            <div className="account-chip">
              <span className="dot" style={isKin ? { background: 'var(--tangerine)' } : undefined} />
              <span>{nameOf(wallet.address)}</span>
              <button
                onClick={() => {
                  setWallet(null);
                  location.hash = '#/';
                }}
              >
                {demo ? 'Exit' : 'Disconnect'}
              </button>
            </div>
          ) : (
            <button className="btn sm round" onClick={connect}>
              Connect Varial
            </button>
          )}
        </div>
      </header>

      {error ? (
        <ConnectProblem message={error} retry={connect} demo={() => actAs('owner')} />
      ) : !wallet && page !== 'kin' ? (
        <main className="landing">
          <section className="head">
            <div className="kicker">A quiet family backup for your account</div>
            <h1>
              If you go silent,
              <br />
              <em>your family isn't locked out.</em>
            </h1>
            <p className="sub">
              Name someone you trust and set a quiet check-in clock. While you are active, nothing moves and nobody
              else holds your keys. If you stay silent until zero, they can step in.
            </p>
            <div className="ctas">
              <button className="btn cobalt" onClick={connect}>
                Connect Varial
              </button>
              <button className="btn" onClick={() => actAs('owner')}>
                Try interactive demo
              </button>
            </div>
          </section>
          <section className="stage3">
            <div className="mcard">
              <div className="mbar" style={{ background: 'var(--cobalt)' }} />
              <div className="mbody">
                <div className="mk" style={{ color: 'var(--cobalt-deep)' }}>
                  Your side · Account owner
                </div>
                <h2 className="mt">Live normally, reset with one tap.</h2>
                <p className="md">
                  Using your account or tapping "I'm still here" resets the full clock. Change your plan or cancel it
                  anytime.
                </p>
              </div>
            </div>
            <Dial left={180 * 86400 - 1} total={180 * 86400} tone="cobalt" kicker="Protected" labels="#1536BD" />
            <div className="mcard">
              <div className="mbar" style={{ background: 'var(--emerald)' }} />
              <div className="mbody">
                <div className="mk" style={{ color: 'var(--emerald-deep)' }}>
                  Their side · Named family
                </div>
                <h2 className="mt">A calm letter, never a cold error.</h2>
                <p className="md">
                  Share one private link with someone you love. If they open it early, they see a reassuring
                  safeguard. At zero, they can step in gently.
                </p>
              </div>
            </div>
          </section>
          <section className="steps">
            {STEPS.map(([n, title, text]) => (
              <div className="step" key={n}>
                <div className="sn">{n.toUpperCase()}</div>
                <div className="st">{title}</div>
                <div className="sd">{text}</div>
              </div>
            ))}
          </section>
        </main>
      ) : (
        <>
          {page === 'owner' && wallet && <Owner key={wallet.address} wallet={wallet} demoHeir={demo ? demoKin.address : undefined} />}
          {page === 'kin' && (
            <Kin
              key={`${params.get('owner')}${wallet?.address}`}
              wallet={wallet}
              initialOwner={params.get('owner') ?? ''}
              names={{ from: params.get('from'), to: params.get('to'), rel: params.get('rel') }}
              connect={connect}
            />
          )}
          {page === 'identity' && wallet && <Identity key={wallet.address} wallet={wallet} />}
          {page === 'vault' && wallet && <Vault key={wallet.address} wallet={wallet} demoHeir={demo ? demoKin.address : undefined} />}
        </>
      )}

      <footer className="quiet-footer">
        <div>
          <span className="qf-pill">
            <span className="dot" />
            Testnet · Demo funds
          </span>
          <span>Your keys stay with you at all times. Test software, not audited.</span>
          {wallet && !demo && page !== 'kin' && (
            <a className="receipt-link" href="#/kin">
              Named as someone's family?
            </a>
          )}
        </div>
        <div>
          <Receipts />
        </div>
      </footer>
    </>
  );
}
