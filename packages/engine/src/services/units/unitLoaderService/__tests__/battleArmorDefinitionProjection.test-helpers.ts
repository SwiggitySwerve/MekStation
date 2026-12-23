import fs from 'node:fs';

import { UnitContract } from '@/types/contracts';

export function harjel(squadSize = 4) {
  return UnitContract.parse(
    JSON.parse(
      fs.readFileSync(
        `public/data/units/battlearmor/Gray Death Strike Suit (HarJel)(Sqd${squadSize}).json`,
        'utf8',
      ),
    ),
  );
}
