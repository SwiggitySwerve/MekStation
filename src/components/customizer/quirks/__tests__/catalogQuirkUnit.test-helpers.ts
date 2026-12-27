import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { Era } from '@/types/temporal/Era';

export const catalogFile = (path: string): Record<string, unknown> =>
  JSON.parse(
    readFileSync(
      join(process.cwd(), 'public/data/units', `${path}.json`),
      'utf8',
    ),
  );

export const identity = {
  id: 'custom-quirks',
  chassis: 'Quirk',
  variant: 'Bearer',
  era: Era.STAR_LEAGUE,
};
