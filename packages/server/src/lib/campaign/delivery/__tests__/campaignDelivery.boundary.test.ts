/**
 * Import-boundary contract for campaign delivery (task 3.2): a non-empty set
 * of production sources reads neither `Date.now` nor `new Date`.
 */

import * as fs from 'node:fs';
import * as path from 'node:path';

import { runtimeSourceFiles } from '../../__tests__/runtimeSources.test-helpers';

const DELIVERY_DIR = 'packages/server/src/lib/campaign/delivery';

describe('campaign delivery import boundary', () => {
  it('scans a non-empty runtime surface', () => {
    expect(runtimeSourceFiles(DELIVERY_DIR).length).toBeGreaterThanOrEqual(3);
  });

  it('contains no Date.now or new Date in production delivery sources', () => {
    const offenders: string[] = [];
    const tokens: readonly RegExp[] = [/Date\.now/, /new Date\(/];
    for (const file of runtimeSourceFiles(DELIVERY_DIR)) {
      const text = fs.readFileSync(file, 'utf8');
      for (const token of tokens) {
        if (token.test(text)) {
          offenders.push(`${path.basename(file)}: ${token}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });
});
