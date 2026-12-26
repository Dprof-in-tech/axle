// Client for the quantum-safe vault contract (../contract).
//
// The owner authorizes with ML-DSA-65 (CAP-87). The next of kin authorizes as
// a CAP-71 delegate, or signs a plain `claim` with any wallet. Fees are paid by
// an ordinary account, which still signs with Ed25519.
import {
  Address,
  Asset,
  Contract,
  Keypair,
  Operation,
  SorobanDataBuilder,
  TransactionBuilder,
  authorizeEntry,
  buildWithDelegatesEntry,
  hash,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
  type Transaction,
} from '@stellar/stellar-sdk';
import { ml_dsa65 } from '@noble/post-quantum/ml-dsa.js';
import { PASSPHRASE, fromHex, server, signWith, submit, toHex, type Outcome, type Wallet } from './network.ts';

/** Must match CONTEXT in contract/src/lib.rs. */
const CONTEXT = new TextEncoder().encode('inheritance-vault/v1');
const XLM = Asset.native().contractId(PASSPHRASE);
const BASE_FEE = '100000';
const AUTH_LEDGERS = 60;

export interface VaultKey {
  /** 32 bytes that recreate the whole key pair. */
  seed: Uint8Array;
  publicKey: Uint8Array;
  secretKey: Uint8Array;
}

export function vaultKey(seed: Uint8Array = crypto.getRandomValues(new Uint8Array(32))): VaultKey {
  return { seed, ...ml_dsa65.keygen(seed) };
}

export interface VaultStatus {
  heir: string;
  isClaimable: boolean;
  lastHeartbeat: number;
  opensAt: number;
  timeoutSecs: number;
  /** Stroops. */
  balance: bigint;
}

interface Call {
  contract: string;
  function: string;
  args: xdr.ScVal[];
}

const address = (a: string) => Address.fromString(a).toScVal();

async function build(payer: string, op: xdr.Operation, data?: xdr.SorobanTransactionData): Promise<Transaction> {
  const builder = new TransactionBuilder(await server.getAccount(payer), {
    fee: data ? '10000000' : BASE_FEE,
    networkPassphrase: PASSPHRASE,
  })
    .addOperation(op)
    .setTimeout(120);
  if (data) builder.setSorobanData(data);
  return builder.build();
}

async function simulate(tx: Transaction, mode?: 'enforce') {
  const sim = await server.simulateTransaction(tx, undefined, mode);
  if (!rpc.Api.isSimulationSuccess(sim)) throw new Error(explain(rpc.Api.isSimulationError(sim) ? sim.error : ''));
  return sim;
}

/** Turns the contract's error codes into plain words. */
function explain(error: string): string {
  if (error.includes('Error(Contract, #1)')) return 'The vault refused: the owner is still active';
  if (error.includes('Error(Contract, #2)')) return 'The vault refused: this is not the next of kin';
  if (error.includes('Error(Contract, #6)')) return 'The vault is empty';
  if (error.includes('Error(Crypto')) return 'The vault refused: the quantum-safe signature is not valid';
  return `Stellar rejected the request: ${error.split('\n')[0] || 'unknown reason'}`;
}

async function read<T>(payer: string, call: Call): Promise<T> {
  const sim = await simulate(await build(payer, Operation.invokeContractFunction(call)));
  return scValToNative(sim.result!.retval) as T;
}

async function run(payer: Wallet, op: xdr.Operation, mode?: 'enforce') {
  const tx = await build(payer.address, op);
  const sim = await simulate(tx, mode);
  const ready = rpc.assembleTransaction(tx, sim).build();
  return { outcome: await submit(await signWith(payer, ready)), result: sim.result?.retval };
}

function mustSucceed(o: Outcome): Outcome {
  if (!o.ok) throw new Error(`The transaction failed: ${o.code}`);
  return o;
}

export async function createVault(
  payer: Wallet,
  key: VaultKey,
  heir: string,
  timeoutSecs: number,
  loadWasm: () => Promise<Uint8Array>,
): Promise<Outcome & { id: string }> {
  const wasm = await loadWasm();
  const wasmHash = hash(wasm);
  try {
    await server.getContractWasmByHash(toHex(wasmHash), 'hex');
  } catch {
    mustSucceed((await run(payer, Operation.uploadContractWasm({ wasm }))).outcome);
  }
  const { outcome, result } = await run(
    payer,
    Operation.createCustomContract({
      address: Address.fromString(payer.address),
      wasmHash,
      salt: crypto.getRandomValues(new Uint8Array(32)),
      constructorArgs: [
        xdr.ScVal.scvBytes(key.publicKey),
        address(heir),
        nativeToScVal(BigInt(timeoutSecs), { type: 'u64' }),
      ],
    }),
  );
  mustSucceed(outcome);
  return { ...outcome, id: Address.fromScVal(result!).toString() };
}

export async function vaultBalance(payer: string, vault: string): Promise<bigint> {
  return BigInt(await read<bigint>(payer, { contract: XLM, function: 'balance', args: [address(vault)] }));
}

export async function vaultStatus(payer: string, vault: string): Promise<VaultStatus> {
  const [s, balance] = await Promise.all([
    read<Record<string, unknown>>(payer, { contract: vault, function: 'get_status', args: [] }),
    vaultBalance(payer, vault),
  ]);
  const last = Number(s.last_heartbeat);
  const timeout = Number(s.timeout_secs);
  return {
    heir: String(s.heir),
    isClaimable: Boolean(s.is_claimable),
    lastHeartbeat: last,
    opensAt: last + timeout,
    timeoutSecs: timeout,
    balance,
  };
}

