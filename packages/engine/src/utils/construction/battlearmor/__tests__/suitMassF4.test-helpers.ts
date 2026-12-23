/**
 * Catalog fixture shared by the engine and store cases of the Battle Armor suit
 * mass tests.
 */

import fs from 'fs';

import { UnitContract } from '@/types/contracts';

export function readCanonicalBA(filename: string) {
  return UnitContract.parse(
    JSON.parse(
      fs.readFileSync(`public/data/units/battlearmor/${filename}`, 'utf8'),
    ),
  );
}
