// Copies the OCR engine and its language data out of node_modules so the site
// serves them itself and no document-related request goes to a third party.
import { cp, mkdir, readdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
const out = new URL('../public/ocr/', import.meta.url).pathname;
const tesseract = dirname(require.resolve('tesseract.js/package.json'));
const core = dirname(require.resolve('tesseract.js-core/package.json', { paths: [tesseract] }));
const lang = dirname(require.resolve('@tesseract.js-data/eng/package.json'));

await mkdir(join(out, 'core'), { recursive: true });
await mkdir(join(out, 'lang'), { recursive: true });
await cp(join(tesseract, 'dist/worker.min.js'), join(out, 'worker.min.js'));
for (const name of await readdir(core)) {
  if (name.startsWith('tesseract-core') && name.includes('lstm')) await cp(join(core, name), join(out, 'core', name));
}
await cp(join(lang, '4.0.0/eng.traineddata.gz'), join(out, 'lang/eng.traineddata.gz'));
