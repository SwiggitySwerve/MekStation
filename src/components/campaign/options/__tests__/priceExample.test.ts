/** The designs and parts the group price table quotes. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { unitPriceTech } from '@/lib/finances/equipmentPrice';
import { catalogPrice } from '@/lib/unit-cost/catalogPrice';
import { calculateUnitCost } from '@/lib/unit-cost/unitCost';
import { createDefaultCampaignOptions } from '@/types/campaign/createDefaultCampaignOptions';
import {
  priceCellId,
  unitPriceGroup,
} from '@/types/campaign/options/priceGroups';

import { partExamples, priceExample, UNIT_EXAMPLES } from '../priceExample';

const options = createDefaultCampaignOptions();

it.each(UNIT_EXAMPLES.map((one) => [one.name, one] as const))(
  '%s is in its group and costs what it says',
  (_name, example) => {
    const design = JSON.parse(
      readFileSync(join('public/data/units', example.file), 'utf8'),
    );
    expect(unitPriceGroup(design)).toBe(example.group);
    expect(unitPriceTech(design)).toBe(example.tech);
    // To the C-bill, as scripts/unit-cost/compare.ts counts.
    expect(calculateUnitCost(design, catalogPrice)).toEqual({
      total: expect.closeTo(example.price, 0),
      unpriced: [],
    });
  },
);

it('prices every listed part', () => {
  expect(partExamples()).toHaveLength(23);
});

it('says what a multiplier does to a real price', () => {
  const dearer = { ...options, innerSpherePartPriceMultiplier: 1.5 };
  expect(priceExample(dearer, 'equipment')).toBe(
    'Medium Laser: 40,000 C-bills becomes 60,000 C-bills',
  );
  expect(priceExample(options, 'equipment')).toBe(
    'Medium Laser: 40,000 C-bills, unchanged',
  );
});

it('takes the row and technology asked about', () => {
  expect(priceExample(options, 'mech/assault')).toContain('Atlas AS7-D');
  expect(priceExample(options, 'units', 'clan')).toContain('Mad Cat Prime');
  // No mixed technology platoon is listed, so the example says what it is.
  expect(priceExample(options, 'infantry', 'shared')).toContain(
    'Foot Platoon (Rifle) (Inner Sphere)',
  );
  expect(priceExample(options, 'gyro')).toBeUndefined();
});

it('passes over an example whose own group has another number', () => {
  const lightDearer = {
    ...options,
    priceGroups: {
      [priceCellId('mech/light', 'innerSphere')]: { multiplier: 2 },
    },
  };
  expect(priceExample(lightDearer, 'mech', 'innerSphere')).toContain(
    'Flea FLE-14',
  );
  expect(priceExample(lightDearer, 'mech/light', 'innerSphere')).toBe(
    'Locust LCT-1V: 1,512,400 C-bills becomes 3,024,800 C-bills',
  );
});
