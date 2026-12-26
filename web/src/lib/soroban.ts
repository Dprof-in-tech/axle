import { Operation, TransactionBuilder, rpc, xdr } from '@stellar/stellar-sdk';
import { PASSPHRASE, server, signWith, submit, type Outcome, type Wallet } from './network.ts';

/** Simulates, signs and sends one contract operation paid for by `payer`. */
export async function invoke(payer: Wallet, op: xdr.Operation): Promise<{ outcome: Outcome; result?: xdr.ScVal }> {
  const tx = new TransactionBuilder(await server.getAccount(payer.address), {
    fee: '100000',
    networkPassphrase: PASSPHRASE,
  })
    .addOperation(op)
    .setTimeout(120)
    .build();
  const sim = await server.simulateTransaction(tx);
  if (!rpc.Api.isSimulationSuccess(sim)) {
    throw new SimulationError(rpc.Api.isSimulationError(sim) ? sim.error : 'unknown reason');
  }
  const outcome = await submit(await signWith(payer, rpc.assembleTransaction(tx, sim).build()));
  return { outcome, result: sim.result?.retval };
}

/** Stellar refused the call before it was sent. `detail` is the host's reason. */
export class SimulationError extends Error {
  readonly detail: string;
  constructor(detail: string) {
    super(`Stellar rejected the request: ${detail.split('\n')[0]}`);
    this.detail = detail;
  }
}

export { Operation };
