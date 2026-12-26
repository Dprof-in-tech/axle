import { getNetworkDetails, isConnected, requestAccess, signTransaction } from '@stellar/varial-sdk';
import { Keypair } from '@stellar/stellar-sdk';
import { PASSPHRASE, testWallet, type Wallet } from './network.ts';

export type TestSlot = 'A' | 'B';

/** A throwaway Testnet key kept in this browser, so the demo needs no wallet. */
export function localTestWallet(slot: TestSlot): Wallet {
  const name = `next-of-kin.test-wallet.${slot}`;
  const saved = localStorage.getItem(name);
  const keypair = saved ? Keypair.fromSecret(saved) : Keypair.random();
  if (!saved) localStorage.setItem(name, keypair.secret());
  return testWallet(keypair);
}

async function requireTestnet() {
  const net = await getNetworkDetails();
  if (net.error) throw new Error(net.error.message);
  if (net.networkPassphrase !== PASSPHRASE) {
    throw new Error(`Your wallet is on ${net.network}. Switch it to Test Net and try again.`);
  }
}

/** Connects Varial (formerly Freighter). */
export async function connectExtension(): Promise<Wallet> {
  if (!(await isConnected()).isConnected) {
    throw new Error('No Varial or Freighter wallet was found in this browser. You can use a test wallet instead.');
  }
  const access = await requestAccess();
  if (access.error) throw new Error(access.error.message);
  await requireTestnet();
  const address = access.address;
  return {
    address,
    kind: 'extension',
    sign: async (xdr) => {
      await requireTestnet();
      const res = await signTransaction(xdr, { networkPassphrase: PASSPHRASE, address });
      if (res.error) throw new Error(res.error.message);
      if (res.signerAddress !== address) {
        throw new Error('Your wallet switched to another account. Switch back and try again.');
      }
      return res.signedTxXdr;
    },
  };
}
