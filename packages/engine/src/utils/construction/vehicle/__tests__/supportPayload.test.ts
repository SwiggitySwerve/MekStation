import { BlkParserService } from '@/services/conversion/BlkParserService';
import { SupportVehicleUnitHandler } from '@/services/units/handlers/SupportVehicleUnitHandler';

import { computeSupportPayloadWeights } from '../supportPayload';
import { computeSupportVehicleWeight } from '../supportWeight';
import sources from './supportPayload.pinned.json';

// Construction excerpts: mm-data 50f7efef, CC BY-NC-SA 4.0.
// Oracle terms: MegaMek 48fcb2f6, UL-16 construction.weightMethods.
it.each(sources)('$path matches the represented payload terms', (row) => {
  const document = new BlkParserService().parse(row.content);
  if (!document.success) throw new Error('source parse');
  const result = new SupportVehicleUnitHandler().parse(document.data.document);
  if (!result.success) throw new Error('handler parse');
  expect(computeSupportVehicleWeight(result.data.unit).unresolved).toEqual([]);
  expect(computeSupportVehicleWeight(result.data.unit)).toMatchObject(
    row.expected,
  );
});

// MegaMek 48fcb2f64, TestEntity.java:631-668,716-725,753-770,
// MiscType.java:714-724,4871-4886, ISAPDS.java:73-74.
it('prices weapon, ammo and excluded miscellaneous mounts by native class', () => {
  const parsed = new BlkParserService().parse(sources[0].content);
  if (!parsed.success) throw new Error('source parse');
  const result = new SupportVehicleUnitHandler().parse(parsed.data.document);
  if (!result.success) throw new Error('handler parse');
  const equipment = [
    'ISBPod',
    'ISMPod',
    'ISAPDS',
    'Anti-Personnel Pods (A-Pods)',
    'Coolant Pod',
    '1 Compact Heat Sink',
    'IS Heat Sink',
    'clan-double-heat-sink',
  ].map((name) => ({
    name,
    equipmentId: name,
    location: 'Front',
    isSponsonMounted: false,
  }));
  expect(
    computeSupportPayloadWeights(
      { ...result.data.unit, tonnage: 50, equipment },
      10,
    ),
  ).toMatchObject({
    unresolved: [],
    weapons: 5,
    ammo: 1,
    miscEquipment: 0.5,
  });
});

it.each([
  [0.2, 0.03],
  [0.201, 0.031],
])(
  'charges the small support turret once for 0.1 + %s t of equipment',
  (second, expected) => {
    const parsed = new BlkParserService().parse(sources[0].content);
    if (!parsed.success) throw new Error('source parse');
    const result = new SupportVehicleUnitHandler().parse(parsed.data.document);
    if (!result.success) throw new Error('handler parse');
    const payload = computeSupportPayloadWeights(
      {
        ...result.data.unit,
        tonnage: 4.999,
        equipment: ['one', 'two'].map((name) => ({
          name,
          equipmentId: 'beagle-active-probe',
          location: 'Turret',
          isSponsonMounted: false,
        })),
      },
      0.2,
      (_, name) => (name === 'one' ? 0.1 : second),
    );
    expect(payload.unresolved).toEqual([]);
    expect(payload.miscEquipment).toBe(0.1 + second);
    expect(payload.misc).toBe(expected);
  },
);
