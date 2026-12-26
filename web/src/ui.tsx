import { useCallback, useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { StrKey } from '@stellar/stellar-sdk';
import { badge, type Badge } from './lib/identity.ts';
import { initials, short } from './lib/people.ts';
import { accountUrl, contractUrl, readAccount, txUrl, type AccountState, type Outcome } from './lib/network.ts';

export interface Notice {
  kind: 'good' | 'bad';
  text: string;
  hash?: string;
}

export function done(text: string, o: Outcome): Notice {
  if (o.ok) return { kind: 'good', text, hash: o.hash };
  // Not refused, only unconfirmed: it can still go through, so do not say it failed.
  if (o.code === 'NOT_FOUND') {
    return { kind: 'bad', text: 'Stellar has not confirmed this yet. It may still go through, so check the receipt before trying again.', hash: o.hash };
  }
  return { kind: 'bad', text: `Stellar refused it (${o.code}).` };
}

interface Activity extends Notice {
  hash: string;
}
let activity: Activity[] = [];
const listeners = new Set<() => void>();
function logActivity(text: string, hash: string, kind: Notice['kind']) {
  activity = [{ text, hash, kind }, ...activity].slice(0, 10);
  listeners.forEach((l) => l());
}
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/** Every transaction this session produced, newest first, tucked into the footer. */
export function Receipts() {
  const items = useSyncExternalStore(subscribe, () => activity);
  if (items.length === 0) return <span>Axle · Family continuity for your account</span>;
  return (
    <details className="receipts">
      <summary className="receipt-link">View receipt ↗{items.length > 1 && ` (${items.length})`}</summary>
      <ul>
        {items.map((a) => (
          <li key={a.hash} className={a.kind}>
            <span>{a.text}</span>
            <a href={txUrl(a.hash)} target="_blank" rel="noreferrer">
              {a.hash.slice(0, 8)}… ↗
            </a>
          </li>
        ))}
      </ul>
    </details>
  );
}

/** Runs one thing at a time and keeps its progress line and its result. */
export function useAction() {
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const run = useCallback(
    async (label: string, fn: (step: (text: string) => void) => Promise<Notice | void>) => {
      setBusy(label);
      setNotice(null);
      try {
        const result = await fn(setBusy);
        if (result) setNotice(result);
        if (result?.hash) logActivity(result.text, result.hash, result.kind);
      } catch (e) {
        setNotice({ kind: 'bad', text: e instanceof Error ? e.message : String(e) });
      } finally {
        setBusy(null);
      }
    },
    [],
  );
  return { busy, notice, run };
}

export function ActionStatus({ action }: { action: ReturnType<typeof useAction> }) {
  if (action.busy) {
    return (
      <p className="notice busy" role="status">
        <span className="spinner" aria-hidden="true" />
        {action.busy}
      </p>
    );
  }
  const n = action.notice;
  if (!n) return null;
  return (
    <p className={`notice ${n.kind}`} role={n.kind === 'bad' ? 'alert' : 'status'}>
      {n.text}{' '}
      {n.hash && (
        <a href={txUrl(n.hash)} target="_blank" rel="noreferrer">
          View receipt ↗
        </a>
      )}
    </p>
  );
}

export function useNow(): number {
  const [now, setNow] = useState(() => Date.now() / 1000);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now() / 1000), 1000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

export function period(secs: number): string {
  if (secs === 180 * 86400) return '6 months (180 days)';
  if (secs === 365 * 86400) return '1 year';
  if (secs % 86400 === 0) return `${secs / 86400} day${secs === 86400 ? '' : 's'}`;
  if (secs % 60 === 0) return `${secs / 60} minute${secs === 60 ? '' : 's'}`;
  return `${secs} seconds`;
}

/** Time left as a number and the unit it is counted in. */
export function countdown(left: number): { value: number; unit: string } {
  const s = Math.max(0, Math.ceil(left));
  if (s >= 2 * 86400) return { value: Math.ceil(s / 86400), unit: 'days' };
  if (s >= 2 * 3600) return { value: Math.ceil(s / 3600), unit: 'hours' };
  if (s >= 120) return { value: Math.ceil(s / 60), unit: 'minutes' };
  return { value: s, unit: 'seconds' };
}
export function leftText(left: number) {
  const { value, unit } = countdown(left);
  return `${value} ${value === 1 ? unit.slice(0, -1) : unit}`;
}

/** A moment in plain words. Seconds are shown only when the plan is short enough for them to matter. */
export function when(unix: number, withSeconds = false) {
  const d = new Date(unix * 1000);
  const date = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  const time = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', second: withSeconds ? '2-digit' : undefined });
  return `${date} at ${time}`;
}
export function ago(unix: number, now: number) {
  const s = Math.max(0, now - unix);
  return s < 10 ? 'just now' : `${leftText(s)} ago`;
}

const TONES = { cobalt: '#1F4BFF', emerald: '#0E6F4E', ink: '#0E100F' };
const TICKS = Array.from({ length: 60 }, (_, i) => {
  const a = (i * 6 * Math.PI) / 180;
  const [inner, colour, width] = i % 15 === 0 ? [134, '#0E100F', 2] : i % 5 === 0 ? [139, '#5A625E', 1.1] : [143, '#B5AEA0', 1.1];
  const at = (r: number) => [(180 + r * Math.sin(a)).toFixed(1), (180 - r * Math.cos(a)).toFixed(1)];
  const [x1, y1] = at(inner);
  const [x2, y2] = at(148);
  return <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} stroke={colour} strokeWidth={width} />;
});

