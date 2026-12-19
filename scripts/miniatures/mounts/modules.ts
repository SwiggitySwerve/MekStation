/**
 * Render weapon module sheets, registered or draft styles alike.
 *
 *   modules.ts --out <dir> [--name <sheet>] [--tonnage 35] [--seat-scale 1.45]
 *              <style>[=<reference>] …
 *   modules.ts --out <dir> --registered        every registered style, 6 per sheet
 *
 * Writes `<name>.png` and `<name>.json`. The reference defaults to the
 * nearest registered style of the same family.
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

import { referenceStyle, renderModuleSheet } from './moduleSheet';
import { MODULE_STYLES } from './weapons';

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      out: { type: 'string' },
      name: { type: 'string' },
      tonnage: { type: 'string' },
      'seat-scale': { type: 'string' },
      registered: { type: 'boolean', default: false },
    },
  });
  if (!values.out) throw Error('Pass --out <dir>');
  const specs = values.registered ? [...MODULE_STYLES] : positionals;
  if (!specs.length) throw Error('Pass styles, or --registered');
  const rows = specs.map((spec) => {
    const [style, reference] = spec.split('=');
    return { style, reference: reference ?? referenceStyle(style) };
  });
  const out = resolve(values.out);
  mkdirSync(out, { recursive: true });
  const per = values.registered ? 6 : rows.length;
  for (let i = 0; i < rows.length; i += per) {
    const chunk = rows.slice(i, i + per);
    const name =
      (values.name ?? (values.registered ? 'registered' : chunk[0].style)) +
      (rows.length > per ? '-' + (i / per + 1) : '');
    const { png, meta } = await renderModuleSheet(chunk, {
      tonnage: values.tonnage ? Number(values.tonnage) : undefined,
      seatScale: values['seat-scale']
        ? Number(values['seat-scale'])
        : undefined,
    });
    writeFileSync(join(out, name + '.png'), png);
    writeFileSync(
      join(out, name + '.json'),
      JSON.stringify(meta, null, 2) + '\n',
    );
    process.stdout.write('Wrote ' + join(out, name + '.png') + '\n');
  }
}

if (require.main === module)
  main().catch((error) => {
    process.stderr.write(
      String(error instanceof Error ? error.stack : error) + '\n',
    );
    process.exitCode = 1;
  });
