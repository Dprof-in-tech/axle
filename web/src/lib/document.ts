// Reads an ID document from a photo, entirely in the browser.
//
// Two things are looked for:
// - the machine-readable lines, read with OCR, for the date of birth;
// - a QR code carrying the issuer's signature over that date of birth.
// The image is never uploaded. The OCR engine and its language data are served
// from this site (see scripts/copy-ocr.mjs), not from a third party.
import jsQR from 'jsqr';
import QRCode from 'qrcode';
import { createWorker, type Worker } from 'tesseract.js';
import { ISSUERS, issue, levelOf, signatureHolds, type Credential, type Level } from './identity.ts';
import { cardMrz, readMrzAll, type MrzData } from './mrz.ts';

const hex = (n: bigint) => n.toString(16);
const QR_PREFIX = 'NOK1:';

export const encodeQr = (c: Credential) =>
  QR_PREFIX +
  [c.number, c.dob, ...[...c.issuer, ...c.signature.R8, c.signature.S].map(hex)].join('|');

export function decodeQr(text: string): Credential | null {
  if (!text.startsWith(QR_PREFIX)) return null;
  const [number, dob, ...rest] = text.slice(QR_PREFIX.length).split('|');
  if (rest.length !== 5 || !rest.every((p) => /^[0-9a-f]+$/.test(p))) return null;
  if (!number || !/^\d{4}-\d{2}-\d{2}$/.test(dob ?? '') || Number.isNaN(Date.parse(`${dob}T00:00:00Z`))) return null;
  const [ax, ay, rx, ry, s] = rest.map((p) => BigInt(`0x${p}`));
  return { dob, number, issuer: [ax, ay], signature: { R8: [rx, ry], S: s } };
}

export interface Reading {
  /** From the printed machine-readable lines. */
  printed: MrzData | null;
  /** From the QR code, if the document has one of ours. */
  signed: Credential | null;
  /** What can be proved from this document, or why nothing can. */
  credential: Credential | null;
  level: Level | null;
  problem?: string;
}

/** Decides what a document is good for. Pure, so it can be tested without a browser. */
export function assess(printed: MrzData | null, signed: Credential | null): Reading {
  const fail = (problem: string): Reading => ({ printed, signed, credential: null, level: null, problem });
  if (signed) {
    if (!signatureHolds(signed)) return fail('The signature in the QR code is not valid. The document may have been altered.');
    if (levelOf(signed) !== 'signed') return fail('The QR code was not signed by an issuer we recognise.');
    if (!printed) return fail('The printed lines at the bottom could not be read, so they cannot be matched to the signed code.');
    if (printed.dob !== signed.dob || printed.number !== signed.number) {
      return fail('The printed details do not match the signed code. The document may have been altered.');
    }
    return { printed, signed, credential: signed, level: 'signed' };
  }
  if (!printed) return fail('The document could not be read. Use a sharp, straight-on photo showing the lines at the bottom.');
  // Nobody vouches for this date of birth: it is only what the photo says.
  return { printed, signed, credential: issue('read', printed.dob, printed.number), level: 'read' };
}

