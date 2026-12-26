// Checks the document logic that needs no browser.
import { assess, decodeQr, encodeQr } from '../src/lib/document.ts';
import { issue, issueWith } from '../src/lib/identity.ts';
import { Signer } from '../src/lib/eddsa.ts';
import { cardMrz, readMrz } from '../src/lib/mrz.ts';

function check(label: string, pass: boolean, detail = '') {
  console.log(pass ? 'ok  ' : 'FAIL', label, detail);
  if (!pass) process.exit(1);
}
const now = new Date('2026-12-26T00:00:00Z');

// Specimens from the ICAO 9303 standard.
const passport = 'P<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<\nL898902C36UTO7408122F1204159ZE184226B<<<<<10';
const card = 'I<UTOD231458907<<<<<<<<<<<<<<<\n7408122F1204159UTO<<<<<<<<<<<6\nERIKSSON<<ANNA<MARIA<<<<<<<<<<';
check('reads the ICAO specimen passport', JSON.stringify(readMrz(passport, now)) === '{"number":"L898902C3","dob":"1974-08-12"}');
check('reads the ICAO specimen ID card', JSON.stringify(readMrz(card, now)) === '{"number":"D23145890","dob":"1974-08-12"}');
check('survives OCR noise around the lines', readMrz(`REPUBLIC OF\n  ${card.replace('7408122', '74O8I22')} \n junk`, now)?.dob === '1974-08-12');
check('rejects a misread birth date', readMrz(card.replace('7408122', '7408132'), now) === null);
check('rejects a misread document number', readMrz(card.replace('D231458907', 'D231458807'), now) === null);
check('finds nothing in ordinary text', readMrz('Hello, this is not a document at all, just words.', now) === null);

const printed = { number: 'S12345678', dob: '1990-05-17' };
const lines = cardMrz({ ...printed, expiry: '2031-01-01', surname: 'Specimen', given: 'Ada' });
check('our own card lines are 3 x 30', lines.length === 3 && lines.every((l) => l.length === 30), lines[1]);
check('and read back', JSON.stringify(readMrz(lines.join('\n'), now)) === JSON.stringify(printed));
check('a 2015 birth is not mistaken for 1915', readMrz(cardMrz({ ...printed, dob: '2015-03-01', expiry: '2031-01-01', surname: 'A', given: 'B' }).join('\n'), now)?.dob === '2015-03-01');

const signed = issue('signed', printed.dob, printed.number);
const round = decodeQr(encodeQr(signed));
check('QR payload round-trips', JSON.stringify(round, (_, v) => (typeof v === 'bigint' ? v.toString() : v)) === JSON.stringify(signed, (_, v) => (typeof v === 'bigint' ? v.toString() : v)));
check('other QR codes are ignored', decodeQr('https://example.com') === null);
check('a QR code with a broken date is ignored, not a crash', decodeQr(encodeQr(signed).replace(printed.dob, 'not-a-date')) === null);
check('a tampered signed code is refused, not a crash', assess(printed, { ...signed, dob: '9999-01-01' }).level === null);
check('rejects a date that does not exist (31 February)', readMrz(cardMrz({ ...printed, dob: '1990-02-31', expiry: '2031-01-01', surname: 'A', given: 'B' }).join('\n'), now) === null);

check('signed and matching: signed level', assess(printed, signed).level === 'signed');
check('printed lines only: read level', assess(printed, null).level === 'read');
check('nothing readable: refused', assess(null, null).credential === null);
check('printed date differs from signed date: refused', assess({ ...printed, dob: '1980-01-01' }, signed).credential === null);
check('QR date edited: refused', assess(printed, { ...signed, dob: '1980-01-01' }).credential === null);
check('signed code but unreadable print: refused', assess(null, signed).credential === null);
check('QR signed by a stranger: refused', assess(printed, issueWith(new Signer('stranger'), printed.dob, printed.number)).credential === null);
console.log('\nAll checks passed.');
