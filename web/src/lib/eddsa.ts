// EdDSA over Baby Jubjub with the Poseidon hash: the signature scheme that
// circomlib's EdDSAPoseidonVerifier checks inside a circuit.
import { hash } from '@stellar/stellar-sdk';
import { Base8, addPoint, inCurve, mulPointEscalar, subOrder, type Point } from '@zk-kit/baby-jubjub';
import { poseidon5 } from 'poseidon-lite';

export type Key = Point<bigint>;
export interface Signature {
  R8: Key;
  S: bigint;
}

const encoder = new TextEncoder();
const sha = (text: string) => new Uint8Array(hash(encoder.encode(text) as never));
const big = (b: Uint8Array) => b.reduce((acc, byte) => (acc << 8n) | BigInt(byte), 0n);
/** A scalar from 512 bits of hash, so the reduction adds no usable bias. */
const scalar = (label: string) => big(Uint8Array.from([...sha(`${label}/a`), ...sha(`${label}/b`)])) % subOrder;
const challenge = (R8: Key, publicKey: Key, message: bigint) =>
  poseidon5([R8[0], R8[1], publicKey[0], publicKey[1], message]);

export class Signer {
  readonly publicKey: Key;
  readonly #secret: bigint;
  readonly #seed: string;

  constructor(seed: string) {
    this.#seed = seed;
    this.#secret = scalar(`key/${seed}`);
    this.publicKey = mulPointEscalar(Base8, this.#secret);
  }

  sign(message: bigint): Signature {
    const r = scalar(`nonce/${this.#seed}/${message}`);
    const R8 = mulPointEscalar(Base8, r);
    // The circuit multiplies the public key by 8, so the secret is scaled to match.
    const S = (r + challenge(R8, this.publicKey, message) * 8n * this.#secret) % subOrder;
    return { R8, S };
  }
}

export function verify(message: bigint, { R8, S }: Signature, publicKey: Key): boolean {
  if (!inCurve(R8) || !inCurve(publicKey) || S < 0n || S >= subOrder) return false;
  const left = mulPointEscalar(Base8, S);
  const right = addPoint(R8, mulPointEscalar(publicKey, 8n * challenge(R8, publicKey, message)));
  return left[0] === right[0] && left[1] === right[1];
}