let ocr: Promise<Worker> | undefined;
function worker(): Promise<Worker> {
  const base = `${location.origin}${import.meta.env.BASE_URL.replace(/^\.\//, '/')}ocr/`;
  ocr ??= createWorker('eng', 1, {
    workerPath: `${base}worker.min.js`,
    corePath: `${base}core`,
    langPath: `${base}lang`,
  }).then(async (w) => {
    await w.setParameters({ tessedit_char_whitelist: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789<' });
    return w;
  });
  return ocr;
}

function draw(source: CanvasImageSource, sx: number, sy: number, sw: number, sh: number, scale: number) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(sw * scale);
  canvas.height = Math.round(sh * scale);
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(source, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
  return { canvas, ctx };
}

export async function readDocument(file: File): Promise<Reading> {
  if (!file.type.startsWith('image/')) throw new Error('Choose a photo of your ID');
  const image = await createImageBitmap(file);
  const scale = Math.min(1, 1800 / Math.max(image.width, image.height));
  const full = draw(image, 0, 0, image.width, image.height, scale);

  const pixels = full.ctx.getImageData(0, 0, full.canvas.width, full.canvas.height);
  const code = jsQR(pixels.data, pixels.width, pixels.height);
  const signed = code ? decodeQr(code.data) : null;

  // The machine-readable lines sit at the bottom, so try there first, then
  // look harder. A reading only counts if its check digits agree.
  const engine = await worker();
  const bottom = (from: number, zoom: number) =>
    draw(image, 0, image.height * from, image.width, image.height * (1 - from), scale * zoom).canvas;
  const attempts = [() => bottom(0.55, 1), () => full.canvas, () => bottom(0.6, 1.6), () => bottom(0.4, 0.7)];
  let printed: MrzData | null = null;
  for (const attempt of attempts) {
    const readings = readMrzAll((await engine.recognize(attempt())).data.text);
    // When there is a signed code, the print has to say the same thing.
    const match = signed && readings.find((r) => r.dob === signed.dob && r.number === signed.number);
    printed = match || printed || readings[0] || null;
    if (match || (printed && !signed)) break;
  }
  return assess(printed, signed);
}

// Spaced out a little: tightly set characters were misread about one time in eight.
const MRZ_FONT = 'bold 36px "Courier New", Courier, monospace';
const MRZ_SPACING = '4px';
const iso = (d: Date) => d.toISOString().slice(0, 10);

/**
 * Draws a specimen ID card for the demo, signed by the demo government key.
 * `age` is in years.
 */
export async function specimenId(age: number, mrzFont = MRZ_FONT, spacing = MRZ_SPACING): Promise<File> {
  const now = Date.now();
  const dob = iso(new Date(now - (age * 365.25 + 40) * 86_400_000));
  const number = `S${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;
  const lines = cardMrz({ number, dob, expiry: iso(new Date(now + 5 * 365 * 86_400_000)), surname: 'SPECIMEN', given: 'ADA' });

  const canvas = document.createElement('canvas');
  canvas.width = 1000;
  canvas.height = 630;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#f3efe4';
  ctx.fillRect(0, 0, 1000, 630);
  ctx.fillStyle = '#1f4d3f';
  ctx.fillRect(0, 0, 1000, 86);
  ctx.fillStyle = '#f3efe4';
  ctx.font = '600 30px system-ui, sans-serif';
  ctx.fillText('REPUBLIC OF TESTNET', 36, 54);
  ctx.font = '500 20px system-ui, sans-serif';
  ctx.fillText('IDENTITY CARD · SPECIMEN', 700, 52);

  ctx.fillStyle = '#c9c2ae';
  ctx.fillRect(36, 120, 200, 250);
  ctx.fillStyle = '#5b6b64';
  ctx.font = '500 16px system-ui, sans-serif';
  const rows: [string, string][] = [
    ['Surname', 'SPECIMEN'],
    ['Given names', 'ADA'],
    ['Date of birth', new Date(`${dob}T00:00:00Z`).toLocaleDateString('en-GB', { dateStyle: 'long', timeZone: 'UTC' })],
    ['Document no.', number],
  ];
  rows.forEach(([label, text], i) => {
    ctx.fillStyle = '#5b6b64';
    ctx.font = '500 16px system-ui, sans-serif';
    ctx.fillText(label, 270, 142 + i * 64);
    ctx.fillStyle = '#14231d';
    ctx.font = '600 28px system-ui, sans-serif';
    ctx.fillText(text, 270, 174 + i * 64);
  });

  const qr = document.createElement('canvas');
  await QRCode.toCanvas(qr, encodeQr(issue('signed', dob, number)), { width: 280, margin: 2, errorCorrectionLevel: 'M' });
  ctx.drawImage(qr, 690, 106);
  ctx.fillStyle = '#5b6b64';
  ctx.font = '500 14px system-ui, sans-serif';
  ctx.fillText('Signed by the issuer', 760, 404);

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 440, 1000, 190);
  ctx.fillStyle = '#000000';
  ctx.font = mrzFont;
  ctx.letterSpacing = spacing;
  lines.forEach((line, i) => ctx.fillText(line, 60, 496 + i * 52));
  ctx.letterSpacing = '0px';

  const blob = await new Promise<Blob>((resolve) => canvas.toBlob((b) => resolve(b!), 'image/png'));
  return new File([blob], `specimen-id-${number}.png`, { type: 'image/png' });
}

export { ISSUERS };
