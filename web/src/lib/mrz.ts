// The machine-readable zone (MRZ) printed on passports and ID cards (ICAO 9303).
// Only the document number and date of birth are read, each with its check digit.

const value = (c: string) => (c === '<' ? 0 : c >= '0' && c <= '9' ? Number(c) : c.charCodeAt(0) - 55);
export const checkDigit = (s: string) =>
  String([...s].reduce((sum, c, i) => sum + value(c) * [7, 3, 1][i % 3], 0) % 10);

export interface MrzData {
  number: string;
  /** YYYY-MM-DD */
  dob: string;
}

/** Letters that OCR commonly returns where a digit was printed. */
const AS_DIGIT: Record<string, string> = { O: '0', Q: '0', D: '0', I: '1', L: '1', Z: '2', S: '5', B: '8', G: '6' };
const digits = (s: string) => [...s].map((c) => AS_DIGIT[c] ?? c).join('');

/** Two-digit years: a date in the future must belong to the last century. */
function fullDate(yymmdd: string, now: Date): string | null {
  if (!/^\d{6}$/.test(yymmdd)) return null;
  const [yy, mm, dd] = [yymmdd.slice(0, 2), yymmdd.slice(2, 4), yymmdd.slice(4, 6)];
  const recent = `20${yy}-${mm}-${dd}`;
  const date = Date.parse(`${recent}T00:00:00Z`) > now.getTime() ? `19${yy}-${mm}-${dd}` : recent;
  // Date.parse turns 31 February into 2 March, so check the date survives a round trip.
  const parsed = new Date(`${date}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date ? date : null;
}

function fields(number: string, numberCheck: string, dob: string, dobCheck: string, now: Date): MrzData | null {
  dob = digits(dob);
  if (checkDigit(number) !== digits(numberCheck) || checkDigit(dob) !== digits(dobCheck)) return null;
  const date = fullDate(dob, now);
  return date ? { number: number.replace(/<+$/, ''), dob: date } : null;
}

/**
 * Every reading of an MRZ found in OCR output whose check digits agree, so a
 * misread does not pass silently.
 */
export function readMrzAll(text: string, now = new Date()): MrzData[] {
  const lines = text
    .toUpperCase()
    .split('\n')
    .map((l) => l.replace(/[^A-Z0-9<]/g, ''))
    .filter((l) => l.length >= 28);
  const found: MrzData[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    // Passports (44 characters) and two-line cards (36): everything is on the second line.
    if (line.length >= 34 && /^[A-Z<]{3}$/.test(line.slice(10, 13))) {
      const passport = fields(line.slice(0, 9), line[9], line.slice(13, 19), line[19], now);
      if (passport) found.push(passport);
    }
    // Three-line cards (30): number on the first line, date of birth on the second.
    const next = lines[i + 1];
    // OCR sometimes adds or drops a character near the start of a line, so the
    // neighbouring positions are tried too, the standard one first.
    if (next && line.length <= 33 && /^[A-Z]/.test(line)) {
      for (const shift of [0, 1, -1, 2]) {
        const card = fields(line.slice(5 + shift, 14 + shift), line[14 + shift] ?? '', next.slice(0, 6), next[6], now);
        if (card) found.push(card);
      }
    }
  }
  return found;
}

export const readMrz = (text: string, now = new Date()): MrzData | null => readMrzAll(text, now)[0] ?? null;

/** The three MRZ lines of an ID card (format TD1). */
export function cardMrz(c: { number: string; dob: string; expiry: string; surname: string; given: string }): string[] {
  const pad = (s: string, n: number) => s.toUpperCase().replace(/[^A-Z0-9]/g, '<').padEnd(n, '<').slice(0, n);
  const date = (iso: string) => iso.slice(2).replaceAll('-', '');
  const number = pad(c.number, 9);
  const one = `I<UTO${number}${checkDigit(number)}`.padEnd(30, '<');
  const dob = date(c.dob);
  const expiry = date(c.expiry);
  const two = `${dob}${checkDigit(dob)}X${expiry}${checkDigit(expiry)}UTO`.padEnd(29, '<');
  const composite = checkDigit(one.slice(5) + two.slice(0, 7) + two.slice(8, 15) + two.slice(18, 29));
  return [one, two + composite, pad(`${c.surname}<<${c.given}`, 30)];
}