/**
 * The check-in clock. The arc is the time left; the marker travels from
 * "you" at the top to "family" at the bottom as the silence goes on.
 */
export function Dial({
  left,
  total,
  tone,
  kicker,
  labels = '#0E100F',
}: {
  left: number;
  total: number;
  tone: keyof typeof TONES;
  kicker: string;
  /** Colour of the two labels outside the dial, to suit the panel behind it. */
  labels?: string;
}) {
  const fraction = Math.min(1, Math.max(0, left / total));
  const length = 2 * Math.PI * 132;
  const { value, unit } = countdown(left);
  // The marker runs clockwise from the top, once round. The coloured arc is the time still ahead of it.
  const turn = (1 - fraction) * 360;
  const knob = { cx: 180, cy: 48 };
  const over = left <= 0;
  return (
    <svg className="dial" viewBox="0 0 360 360" role="timer" aria-label={over ? 'The clock is at zero' : `${leftText(left)} left`}>
      <circle cx="180" cy="180" r="156" fill="#FFFFFF" stroke="#0E100F" strokeWidth="2" />
      <circle cx="180" cy="180" r="110" fill="#FAF8F3" stroke="#E5DEC9" strokeWidth="1.2" />
      <circle cx="180" cy="180" r="132" fill="none" stroke="#E5DEC9" strokeWidth="7" />
      <circle
        className="arc"
        cx="180"
        cy="180"
        r="132"
        fill="none"
        stroke={over ? TONES.ink : TONES[tone]}
        strokeWidth="7"
        strokeLinecap="round"
        strokeDasharray={length}
        strokeDashoffset={over ? 0 : -length * (1 - fraction)}
        transform="rotate(-90 180 180)"
      />
      {TICKS}
      <g className="hand" style={{ transform: `rotate(${turn}deg)` }}>
        <circle {...knob} r="8" fill="#FFFFFF" stroke="#0E100F" strokeWidth="2" />
        <circle {...knob} r="3.5" fill="#FF7A33" />
      </g>
      <text x="180" y="17" textAnchor="middle" fill={labels} fontSize="10.5" fontWeight="700" letterSpacing="0.12em">
        YOU · ACTIVE
      </text>
      <text x="180" y="353" textAnchor="middle" fill={labels} fontSize="10.5" fontWeight="700" letterSpacing="0.12em">
        FAMILY · AT ZERO
      </text>
      <text x="180" y="146" textAnchor="middle" fill={tone === 'cobalt' ? '#1536BD' : tone === 'emerald' ? '#0E6F4E' : '#B84208'} fontSize="10.5" fontWeight="700" letterSpacing="0.13em">
        {kicker.toUpperCase()}
      </text>
      <text className="num" x="180" y="200" textAnchor="middle" fill="#0E100F" fontSize="70">
        {value}
      </text>
      <text x="180" y="226" textAnchor="middle" fill="#4B524E" fontSize="11.5" fontWeight="600" letterSpacing="0.05em">
        {unit.toUpperCase()} LEFT
      </text>
    </svg>
  );
}

