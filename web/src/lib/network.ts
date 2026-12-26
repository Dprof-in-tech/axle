import {
  Networks,
  Transaction,
  TransactionBuilder,
  rpc,
  type FeeBumpTransaction,
  type Keypair,
} from '@stellar/stellar-sdk';

export const PASSPHRASE = Networks.TESTNET;
export const server = new rpc.Server('https://soroban-testnet.stellar.org');
const HORIZON = 'https://horizon-testnet.stellar.org';
const FRIENDBOT = 'https://friendbot.stellar.org';
const EXPLORER = 'https://stellar.expert/explorer/testnet';

export const txUrl = (hash: string) => `${EXPLORER}/tx/${hash}`;
export const accountUrl = (address: string) => `${EXPLORER}/account/${address}`;
export const contractUrl = (id: string) => `${EXPLORER}/contract/${id}`;

/** Something that can sign for one address: a browser wallet or a test key. */
export interface Wallet {
  address: string;
  kind: 'extension' | 'test';
  /** Only test wallets expose their key. */
  keypair?: Keypair;
  /** Takes and returns transaction XDR. */
  sign: (xdr: string) => Promise<string>;
}

export function testWallet(kp: Keypair): Wallet {
  return {
    address: kp.publicKey(),
    kind: 'test',
    keypair: kp,
    sign: async (xdr) => {
      const tx = TransactionBuilder.fromXDR(xdr, PASSPHRASE);
      tx.sign(kp);
      return tx.toXDR();
    },
  };
}

export interface Balance {
  asset_type: string;
  asset_code?: string;
  asset_issuer?: string;
  balance: string;
  selling_liabilities?: string;
}

export interface AccountState {
  sequence: bigint;
  /** Unix time of the last activity, or 0 when none was ever recorded. */
  lastActive: number;
  signers: { key: string; weight: number }[];
  thresholds: number[];
  balances: Balance[];
  subentries: number;
  sponsoring: number;
  sponsored: number;
  /** Data entries, base64. */
  data: Record<string, string>;
}

/** Reads an account, or null when it does not exist yet. */
export async function readAccount(address: string): Promise<AccountState | null> {
  const res = await fetch(`${HORIZON}/accounts/${address}`, { cache: 'no-store' });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Could not read the account (${res.status}). Try again in a moment.`);
  const a = await res.json();
  return {
    sequence: BigInt(a.sequence),
    lastActive: Number(a.sequence_time ?? 0),
    signers: a.signers,
    thresholds: [a.thresholds.low_threshold, a.thresholds.med_threshold, a.thresholds.high_threshold],
    balances: a.balances,
    subentries: a.subentry_count,
    sponsoring: a.num_sponsoring,
    sponsored: a.num_sponsored,
    data: a.data,
  };
}

export interface Handover {
  /** Who was given control. */
  to: string;
  /** Unix time. */
  at: number;
  hash: string;
}

/** The most recent time full control of the account was given to another key. */
export async function lastHandover(address: string): Promise<Handover | null> {
  const res = await fetch(`${HORIZON}/accounts/${address}/operations?order=desc&limit=50`, { cache: 'no-store' });
  if (!res.ok) return null;
  const records: Record<string, unknown>[] = (await res.json())._embedded.records;
  const op = records.find((r) => r.type === 'set_options' && r.signer_weight === 255 && r.signer_key !== address);
  return op
    ? { to: String(op.signer_key), at: Date.parse(String(op.created_at)) / 1000, hash: String(op.transaction_hash) }
    : null;
}

export async function fund(address: string): Promise<void> {
  if (await readAccount(address)) return;
  await server.fundAddress(address, FRIENDBOT);
  // Horizon trails the ledger by a moment.
  for (let i = 0; i < 15; i++) {
    if (await readAccount(address)) return;
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error('The test account was funded but is not visible yet. Try again.');
}

export const fundContract = async (id: string) => (await server.fundAddress(id, FRIENDBOT)).txHash;

export interface Outcome {
  ok: boolean;
  /** Result code, for example `txBadMinSeqAgeOrGap`. */
  code: string;
  hash: string;
}

export async function submit(tx: Transaction | FeeBumpTransaction): Promise<Outcome> {
  const sent = await server.sendTransaction(tx);
  if (sent.status !== 'PENDING' && sent.status !== 'DUPLICATE') {
    return { ok: false, code: sent.errorResult ? resultCode(sent.errorResult.result) : sent.status, hash: sent.hash };
  }
  const res = await server.pollTransaction(sent.hash, { attempts: 40 });
  if (res.status === rpc.Api.GetTransactionStatus.NOT_FOUND) return { ok: false, code: 'NOT_FOUND', hash: sent.hash };
  return {
    ok: res.status === rpc.Api.GetTransactionStatus.SUCCESS,
    code: resultCode(res.resultXdr.result),
    hash: sent.hash,
  };
}

type ResultLike = { type: string; innerResultPair?: { result: { result: { type: string } } } };
const resultCode = (r: ResultLike) => r.innerResultPair?.result.result.type ?? r.type;

/** Has a wallet sign, and checks that it signed exactly what it was given. */
export async function signWith(wallet: Wallet, tx: Transaction): Promise<Transaction> {
  const signed = TransactionBuilder.fromXDR(await wallet.sign(tx.toXDR()), PASSPHRASE);
  if (!(signed instanceof Transaction) || toHex(signed.hash()) !== toHex(tx.hash())) {
    throw new Error('The wallet changed the transaction before signing it, so it was not used');
  }
  return signed;
}

export const toHex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
export const fromHex = (s: string) => Uint8Array.from(s.match(/../g) ?? [], (x) => parseInt(x, 16));
export const toBase64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));
export const fromBase64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
