// Next of kin for an existing Stellar account, with no contract.
//
// The owner signs a "handover" ahead of time: a transaction that adds the next
// of kin as a full signer. CAP-21 preconditions keep it invalid until the
// account has been inactive for the chosen period, and every transaction the
// owner sends restarts that timer.
//
// The handover's parameters and signature are stored as data entries on the
// owner's account, so the next of kin can rebuild it from the owner's address.
import { Account, Asset, Keypair, Operation, StrKey, Transaction, TransactionBuilder, hash } from '@stellar/stellar-sdk';
import {
  PASSPHRASE,
  fromBase64,
  readAccount,
  server,
  signWith,
  submit,
  toBase64,
  type AccountState,
  type Balance,
  type Outcome,
  type Wallet,
} from './network.ts';

const PLAN_KEY = 'next_of_kin.plan';
const SIGNATURE_KEY = 'next_of_kin.sig';
/** SHA-256 of the emergency code, and the owner's signature on the emergency handover. */
const EMERGENCY_KEY = 'next_of_kin.sos';
const EMERGENCY_SIGNATURE_KEY = 'next_of_kin.sos_sig';
const VERSION = 1;
const PLAN_LENGTH = 57;
/** Highest fee bid per operation, in stroops. Stellar charges the going rate. */
const FEE = '100000';
/** Transactions the owner can send before the handover would go stale. */
const SEQUENCE_ROOM = 1_000_000_000n;
export const MIN_PERIOD_SECS = 60;

export interface Plan {
  heir: string;
  /** Seconds of silence before the handover becomes valid. */
  period: number;
  /** The handover is valid while minSequence <= account sequence < sequence. */
  minSequence: bigint;
  sequence: bigint;
}

export interface PlanStatus {
  plan: Plan;
  /** False when the stored signature does not match, so the plan cannot work. */
  valid: boolean;
  lastActive: number;
  /** Unix time from which the next of kin can take over. */
  opensAt: number;
}

/** Rebuilds the exact transaction the owner signed. */
export function buildHandover(owner: string, plan: Plan): Transaction {
  const source = new Account(owner, (plan.sequence - 1n).toString());
  return new TransactionBuilder(source, { fee: FEE, networkPassphrase: PASSPHRASE })
    // Clearing the plan first frees more reserve than the new signer needs, so
    // the handover cannot fail because the wallet is nearly empty.
    .addOperation(Operation.manageData({ name: PLAN_KEY, value: null }))
    .addOperation(Operation.manageData({ name: SIGNATURE_KEY, value: null }))
    .addOperation(Operation.setOptions({ signer: { ed25519PublicKey: plan.heir, weight: 255 } }))
    .setMinAccountSequence(plan.minSequence.toString())
    .setMinAccountSequenceAge(BigInt(plan.period))
    .setTimeout(0)
    .build();
}

// ---- Emergency handover ----------------------------------------------------
// For a stolen device. It has no waiting period, but Stellar only accepts it
// with two more things: the emergency code, which only the owner holds, and a
// signature from the next of kin. It also switches the owner's key off, so
// whoever holds the stolen device can no longer sign.

const CODE_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const CODE_LENGTH = 20; // 100 bits

/** A fresh emergency code, shown to the owner once and never stored. */
export function newEmergencyCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(CODE_LENGTH));
  const chars = Array.from(bytes, (b) => CODE_ALPHABET[b & 31]);
  return chars.join('').replace(/(.{4})(?=.)/g, '$1-');
}

