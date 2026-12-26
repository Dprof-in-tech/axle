// Identity badge backed by a real zero-knowledge proof.
//
// The browser proves "an issuer signed a document carrying my date of birth,
// that date makes me an adult, and this is my wallet" with Groth16
// (../../../circuits/adult.circom). The registry contract (../../../identity)
// verifies the proof on Stellar. The date of birth, the document number and
// the issuer's signature never leave the browser.
//
// DEMO: both issuer keys below are built into the app.
// - `signed` stands in for a government that signs the QR code on its IDs.
//   It is used only to print specimen IDs.
// - `read` signs a date of birth the app merely read from a photo, so that
//   level proves nothing about the document being genuine.
import { Address, Operation, hash, nativeToScVal, rpc, scValToNative, xdr } from '@stellar/stellar-sdk';
import { poseidon2 } from 'poseidon-lite';
import { groth16 } from 'snarkjs';
import { Signer, verify, type Key, type Signature } from './eddsa.ts';
import registry from './identity.json' with { type: 'json' };
import { server, type Outcome, type Wallet } from './network.ts';
import { SimulationError, invoke } from './soroban.ts';

export const REGISTRY: string = registry.contractId;
/** Must match DOB_OFFSET in the circuit. */
const DOB_OFFSET = 40000;
const DAY_MS = 86_400_000;
const encoder = new TextEncoder();

export type Level = 'read' | 'signed';
export const ISSUERS: Record<Level, Signer> = {
  signed: new Signer('next-of-kin demo government'),
  read: new Signer('next-of-kin demo reader'),
};

/** A date of birth and document number, signed by an issuer. */
export interface Credential {
  /** YYYY-MM-DD */
  dob: string;
  number: string;
  issuer: Key;
  signature: Signature;
}

export interface Artifacts {
  /** URL in the browser, file path in Node. */
  wasm: string;
  zkey: string;
}

export interface Zkp {
  /** 256 bytes: A (G1), B (G2), C (G1). */
  proof: { a: Uint8Array; b: Uint8Array; c: Uint8Array };
  today: number;
  issuer: Key;
  millis: number;
}

const word = (n: string | bigint) => {
  const out = new Uint8Array(32);
  let v = BigInt(n);
  for (let i = 31; i >= 0; i--, v >>= 8n) out[i] = Number(v & 0xffn);
  return out;
};
const join = (...parts: Uint8Array[]) => Uint8Array.from(parts.flatMap((p) => [...p]));

/** Text as a field element: SHA-256 with the top byte cleared. */
function textField(text: string): bigint {
  const digest = new Uint8Array(hash(encoder.encode(text) as never));
  digest[0] = 0;
  return digest.reduce((acc, byte) => (acc << 8n) | BigInt(byte), 0n);
}

function dobDay(dob: string): number {
  const born = Date.parse(`${dob}T00:00:00Z`);
  const day = Math.floor(born / DAY_MS) + DOB_OFFSET;
  if (Number.isNaN(born) || day < 0 || day >= 2 ** 17) throw new Error('That date of birth is out of range');
  return day;
}

/** What an issuer signs: the date of birth and the document number. */
const signedMessage = (dob: string, number: string) => poseidon2([BigInt(dobDay(dob)), textField(number)]);

export function issueWith(key: Signer, dob: string, number: string): Credential {
  return { dob, number, issuer: key.publicKey, signature: key.sign(signedMessage(dob, number)) };
}

/** Issues a credential with one of the demo keys. */
export const issue = (level: Level, dob: string, number: string) => issueWith(ISSUERS[level], dob, number);

/** False for a bad signature and for a credential too malformed to check. */
export function signatureHolds(c: Credential): boolean {
  try {
    return verify(signedMessage(c.dob, c.number), c.signature, c.issuer);
  } catch {
    return false;
  }
}

/** Which trusted issuer signed the credential, if any. */
export function levelOf(c: Credential): Level | null {
  const is = (level: Level) => ISSUERS[level].publicKey.every((v, i) => v === c.issuer[i]);
  return is('signed') ? 'signed' : is('read') ? 'read' : null;
}

export class NotAnAdult extends Error {
  constructor() {
    super('No proof could be made: the date of birth on this document is under 18.');
  }
}

