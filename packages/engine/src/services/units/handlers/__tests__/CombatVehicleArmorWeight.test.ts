import type { IBlkDocument } from '@/types/formats/BlkFormat';

import { UnitType } from '@/types/unit/BattleMechInterfaces';

import { VehicleUnitHandler } from '../VehicleUnitHandler';
import { VTOLUnitHandler } from '../VTOLUnitHandler';

// 20 t tracked tank, cruise 4: fusion 80 (4 t), structure (2 t) and controls
// (1 t) make 7 t before armor. Armor is Front, Right, Left, Rear, Turret.
const tankDoc = (
  armorType: number,
  armor: number[],
  rawTags: Record<string, string> = {},
): IBlkDocument => ({
  blockVersion: 1,
  version: 'MAM0',
  unitType: 'Tank',
  mappedUnitType: UnitType.VEHICLE,
  name: 'Armor weight',
  model: '',
  year: 3150,
  type: 'IS Level 2',
  tonnage: 20,
  cruiseMP: 4,
  motionType: 'Tracked',
  armorType,
  armor,
  equipmentByLocation: {},
  rawTags,
});

const patchworkTags = (codes: number[]): Record<string, string> =>
  Object.fromEntries(
    ['Front', 'Right', 'Left', 'Rear', 'Turret'].map((location, index) => [
      `${location}_armor_type`,
      String(codes[index]),
    ]),
  );

function parseTank(document: IBlkDocument) {
  const handler = new VehicleUnitHandler();
  const parsed = handler.parse(document);
  if (!parsed.success) throw new Error(JSON.stringify(parsed.error));
  return { handler, unit: parsed.data.unit };
}

describe('combat vehicle armor weight', () => {
  it('weighs anti-penetrative ablation armor at 12 points per ton', () => {
    // ArmorType.java:1105-1134 pptMultiplier 0.75; Entity.java:13145-13164:
    // 50 / (16 * 0.75) = 4.17 t, rounded up to the half ton = 4.5 t.
    const { handler, unit } = parseTank(tankDoc(23, [10, 10, 10, 10, 10]));

    expect(handler.calculateWeight(unit)).toBe(11.5);
    expect(unit.totalWeight).toBe(11.5);
  });

  it('sums patchwork locations unrounded and rounds the total once', () => {
    // TestEntity.java:588-594,600-616: each location is points / multiplier / 16
    // and only the sum is rounded. APA 24 / 12 = 2; standard 10, 10 and 6 / 16 =
    // 1.625; ferro-fibrous 8 / 17.92 = 0.446. 4.07 t rounds up to 4.5 t.
    const { handler, unit } = parseTank(
      tankDoc(7, [24, 10, 10, 6, 8], patchworkTags([23, 0, 0, 0, 1])),
    );

    expect(handler.calculateWeight(unit)).toBe(11.5);
    expect(unit.totalWeight).toBe(11.5);
  });

  it.each([
    [14, 'Industrial'],
    [17, 'Primitive'],
    [24, 'Heat-Dissipating'],
    [25, 'Impact-Resistant'],
  ])('refuses armor code %i (%s) instead of weighing it', (code, name) => {
    // TestTank.java:106-122 offers only F_TANK_EQUIPMENT armor; these four are
    // F_MEK_EQUIPMENT only (ArmorType.java:695-721,744-764,1048-1103).
    const { handler, unit } = parseTank(tankDoc(code, [10, 10, 10, 10, 10]));
    const refusal = `MegaMek does not allow ${name} armor on a combat vehicle`;

    expect(() => handler.calculateWeight(unit)).toThrow(refusal);
    expect(handler.validate(unit).errors.join('\n')).toContain(refusal);
  });

  it('refuses a patchwork location with armor made for Meks only', () => {
    const { handler, unit } = parseTank(
      tankDoc(7, [10, 10, 10, 10, 10], patchworkTags([0, 0, 0, 25, 0])),
    );
    const refusal =
      'MegaMek does not allow Impact-Resistant armor on a combat vehicle (Rear)';

    expect(() => handler.calculateWeight(unit)).toThrow(refusal);
    expect(handler.validate(unit).errors.join('\n')).toContain(refusal);
  });

  it('gives VTOLs the same refusal', () => {
    const handler = new VTOLUnitHandler();
    const parsed = handler.parse({
      ...tankDoc(17, [2, 2, 2, 2, 2]),
      unitType: 'VTOL',
      mappedUnitType: UnitType.VTOL,
      motionType: 'VTOL',
    });
    if (!parsed.success) throw new Error(JSON.stringify(parsed.error));

    expect(() => handler.calculateWeight(parsed.data.unit)).toThrow(
      'MegaMek does not allow Primitive armor on a combat vehicle',
    );
  });
});
