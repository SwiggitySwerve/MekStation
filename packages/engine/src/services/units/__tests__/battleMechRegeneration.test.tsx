import fs from 'node:fs';
import path from 'node:path';

import { catalog, index } from './battleMechRegeneration.test-helpers';

it('ships all 4263 pinned Meks with the 23 LAM subtypes', () => {
  expect(index.totalUnits).toBe(4263);
  const lams = index.units
    .map((row) => {
      const unit = JSON.parse(
        fs.readFileSync(path.join(catalog, row.path), 'utf8'),
      ) as {
        id: string;
        configuration: string;
        model: string;
        lamType?: string;
      };
      expect(unit.id).toBe(row.id);
      return unit;
    })
    .filter((unit) => unit.configuration === 'LAM');
  expect(lams).toHaveLength(23);
  for (const unit of lams)
    expect(unit.lamType).toBe(
      ['SHD-X1', 'SHD-X2'].includes(unit.model) ? 'Bimodal' : 'Standard',
    );
});
