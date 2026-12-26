import type { Wallet } from '../../lib/network.ts';
import { nameOf, person } from '../../lib/people.ts';
import { Addr, Avatar, Verified } from '../../ui.tsx';

/** How the wallet approves: an extension asks each time, a demo account does not. */
export const approver = (wallet: Wallet) => (wallet.kind === 'extension' ? 'Varial' : 'the demo account');

export function Person({ address, role }: { address: string; role?: string }) {
  const known = person(address);
  return (
    <div className="person">
      <Avatar address={address} />
      <div>
        {role && <div className="label">{role}</div>}
        <div className="name">{nameOf(address)}</div>
        <div className="sub">
          {known?.relation && <span>{known.relation} ·</span>}
          <Addr value={address} />
          <Verified address={address} />
        </div>
      </div>
    </div>
  );
}