/** Builds the proof. Everything in `credential` stays on this device. */
export async function prove(address: string, credential: Credential, artifacts: Artifacts, now = Date.now()): Promise<Zkp> {
  if (!signatureHolds(credential)) throw new Error('The signature on this document is not valid.');
  const today = Math.floor(now / DAY_MS);
  const started = performance.now();
  let result;
  try {
    result = await groth16.fullProve(
      {
        today,
        wallet: textField(address).toString(),
        issuerAx: credential.issuer[0].toString(),
        issuerAy: credential.issuer[1].toString(),
        dob: dobDay(credential.dob),
        document: textField(credential.number).toString(),
        R8x: credential.signature.R8[0].toString(),
        R8y: credential.signature.R8[1].toString(),
        S: credential.signature.S.toString(),
      },
      artifacts.wasm,
      artifacts.zkey,
    );
  } catch (e) {
    // The signature was checked above, so the only unmet condition is age.
    if (String(e).includes('Assert Failed')) throw new NotAnAdult();
    throw e;
  }
  const { pi_a, pi_b, pi_c } = result.proof;
  return {
    proof: {
      a: join(word(pi_a[0]), word(pi_a[1])),
      // The contract wants each G2 coordinate as (c1, c0); snarkjs gives (c0, c1).
      b: join(word(pi_b[0][1]), word(pi_b[0][0]), word(pi_b[1][1]), word(pi_b[1][0])),
      c: join(word(pi_c[0]), word(pi_c[1])),
    },
    today,
    issuer: credential.issuer,
    millis: Math.round(performance.now() - started),
  };
}

const struct = (fields: Record<string, xdr.ScVal>) =>
  xdr.ScVal.scvMap(
    Object.keys(fields)
      .sort()
      .map((key) => new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(key), val: fields[key] })),
  );
const bytes = (b: Uint8Array) => xdr.ScVal.scvBytes(b);
export const issuerKey = (p: Key) =>
  struct({ x: nativeToScVal(p[0], { type: 'u256' }), y: nativeToScVal(p[1], { type: 'u256' }) });

/** Has Stellar check the proof. The wallet being verified must send it itself. */
export async function submitProof(wallet: Wallet, zkp: Zkp): Promise<Outcome> {
  try {
    const op = Operation.invokeContractFunction({
      contract: REGISTRY,
      function: 'verify',
      args: [
        Address.fromString(wallet.address).toScVal(),
        struct({ a: bytes(zkp.proof.a), b: bytes(zkp.proof.b), c: bytes(zkp.proof.c) }),
        nativeToScVal(zkp.today, { type: 'u32' }),
        issuerKey(zkp.issuer),
      ],
    });
    return (await invoke(wallet, op)).outcome;
  } catch (e) {
    if (e instanceof SimulationError && e.detail.includes('Error(Contract, #2)')) {
      throw new Error('Stellar checked the proof and rejected it.');
    }
    if (e instanceof SimulationError && e.detail.includes('Error(Contract, #4)')) {
      throw new Error('Stellar does not trust whoever signed this document.');
    }
    throw e;
  }
}

export interface Badge {
  /** Unix time. */
  until: number;
  level: Level;
}

/** The wallet's verification on chain, or null when it has none. */
export async function badge(address: string): Promise<Badge | null> {
  const key = xdr.ScVal.scvVec([xdr.ScVal.scvSymbol('Verified'), Address.fromString(address).toScVal()]);
  let entry;
  try {
    entry = await server.getContractData(REGISTRY, key, rpc.Durability.Persistent);
  } catch {
    return null; // no entry
  }
  const data = entry.val.type === 'contractData' ? entry.val.contractData.val : undefined;
  if (!data) return null;
  const { expires, level } = scValToNative(data) as { expires: bigint; level: number };
  if (Number(expires) <= Date.now() / 1000) return null;
  return { until: Number(expires), level: level === 2 ? 'signed' : 'read' };
}

/** Verification key in the contract's layout, from snarkjs's JSON. */
export function verificationKey(vk: {
  vk_alpha_1: string[];
  vk_beta_2: string[][];
  vk_gamma_2: string[][];
  vk_delta_2: string[][];
  IC: string[][];
}): xdr.ScVal {
  const g1 = (p: string[]) => bytes(join(word(p[0]), word(p[1])));
  const g2 = (p: string[][]) => bytes(join(word(p[0][1]), word(p[0][0]), word(p[1][1]), word(p[1][0])));
  return struct({
    alpha: g1(vk.vk_alpha_1),
    beta: g2(vk.vk_beta_2),
    gamma: g2(vk.vk_gamma_2),
    delta: g2(vk.vk_delta_2),
    ic: xdr.ScVal.scvVec(vk.IC.map(g1)),
  });
}
