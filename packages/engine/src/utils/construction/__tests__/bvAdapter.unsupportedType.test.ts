import { readFileSync } from 'fs';
import { join } from 'path';

import { calculateUnitBV } from '../bvAdapter';

describe('unsupported runtime BV types', () => {
  // MegaMek 48fcb2f64 BVCalculator.java:103-139 requires a recognized entity family.
  it('rejects the unindexed flat legacy BA shape instead of returning zero', () => {
    const legacy: unknown = JSON.parse(
      readFileSync(
        join(
          process.cwd(),
          'public/data/units/battlearmor/clan-sylph-sqd5.json',
        ),
        'utf8',
      ),
    );
    expect(() => calculateUnitBV(legacy)).toThrow(
      /Unsupported BV unitType.*BATTLEARMOR/,
    );
  });
});