const transferCall = (vault: string, to: string, stroops: bigint): Call => ({
  contract: XLM,
  function: 'transfer',
  args: [address(vault), address(to), nativeToScVal(stroops, { type: 'i128' })],
});

/** The auth entry the vault has to approve, plus the simulation it came from. */
async function record(payer: Wallet, call: Call) {
  const sim = await simulate(await build(payer.address, Operation.invokeContractFunction(call)));
  const [entry, ...others] = sim.result?.auth ?? [];
  if (!entry || others.length > 0) throw new Error('Expected exactly one authorization to sign');
  return { sim, entry, validUntil: sim.latestLedger + AUTH_LEDGERS };
}

async function ownerCall(payer: Wallet, key: VaultKey, call: Call): Promise<Outcome> {
  const { entry, validUntil } = await record(payer, call);
  const signed = await authorizeEntry(
    entry,
    async (_preimage, payload) => ({
      signatureScVal: xdr.ScVal.scvBytes(
        ml_dsa65.sign(new Uint8Array(payload), key.secretKey, { context: CONTEXT }),
      ),
    }),
    validUntil,
    PASSPHRASE,
  );
  // Simulating again with the signature in place measures the real
  // `__check_auth`, so the transaction reserves enough for it.
  return mustSucceed(
    (await run(payer, Operation.invokeContractFunction({ ...call, auth: [signed] }), 'enforce')).outcome,
  );
}

export const heartbeat = (payer: Wallet, key: VaultKey, vault: string) =>
  ownerCall(payer, key, { contract: vault, function: 'heartbeat', args: [] });

export const ownerSend = (payer: Wallet, key: VaultKey, vault: string, to: string, stroops: bigint) =>
  ownerCall(payer, key, transferCall(vault, to, stroops));

/**
 * The next of kin moves the whole balance as a CAP-71 delegate of the vault.
 * Takes a key rather than a wallet because browser wallets do not sign
 * delegated authorizations yet.
 *
 * With `force`, the transaction is sent even though it is bound to fail, so
 * that the vault's refusal is recorded on chain.
 */
export async function delegatedClaim(payer: Wallet, heir: Keypair, vault: string, force = false): Promise<Outcome> {
  const balance = await vaultBalance(payer.address, vault);
  if (balance <= 0n) throw new Error('The vault is empty');
  const call = transferCall(vault, heir.publicKey(), balance);
  const { sim, entry, validUntil } = await record(payer, call);
  const signed = await authorizeEntry(
    buildWithDelegatesEntry({
      entry,
      validUntilLedgerSeq: validUntil,
      delegates: [{ address: heir.publicKey() }],
    }),
    heir,
    validUntil,
    PASSPHRASE,
    heir.publicKey(),
  );
  const op = Operation.invokeContractFunction({ ...call, auth: [signed] });
  if (!force) return mustSucceed((await run(payer, op, 'enforce')).outcome);

  // The first simulation does not run `__check_auth`, so add what it needs.
  const wasmHash = fromHex(await vaultWasmHash(vault));
  const data = new SorobanDataBuilder(sim.transactionData.build());
  const { instructions, diskReadBytes, writeBytes } = data.build().resources;
  // Stellar rejects a footprint that lists the same key twice.
  const known = new Set([...data.getReadOnly(), ...data.getReadWrite()].map((k) => toHex(k.toXDR())));
  const needed = [
    new Contract(vault).getFootprint(),
    xdr.LedgerKey.contractCode(new xdr.LedgerKeyContractCode({ hash: new xdr.Hash(wasmHash) })),
  ].filter((k) => !known.has(toHex(k.toXDR())));
  data
    .appendFootprint(needed, [])
    .setResources(instructions + 20_000_000, diskReadBytes + 1_000, writeBytes + 1_000)
    .setResourceFee(5_000_000);
  return submit(await signWith(payer, await build(payer.address, op, data.build())));
}

async function vaultWasmHash(vault: string): Promise<string> {
  const entry = await server.getContractData(vault, xdr.ScVal.scvLedgerKeyContractInstance());
  const val = entry.val.type === 'contractData' ? entry.val.contractData.val : undefined;
  const executable = val?.type === 'scvContractInstance' ? val.instance.executable : undefined;
  if (executable?.type !== 'contractExecutableWasm') throw new Error('Could not read the vault contract');
  return toHex(toBytes(executable.wasmHash));
}

const toBytes = (v: unknown): Uint8Array => (v instanceof Uint8Array ? v : (v as { value: Uint8Array }).value);

/**
 * The next of kin claims with an ordinary transaction from their own wallet.
 *
 * Their wallet signs for whatever the contract does, so the contract is first
 * checked to be running this app's vault code. A look-alike contract could
 * otherwise ask the wallet to pay someone else.
 */
export async function claim(heir: Wallet, vault: string, loadWasm: () => Promise<Uint8Array>): Promise<Outcome> {
  const expected = toHex(hash((await loadWasm()) as never));
  if ((await vaultWasmHash(vault)) !== expected) {
    throw new Error('This is not an Axle vault, so nothing was signed');
  }
  const op = Operation.invokeContractFunction({ contract: vault, function: 'claim', args: [address(XLM)] });
  return mustSucceed((await run(heir, op)).outcome);
}
