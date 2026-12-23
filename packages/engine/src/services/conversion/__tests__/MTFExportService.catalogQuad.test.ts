/**
 * Catalog Quad and QuadVee JSON key leg armor by MTF code (FLL, FRL, RLL,
 * RRL). The exporter must write those lines, since the pinned loader refuses
 * a mek without them (MtfFile.java:474-532), and the import must read the
 * catalog's values back.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { ISerializedUnit } from '@/types/unit/UnitSerialization';

import { MTFExportService } from '../MTFExportService';
import { MTFParserService } from '../MTFParserService';

const CATALOG = join(process.cwd(), 'public/data/units/battlemechs');

it.each([
  ['Quad', '1-age-of-war/standard/Scorpion SCP-1N.json'],
  ['QuadVee', '6-dark-age/experimental/Arion Unknown.json'],
])('round-trips the leg armor of a catalog %s (%s)', (configuration, file) => {
  const unit = JSON.parse(
    readFileSync(join(CATALOG, file), 'utf8'),
  ) as ISerializedUnit;
  const allocation = unit.armor.allocation;
  expect(unit.configuration).toBe(configuration);
  expect(Object.keys(allocation)).toEqual(
    expect.arrayContaining(['FLL', 'FRL', 'RLL', 'RRL']),
  );

  const exported = new MTFExportService().export(unit);
  expect(exported.errors).toEqual([]);
  const lines = exported.content!.split('\n');
  for (const code of ['FLL', 'FRL', 'RLL', 'RRL'])
    expect(lines).toContain(`${code} armor:${allocation[code]}`);

  const parsed = new MTFParserService().parse(exported.content!);
  expect(parsed.errors).toEqual([]);
  expect(parsed.unit?.armor.allocation).toEqual({
    FRONT_LEFT_LEG: allocation.FLL,
    FRONT_RIGHT_LEG: allocation.FRL,
    REAR_LEFT_LEG: allocation.RLL,
    REAR_RIGHT_LEG: allocation.RRL,
    LEFT_TORSO: allocation.LEFT_TORSO,
    RIGHT_TORSO: allocation.RIGHT_TORSO,
    CENTER_TORSO: allocation.CENTER_TORSO,
    HEAD: allocation.HEAD,
  });
});
