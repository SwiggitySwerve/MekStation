import type { Unit } from '../catalog';
import type { JsonValue } from '../json';

import { aerospace } from '../families/aerospace';
import { writeJson } from '../json';
import { blkFile } from './helpers';

export function convert(
  body: string,
  warn: (message: string) => void = () => {},
): Unit {
  const unit = aerospace.convert(blkFile(body), warn);
  if (!unit) throw new Error('The converter gave no unit');
  return unit;
}

/** A value as a reader of the written file sees it. */
export function written(value: JsonValue): ReturnType<typeof JSON.parse> {
  return JSON.parse(writeJson(value));
}

/** BLK text of the given blocks, in order. */
export function blocks(values: Readonly<Record<string, string>>): string {
  return Object.entries(values)
    .map(([name, value]) => `<${name}>\n${value}\n</${name}>\n`)
    .join('');
}

/** An aircraft with the blocks every loader takes; `changes` replace them, `undefined` drops one. */
export function aircraft(
  UnitType: string,
  changes: Readonly<Record<string, string | undefined>> = {},
): string {
  const all: Record<string, string | undefined> = {
    UnitType,
    Name: 'Test Aircraft',
    Model: 'MK-1',
    year: '3065',
    type: 'IS Level 2',
    tonnage: '50',
    SafeThrust: '4',
    fuel: '160',
    heatsinks: '0',
    sink_type: '0',
    armor: '20\n15\n15\n10',
    ...changes,
  };
  return blocks(
    Object.fromEntries(
      Object.entries(all).flatMap(([name, value]) =>
        value === undefined ? [] : [[name, value]],
      ),
    ),
  );
}