/** The code as typed or read out: case, dashes and look-alike letters do not matter. */
export function normalizeCode(typed: string): string | null {
  const code = typed.toUpperCase().replace(/[^0-9A-Z]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1').replace(/U/g, 'V');
  return code.length === CODE_LENGTH && [...code].every((c) => CODE_ALPHABET.includes(c)) ? code : null;
}

const codeBytes = (code: string) => new TextEncoder().encode(code);
export function emergencyHash(code: string): Uint8Array {
  const normal = normalizeCode(code);
  if (!normal) throw new Error('That is not a complete emergency code');
  return new Uint8Array(hash(codeBytes(normal) as never));
}

/** Rebuilds the emergency handover the owner signed. It shares the plan's sequence number, so only one of the two can ever be used. */
export function buildEmergency(owner: string, plan: Plan, codeHash: Uint8Array): Transaction {
  const source = new Account(owner, (plan.sequence - 1n).toString());
  return new TransactionBuilder(source, { fee: FEE, networkPassphrase: PASSPHRASE })
    .addOperation(Operation.manageData({ name: PLAN_KEY, value: null }))
    .addOperation(Operation.manageData({ name: SIGNATURE_KEY, value: null }))
    .addOperation(Operation.manageData({ name: EMERGENCY_KEY, value: null }))
    .addOperation(Operation.manageData({ name: EMERGENCY_SIGNATURE_KEY, value: null }))
    .addOperation(Operation.setOptions({ signer: { ed25519PublicKey: plan.heir, weight: 255 } }))
    .addOperation(Operation.setOptions({ masterWeight: 0 }))
    .setMinAccountSequence(plan.minSequence.toString())
    .setExtraSigners([StrKey.encodeSha256Hash(codeHash as never), plan.heir])
    .setTimeout(0)
    .build();
}

/** True when the account carries a working emergency handover for its current plan. */
export function hasEmergency(owner: string, account: AccountState): boolean {
  const status = planStatus(owner, account);
  const stored = account.data[EMERGENCY_KEY];
  const signature = account.data[EMERGENCY_SIGNATURE_KEY];
  if (!status?.valid || !stored || !signature) return false;
  const codeHash = fromBase64(stored);
  return (
    codeHash.length === 32 &&
    Keypair.fromPublicKey(owner).verify(buildEmergency(owner, status.plan, codeHash).hash(), fromBase64(signature))
  );
}

/**
 * Hands the account to the next of kin at once and switches the owner's key
 * off. Needs the emergency code and the next of kin's own wallet.
 */
export async function emergencyTakeOver(owner: string, code: string, heir: Wallet): Promise<Outcome> {
  const normal = normalizeCode(code);
  if (!normal) throw new Error('That is not a complete emergency code. It has 20 letters and numbers.');
  const account = await readAccount(owner);
  const status = account && planStatus(owner, account);
  if (!account || !status || !hasEmergency(owner, account)) throw new Error('This account has no emergency unlock');
  if (heir.address !== status.plan.heir) throw new Error('Only the named family member can use the emergency code');
  const codeHash = fromBase64(account.data[EMERGENCY_KEY]);
  if (toBase64(emergencyHash(normal)) !== toBase64(codeHash)) throw new Error('That emergency code is not the right one for this account');
  const tx = buildEmergency(owner, status.plan, codeHash);
  tx.addSignature(owner, account.data[EMERGENCY_SIGNATURE_KEY]);
  tx.signHashX(codeBytes(normal) as never);
  return submit(await signWith(heir, tx));
}

export function encodePlan(plan: Plan): Uint8Array {
  const out = new Uint8Array(PLAN_LENGTH);
  const view = new DataView(out.buffer);
  out[0] = VERSION;
  out.set(StrKey.decodeEd25519PublicKey(plan.heir), 1);
  view.setBigUint64(33, BigInt(plan.period));
  view.setBigInt64(41, plan.minSequence);
  view.setBigInt64(49, plan.sequence);
  return out;
}

export function decodePlan(bytes: Uint8Array): Plan | null {
  if (bytes.length !== PLAN_LENGTH || bytes[0] !== VERSION) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return {
    heir: StrKey.encodeEd25519PublicKey(bytes.slice(1, 33)),
    period: Number(view.getBigUint64(33)),
    minSequence: view.getBigInt64(41),
    sequence: view.getBigInt64(49),
  };
}

export function planStatus(owner: string, account: AccountState): PlanStatus | null {
  const stored = account.data[PLAN_KEY];
  const plan = stored ? decodePlan(fromBase64(stored)) : null;
  if (!plan) return null;
  const signature = account.data[SIGNATURE_KEY];
  const inRange = account.sequence >= plan.minSequence && account.sequence < plan.sequence;
  return {
    plan,
    valid:
      inRange &&
      // A second signer or raised thresholds would make Stellar reject the handover.
      unsupportedReason(owner, account) === null &&
      !!signature &&
      Keypair.fromPublicKey(owner).verify(buildHandover(owner, plan).hash(), fromBase64(signature)),
    lastActive: account.lastActive,
    opensAt: account.lastActive + plan.period,
  };
}

/** Why this wallet cannot have a plan, or null when it can. */
export function unsupportedReason(owner: string, account: AccountState): string | null {
  const others = account.signers.some((s) => s.key !== owner && s.weight > 0);
  const master = account.signers.find((s) => s.key === owner)?.weight ?? 0;
  if (others || master < Math.max(1, ...account.thresholds)) {
    return 'This wallet is shared or has custom signing rules. Only single-owner wallets are supported for now.';
  }
  return null;
}

async function ownerTransaction(wallet: Wallet, operations: ReturnType<typeof Operation.bumpSequence>[]) {
  const builder = new TransactionBuilder(await server.getAccount(wallet.address), {
    fee: FEE,
    networkPassphrase: PASSPHRASE,
  }).setTimeout(300);
  for (const op of operations) builder.addOperation(op);
  return submit(await signWith(wallet, builder.build()));
}

/**
 * Creates or replaces the plan. The wallet signs the handover, then the
 * emergency handover when `emergencyCode` is given, then the transaction that
 * stores them. `onStep` counts those approvals.
 */
export async function savePlan(
  wallet: Wallet,
  heir: string,
  period: number,
  onStep: (step: 1 | 2 | 3) => void = () => {},
  emergencyCode?: string,
): Promise<Outcome> {
  if (!StrKey.isValidEd25519PublicKey(heir)) throw new Error('Enter a Stellar address that starts with G');
  if (heir === wallet.address) throw new Error('Your next of kin needs their own wallet');
  if (!Number.isSafeInteger(period) || period < MIN_PERIOD_SECS) throw new Error('Choose a longer period');
  const account = await readAccount(wallet.address);
  if (!account) throw new Error('This wallet has no funds yet');
  const unsupported = unsupportedReason(wallet.address, account);
  if (unsupported) throw new Error(unsupported);

  const current = BigInt((await server.getAccount(wallet.address)).sequenceNumber());
  const previous = retirable(planStatus(wallet.address, account)?.plan, current);
  // The handover stays invalid until the storing transaction has landed. That
  // matters because an account with no recorded activity counts as inactive
  // forever: without this lower bound the next of kin could get in at once.
  const next = current + 1n;
  const minSequence = previous && previous.sequence > next ? previous.sequence : next;
  const plan: Plan = { heir, period, minSequence, sequence: minSequence + SEQUENCE_ROOM };

  onStep(1);
  const handover = await signWith(wallet, buildHandover(wallet.address, plan));
  const signature = handover.signatures[0]?.signature;
  const bytes = signature && rawBytes(signature);
  if (!bytes || !Keypair.fromPublicKey(wallet.address).verify(handover.hash(), bytes)) {
    throw new Error('The wallet did not return a valid signature');
  }

  const sign = async (tx: Transaction) => {
    const signed = await signWith(wallet, tx);
    const raw = signed.signatures[0]?.signature;
    const out = raw && rawBytes(raw);
    if (!out || !Keypair.fromPublicKey(wallet.address).verify(signed.hash(), out)) {
      throw new Error('The wallet did not return a valid signature');
    }
    return out;
  };
  const emergency: ReturnType<typeof Operation.manageData>[] = [];
  if (emergencyCode) {
    onStep(2);
    const codeHash = emergencyHash(emergencyCode);
    const signed = await sign(buildEmergency(wallet.address, plan, codeHash));
    emergency.push(
      Operation.manageData({ name: EMERGENCY_KEY, value: codeHash as never }),
      Operation.manageData({ name: EMERGENCY_SIGNATURE_KEY, value: signed as never }),
    );
  } else {
    // A plan saved without one must not leave an older emergency entry behind.
    for (const name of [EMERGENCY_KEY, EMERGENCY_SIGNATURE_KEY]) {
      if (account.data[name]) emergency.push(Operation.manageData({ name, value: null }));
    }
  }

  onStep(emergencyCode ? 3 : 2);
  return ownerTransaction(wallet, [
    Operation.manageData({ name: PLAN_KEY, value: encodePlan(plan) as never }),
    Operation.manageData({ name: SIGNATURE_KEY, value: bytes as never }),
    ...(emergency as never[]),
    // Moving past the old handover's sequence number kills it for good.
    ...(previous ? [Operation.bumpSequence({ bumpTo: previous.sequence.toString() })] : []),
  ]);
}

/**
 * The stored plan, if its sequence number is one this app could have written.
 * Retiring a plan means bumping the account to that number, and an account
 * bumped to a huge number from a corrupt entry could never transact again.
 */
function retirable(plan: Plan | undefined, current: bigint): Plan | undefined {
  return plan && plan.sequence > current && plan.sequence - current <= 2n * SEQUENCE_ROOM ? plan : undefined;
}

/** Other keys that can currently sign for the account. */
export const otherSigners = (owner: string, account: AccountState) =>
  account.signers.filter((s) => s.key !== owner && s.weight > 0).map((s) => s.key);

/** True when the owner's own key is enough to change who can sign. */
export function canRemoveSigners(owner: string, account: AccountState): boolean {
  const master = account.signers.find((s) => s.key === owner)?.weight ?? 0;
  return otherSigners(owner, account).length > 0 && master >= Math.max(1, account.thresholds[2]);
}

/** Removes every other signer, leaving the owner as the only key. */
export async function removeOtherSigners(wallet: Wallet): Promise<Outcome> {
  const account = await readAccount(wallet.address);
  if (!account || !canRemoveSigners(wallet.address, account)) throw new Error('This account cannot remove its other signers on its own');
  return ownerTransaction(
    wallet,
    otherSigners(wallet.address, account).map((key) => Operation.setOptions({ signer: { ed25519PublicKey: key, weight: 0 } })) as never,
  );
}

/** Restarts the timer. Any other transaction from the wallet does the same. */
export const checkIn = (wallet: Wallet) => ownerTransaction(wallet, [Operation.bumpSequence({ bumpTo: '0' })]);

/** Cancels the plan. Copies of the old handover stop working too. */
export async function cancelPlan(wallet: Wallet): Promise<Outcome> {
  const account = await readAccount(wallet.address);
  const status = account && planStatus(wallet.address, account);
  if (!account || !status) throw new Error('There is no plan to cancel');
  const retire = retirable(status.plan, account.sequence);
  return ownerTransaction(wallet, [
    ...(retire ? [Operation.bumpSequence({ bumpTo: retire.sequence.toString() })] : []),
    Operation.manageData({ name: PLAN_KEY, value: null }),
    ...[SIGNATURE_KEY, EMERGENCY_KEY, EMERGENCY_SIGNATURE_KEY]
      .filter((name) => account.data[name])
      .map((name) => Operation.manageData({ name, value: null })),
  ]);
}

/**
 * Submits the stored handover. Nobody has to sign: the owner already did, and
 * Stellar enforces the timer.
 */
export async function takeOver(owner: string): Promise<Outcome> {
  const account = await readAccount(owner);
  const status = account && planStatus(owner, account);
  if (!account || !status) throw new Error('This wallet has no next of kin plan');
  if (!status.valid) throw new Error('This plan is damaged and cannot be used');
  const tx = buildHandover(owner, status.plan);
  tx.addSignature(owner, account.data[SIGNATURE_KEY]);
  return submit(tx);
}

/** The other key that has taken full control of the account, if a handover has happened. */
export const controller = (owner: string, account: AccountState) =>
  account.signers.find((s) => s.key !== owner && s.weight === 255)?.key;

export const isSigner = (account: AccountState, address: string) =>
  account.signers.some((s) => s.key === address && s.weight > 0);

const isIssued = (b: Balance) => b.asset_type === 'credit_alphanum4' || b.asset_type === 'credit_alphanum12';
const stroops = (amount: string) => BigInt(amount.replace('.', ''));
const amount = (s: bigint) => `${s / 10_000_000n}.${(s % 10_000_000n).toString().padStart(7, '0')}`;

/** What can leave the account, keeping the minimum XLM reserve in place. */
export function movable(account: AccountState, xlmOnly = false): { asset: Asset; amount: string }[] {
  const out: { asset: Asset; amount: string }[] = [];
  for (const b of account.balances) {
    let free = stroops(b.balance) - stroops(b.selling_liabilities ?? '0.0000000');
    if (b.asset_type === 'native') {
      free -= BigInt(2 + account.subentries + account.sponsoring - account.sponsored) * 5_000_000n;
      if (free > 0n) out.push({ asset: Asset.native(), amount: amount(free) });
    } else if (!xlmOnly && isIssued(b) && free > 0n) {
      out.push({ asset: new Asset(b.asset_code!, b.asset_issuer!), amount: amount(free) });
    }
  }
  // One transaction holds 100 operations and an asset can need two.
  return out.slice(0, 50);
}

/**
 * After a takeover, moves the balances to the next of kin's own wallet. The
 * next of kin's account is the transaction source because wallets only sign
 * for their active account; each payment names the owner's account instead.
 */
export async function moveFunds(owner: string, heir: Wallet, xlmOnly = false): Promise<Outcome> {
  const [from, to] = await Promise.all([readAccount(owner), readAccount(heir.address)]);
  if (!from || !to) throw new Error('Both wallets need to exist on Testnet');
  const items = movable(from, xlmOnly);
  if (items.length === 0) throw new Error('There is nothing left to move');
  const builder = new TransactionBuilder(await server.getAccount(heir.address), {
    fee: FEE,
    networkPassphrase: PASSPHRASE,
  }).setTimeout(300);
  for (const { asset, amount } of items) {
    const known =
      asset.isNative() ||
      asset.getIssuer() === heir.address ||
      to.balances.some((b) => b.asset_code === asset.getCode() && b.asset_issuer === asset.getIssuer());
    if (!known) builder.addOperation(Operation.changeTrust({ asset }));
    builder.addOperation(Operation.payment({ source: owner, destination: heir.address, asset, amount }));
  }
  return submit(await signWith(heir, builder.build()));
}

function rawBytes(v: unknown): Uint8Array {
  if (v instanceof Uint8Array) return new Uint8Array(v);
  return new Uint8Array((v as { value: Uint8Array }).value);
}

export { toBase64 };
