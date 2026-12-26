import { useEffect, useState, type ReactNode } from 'react';
import { readDocument, specimenId, type Reading } from '../lib/document.ts';
import * as identity from '../lib/identity.ts';
import type { Wallet } from '../lib/network.ts';
import { ActionStatus, Addr, Edge, useAccount, useAction, useBadge } from '../ui.tsx';

const ARTIFACTS = {
  wasm: `${import.meta.env.BASE_URL}zk/adult.wasm`,
  zkey: `${import.meta.env.BASE_URL}zk/adult.zkey`,
};

function Disclosure({ millis }: { millis?: number }) {
  return (
    <div className="seen">
      <div className="glass">
        <h3>The network sees</h3>
        <ul>
          <li>A 256-byte proof{millis !== undefined && `, built here in ${(millis / 1000).toFixed(1)} s`}</li>
          <li>Your account address and today's date</li>
          <li>The statement it proves: “over 18”</li>
          <li>Which issuer's key signed the document</li>
        </ul>
      </div>
      <div className="glass">
        <h3>Never leaves this device</h3>
        <ul>
          <li>Your date of birth</li>
          <li>Your ID photo and name</li>
          <li>Your document number</li>
          <li>The issuer's signature</li>
        </ul>
      </div>
    </div>
  );
}

function Layout({ title, millis, children }: { title: string; millis?: number; children: ReactNode }) {
  return (
    <main className="stage">
      <a className="text-link back" href="#/">
        ← Back to your plan
      </a>
      <article className="folio">
        <div className="folio-left start tone-cobalt">
          <div>
            <span className="pill">Private identity check</span>
            <h1>{title}</h1>
            <p className="soft">
              Your browser reads your ID, then turns it into a zero-knowledge proof: maths that convinces the network
              you are over 18 while revealing nothing else.
            </p>
          </div>
          <Disclosure millis={millis} />
        </div>
        <div className="folio-right" style={{ justifyContent: 'flex-start' }}>
          {children}
        </div>
      </article>
    </main>
  );
}

/** What was found on the chosen document. Shown only on this device. */
function Found({ reading }: { reading: Reading }) {
  const dob = reading.printed?.dob ?? reading.signed?.dob;
  return (
    <ul className="found">
      <li className={reading.printed ? 'yes' : 'no'}>
        {reading.printed ? 'Printed lines read, check digits correct' : 'Printed lines could not be read'}
      </li>
      {dob && <li className="yes">Date of birth found: {new Date(`${dob}T00:00:00Z`).toLocaleDateString('en-GB', { dateStyle: 'long', timeZone: 'UTC' })}</li>}
      <li className={reading.level === 'signed' ? 'yes' : reading.signed ? 'no' : 'maybe'}>
        {reading.level === 'signed'
          ? "Issuer's signature found, valid, and matching the printed details"
          : reading.signed
            ? "A signed code was found but could not be trusted"
            : 'No issuer signature on this document'}
      </li>
    </ul>
  );
}