export const WINDOWS = [
  { label: '1 min', note: 'Demo only', secs: 60 },
  { label: '30 days', note: 'Short', secs: 30 * 86400 },
  { label: '90 days', note: '3 months', secs: 90 * 86400 },
  { label: '6 months', note: 'Recommended', secs: 180 * 86400 },
  { label: '1 year', note: 'Long', secs: 365 * 86400 },
];

export function Windows({ name, value, onChange }: { name: string; value: number; onChange: (secs: number) => void }) {
  return (
    <div className="win-row" role="radiogroup">
      {WINDOWS.map((o) => (
        <label key={o.secs} className={`win-opt ${o.secs === value ? 'sel' : ''}`}>
          <input type="radio" name={name} checked={o.secs === value} onChange={() => onChange(o.secs)} />
          <div className="wt">{o.label}</div>
          <div className="ws">{o.note}</div>
        </label>
      ))}
    </div>
  );
}

export function Avatar({ address, owner, small }: { address: string; owner?: boolean; small?: boolean }) {
  return (
    <div className={`avatar ${owner ? 'owner' : ''} ${small ? 'sm' : ''}`} aria-hidden="true">
      {initials(address)}
    </div>
  );
}

export function Addr({ value }: { value: string }) {
  const href = value.startsWith('C') ? contractUrl(value) : accountUrl(value);
  return (
    <a className="addr" href={href} target="_blank" rel="noreferrer" title={value}>
      {short(value)}
    </a>
  );
}

/** The wallet's identity verification on chain; null if it has none. */
export function useBadge(address?: string) {
  const [state, setState] = useState<{ badge: Badge | null; loaded: boolean }>({ badge: null, loaded: false });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!address) return;
    let live = true;
    const load = () => badge(address).then((found) => live && setState({ badge: found, loaded: true }));
    load();
    const timer = setInterval(load, 10_000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [address, tick]);
  return { ...state, refresh: useCallback(() => setTick((t) => t + 1), []) };
}

/** A tag beside a wallet that proved its owner is an adult. Shows nothing otherwise. */
export function Verified({ address }: { address: string }) {
  const found = useBadge(address).badge;
  if (!found) return null;
  return found.level === 'signed' ? (
    <span className="verified" title="Proved to be an adult from an ID signed by its issuer. Checked on Stellar.">
      ✓ Verified
    </span>
  ) : (
    <span className="verified weak" title="Proved from a photo of an ID. Nobody has confirmed the ID is genuine.">
      Photo only
    </span>
  );
}

/** A single calm card for edge states: nothing to do, something missing, or something to fix. */
export function Edge({ tag, tone = '', title, children }: { tag: string; tone?: '' | 'warn' | 'danger'; title: string; children?: ReactNode }) {
  return (
    <main className="stage">
      <section className={`ecard ${tone === 'danger' ? 'danger' : ''}`}>
        <span className={`tag ${tone}`} style={{ alignSelf: 'flex-start' }}>
          {tag}
        </span>
        <h1>{title}</h1>
        {children}
      </section>
    </main>
  );
}

export function CopyButton({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="btn ink md"
      onClick={async () => {
        await navigator.clipboard.writeText(text);
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      }}
    >
      {copied ? 'Copied' : label}
    </button>
  );
}

export const xlm = (stroops: bigint) => (Number(stroops) / 1e7).toLocaleString('en-US', { maximumFractionDigits: 2 });

/** Follows an account. `loaded` turns true once the first answer is in. */
export function useAccount(address?: string) {
  const [state, setState] = useState<{ account: AccountState | null; loaded: boolean }>({
    account: null,
    loaded: false,
  });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!address || !StrKey.isValidEd25519PublicKey(address)) return setState({ account: null, loaded: false });
    let live = true;
    const load = () =>
      readAccount(address).then(
        (account) => live && setState({ account, loaded: true }),
        () => {},
      );
    if (tick === 0) setState({ account: null, loaded: false });
    load();
    const timer = setInterval(load, 4000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [address, tick]);
  return { ...state, refresh: useCallback(() => setTick((t) => t + 1), []) };
}
