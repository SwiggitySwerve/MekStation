/**
 * STUB, for proving the hosted gun point run only. It obeys the finder's
 * command line and writes files of the agreed shape, and finds nothing.
 * A print id that holds "fail" fails on purpose. Never merge this file.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

const { values, positionals } = parseArgs({
  options: {
    out: { type: 'string' },
    seconds: { type: 'string' },
    list: { type: 'boolean' },
  },
  allowPositionals: true,
});
const missing = JSON.parse(
  readFileSync(join(__dirname, 'mounts/missingStockGuns.json'), 'utf8'),
) as Record<string, Record<string, string[]>>;

// A one pixel picture.
const PICTURE =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGD4DwABBAEAX+XDSwAAAABJRU5ErkJggg==';

function write(out: string, print: string): void {
  const variants = missing[print] ?? {};
  const entries = Object.values(variants).reduce((n, e) => n + e.length, 0);
  const report = {
    print,
    tonnage: 50,
    entriesBefore: entries,
    entriesAfter: entries,
    solved: [],
    unsolved: [],
    seconds: 0,
  };
  writeFileSync(join(out, `${print}.report.json`), JSON.stringify(report));
  writeFileSync(join(out, `${print}.png`), Buffer.from(PICTURE, 'base64'));
  if (entries > 0)
    writeFileSync(
      join(out, `${print}.points.json`),
      JSON.stringify({ body: print, surfaceHash: {}, seats: [] }),
    );
}

if (values.list) {
  process.stdout.write(Object.keys(missing).join('\n') + '\n');
} else if (!values.out || positionals.length === 0) {
  process.stderr.write('stub: need --out <dir> and print ids\n');
  process.exitCode = 2;
} else {
  mkdirSync(values.out, { recursive: true });
  for (const print of positionals) {
    if (print.includes('fail')) {
      process.stderr.write(`stub: ${print} fails on purpose\n`);
      process.exitCode = 1;
    } else write(values.out, print);
  }
}
