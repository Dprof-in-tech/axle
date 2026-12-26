// Names for addresses. They live only in this browser and in the private link
// the owner shares: nothing on Stellar records who anybody is.
const STORE = 'axle.people';

export interface Person {
  name: string;
  relation?: string;
}

type Book = Record<string, Person>;
const read = (): Book => JSON.parse(localStorage.getItem(STORE) ?? '{}');
const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim().slice(0, 60);

export const person = (address: string): Person | undefined => read()[address];

export function remember(address: string, name: string | null | undefined, relation?: string | null) {
  const tidy = clean(name);
  if (!tidy) return;
  localStorage.setItem(STORE, JSON.stringify({ ...read(), [address]: { name: tidy, relation: clean(relation) || undefined } }));
}

export const short = (address: string) => `${address.slice(0, 4)}…${address.slice(-4)}`;
/** The person's name, or a shortened address when no name is known. */
export const nameOf = (address: string) => person(address)?.name ?? short(address);
export const firstName = (address: string, fallback: string) => person(address)?.name.split(' ')[0] ?? fallback;
export function initials(address: string) {
  const name = person(address)?.name;
  if (!name) return address.slice(1, 3);
  const parts = name.split(' ');
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

/** The link an owner sends to their named family member. */
export function familyLink(owner: string, heir: string) {
  const params = new URLSearchParams({ owner });
  const from = person(owner);
  const to = person(heir);
  if (from) params.set('from', from.name);
  if (to) params.set('to', to.name);
  if (to?.relation) params.set('rel', to.relation);
  return `${location.origin}${location.pathname}#/kin?${params}`;
}
