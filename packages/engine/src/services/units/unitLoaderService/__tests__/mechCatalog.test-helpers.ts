import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { IRawSerializedUnit } from '../types';

import { parseUnit } from '../unitContractAdapter';
import { type UnitLoaderService } from '../unitLoader';

/** A committed BattleMech file as stored, without contract validation. */
export const mechJson = (file: string): IRawSerializedUnit =>
  JSON.parse(
    readFileSync(
      join(process.cwd(), 'public/data/units/battlemechs', `${file}.json`),
      'utf8',
    ),
  );

/** The same file after contract validation. */
export const readMech = (file: string) => parseUnit(mechJson(file));

/** A committed BattleMech, named with its .json suffix, opened as canonical. */
export const loadMechFile = (loader: UnitLoaderService, file: string) =>
  loader.mapToUnitState(readMech(file.replace(/\.json$/, '')), true);