function ProveForm({ wallet, onProved, upgrade }: { wallet: Wallet; onProved: (millis: number) => void; upgrade?: boolean }) {
  const action = useAction();
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string>();
  const [reading, setReading] = useState<Reading | null>(null);
  const [state, setState] = useState<'idle' | 'reading' | 'failed'>('idle');

  useEffect(() => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    setPreview(url);
    setReading(null);
    setState('reading');
    let live = true;
    readDocument(file).then(
      (found) => live && (setReading(found), setState('idle')),
      () => live && setState('failed'),
    );
    return () => {
      live = false;
      URL.revokeObjectURL(url);
    };
  }, [file]);

  const credential = reading?.credential;
  return (
    <>
      <form
        style={{ display: 'grid', gap: 12 }}
        onSubmit={(e) => {
          e.preventDefault();
          if (!credential) return;
          action.run('Building the proof on this device…', async (step) => {
            const zkp = await identity.prove(wallet.address, credential, ARTIFACTS);
            step('Approve sending the proof to Stellar…');
            const res = await identity.submitProof(wallet, wallet.address, zkp);
            if (res.ok) onProved(zkp.millis);
            return res.ok
              ? { kind: 'good', text: 'Stellar checked your proof and accepted it.', hash: res.hash }
              : { kind: 'bad', text: `Stellar refused it (${res.code}).` };
          });
        }}
      >
        <label className="f-lbl" htmlFor="document">
          <span>Photo of your ID</span>
          <span className="opt">Stays on this device</span>
        </label>
        <div className="file-drop">
          <input id="document" type="file" accept="image/*" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        </div>
        <p className="hint">
          No ID to hand? Try a specimen:{' '}
          <button type="button" className="text-link" onClick={async () => setFile(await specimenId(34))}>
            adult
          </button>{' '}
          ·{' '}
          <button type="button" className="text-link" onClick={async () => setFile(await specimenId(16))}>
            16-year-old
          </button>
        </p>
        {preview && <img className="id-preview" src={preview} alt="The ID you chose" />}
        {state === 'reading' && <p className="hint">Reading the document on this device…</p>}
        {state === 'failed' && <p className="notice bad">That file could not be opened as a photo.</p>}
        {reading && <Found reading={reading} />}
        {reading?.problem && <p className="notice bad">{reading.problem}</p>}
        {reading?.level === 'read' && (
          <p className="demo-note">
            Without an issuer's signature nobody can confirm this ID is genuine, so the wallet will be marked “Photo
            only”, not “Verified”.
          </p>
        )}
        <button className="btn cobalt lg block" disabled={!!action.busy || !credential}>
          {upgrade ? 'Prove it again with this ID' : "Prove I'm over 18"}
        </button>
      </form>
      <ActionStatus action={action} />
    </>
  );
}

export function Identity({ wallet }: { wallet: Wallet }) {
  const { account, loaded } = useAccount(wallet.address);
  const current = useBadge(wallet.address);
  const [millis, setMillis] = useState<number>();
  const proved = (ms: number) => {
    setMillis(ms);
    current.refresh();
  };

  if (!loaded || !current.loaded) {
    return (
      <Edge tag="One moment" title="Checking your account">
        <p>This takes a few seconds.</p>
      </Edge>
    );
  }
  if (!account) {
    return (
      <Edge tag="Empty account" title="Your account has no funds yet">
        <p>Add demo funds from your plan page first.</p>
        <a className="btn cobalt block" href="#/">
          Back to your plan
        </a>
      </Edge>
    );
  }

  if (current.badge) {
    const signed = current.badge.level === 'signed';
    const until = new Date(current.badge.until * 1000).toLocaleDateString('en-US', { dateStyle: 'long' });
    return (
      <Layout title={signed ? "You're verified." : 'Proved from a photo.'} millis={millis}>
        <div>
          <div className="eyebrow">
            Checked by a contract on the network: <Addr value={identity.REGISTRY} />
          </div>
          <p className="body" style={{ marginTop: 16 }}>
            {signed ? (
              <>
                <span className="verified">✓ Verified adult</span> until {until}, from an ID signed by its issuer.
              </>
            ) : (
              <>
                <span className="verified weak">Photo only</span> until {until}. The proof is real, but nobody has
                confirmed the ID in the photo is genuine.
              </>
            )}
          </p>
          <p className="hint" style={{ marginTop: 8 }}>
            Anyone can see that you passed. Nobody can see why.
          </p>
        </div>
        {!signed && (
          <div className="box" style={{ display: 'grid', gap: 12 }}>
            <strong>Have an ID with a signed code?</strong>
            <span className="hint">Prove it again with that ID to become fully verified.</span>
            <ProveForm wallet={wallet} onProved={proved} upgrade />
          </div>
        )}
      </Layout>
    );
  }

  return (
    <Layout title="Prove you're an adult, without showing your ID to anyone.">
      <ProveForm wallet={wallet} onProved={proved} />
      <p className="demo-note">
        Demo: the reading, the proof and the check on the network are real. The only signed IDs are the specimens
        above, signed by a stand-in for a government. No real government's signature is checked yet.
      </p>
    </Layout>
  );
}
