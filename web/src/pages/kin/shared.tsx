import { firstName, nameOf, person } from '../../lib/people.ts';
import { Addr, Avatar, Verified, type useAction } from '../../ui.tsx';

export type Action = ReturnType<typeof useAction>;

export const money = (amount: string) =>
  Number(amount).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** How to refer to the account owner in a sentence, whether or not we know their name. */
export function ownerWords(owner: string) {
  const known = !!person(owner);
  const first = firstName(owner, 'The owner');
  return {
    /** Start of a sentence: "Isaac" or "The owner". */
    Owner: first,
    /** Mid-sentence: "Isaac" or "the owner". */
    owner: known ? first : 'the owner',
    /** Possessive, mid-sentence and at the start: "Isaac's" or "the owner's". */
    theirs: known ? `${first}'s` : "the owner's",
    Theirs: known ? `${first}'s` : "The owner's",
  };
}

/** The two people in a plan, side by side. */
export function People({ owner, heir, you }: { owner: string; heir: string; you: boolean }) {
  return (
    <div className="pair">
      <div className="box person" style={{ padding: '14px 16px' }}>
        <Avatar address={owner} owner small />
        <div>
          <div className="label">Account owner</div>
          <div className="name plain">{nameOf(owner)}</div>
          <div className="sub">
            <Addr value={owner} /> <Verified address={owner} />
          </div>
        </div>
      </div>
      <div className="box person" style={{ padding: '14px 16px' }}>
        <Avatar address={heir} small />
        <div>
          <div className="label">Named family{you && ' (you)'}</div>
          <div className="name plain">
            {nameOf(heir)}
            {person(heir)?.relation && ` · ${person(heir)!.relation}`}
          </div>
          <div className="sub">
            <Addr value={heir} /> <Verified address={heir} />
          </div>
        </div>
      </div>
    </div>
  );
}
