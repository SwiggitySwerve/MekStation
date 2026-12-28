/**
 * The catalog ranges of artillery count map sheets, as MegaMek's do
 * (ISArrowIV.java:56-59, CLArrowIV.java:60-63). The Arrow IV runs from the
 * shipped record to the record sheet and the battle's range preview.
 *
 * @jest-environment node
 */
import type { IWeaponStatus } from '@/types/gameplay';

import { getWeaponData } from '@/engine/adapters/CompendiumAdapter.weaponData';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { extractEquipment } from '@/services/printing/recordsheet/dataExtractors.equipment';
import { extractInfantryData } from '@/services/printing/recordsheet/dataExtractors.infantry';
import { Facing, GameSide, MovementType } from '@/types/gameplay';

import {
  allHexes,
  makeCombatState,
  tokensFor,
  WEAPON_TEMPLATES,
} from '../../__tests__/combatProjectionShared/fixtures';
import { deriveCombatRangeHexes } from '../../combatProjection.rangeHex';
import { createHexGrid } from '../../hexGrid';

beforeAll(async () => {
  await getEquipmentLookupService().initialize();
});

const ARROW_IV = [
  ['arrow-iv-launcher', 'Arrow IV Launcher', 8],
  ['clan-arrow-iv-launcher', 'Arrow IV Launcher (Clan)', 9],
] as const;

describe.each(ARROW_IV)('%s', (id, name, mapSheets) => {
  it("has MegaMek's ranges in map sheets", () => {
    expect(getWeaponData(id)).toMatchObject({
      shortRange: 1,
      mediumRange: 2,
      longRange: mapSheets,
    });
  });

  it('prints them on the record sheet, as MegaMekLab does', () => {
    const [row] = extractEquipment({
      equipment: [
        { id: 'mount', equipmentId: id, name, location: 'RT', isWeapon: true },
      ],
    } as unknown as Parameters<typeof extractEquipment>[0]);
    expect(row).toMatchObject({ short: 1, medium: 2, long: mapSheets });
  });

  // PrintInfantry.java:419-421 (MegaMekLab).
  it('prints them for a platoon field gun', () => {
    const { fieldGuns } = extractInfantryData({
      name: 'Battery',
      type: 'Infantry',
      platoonSize: 28,
      fieldGuns: [{ weaponId: id, name, count: 1 }],
    } as unknown as Parameters<typeof extractInfantryData>[0]);
    expect(fieldGuns?.[0]).toMatchObject({
      shortRange: 1,
      mediumRange: 2,
      longRange: mapSheets,
    });
  });
});

describe("the battle's range preview", () => {
  it('never reads map sheets as the hexes a gun reaches a unit over', () => {
    const grid = createHexGrid({ radius: 12 });
    const units = ['shooter', 'near'].map((unitId, i) => ({
      unitId,
      side: i === 0 ? GameSide.Player : GameSide.Opponent,
      position: { q: 0, r: i === 0 ? 0 : -5 },
      facing: Facing.North,
      movementThisTurn: MovementType.Stationary,
      hexesMovedThisTurn: 0,
      prone: false,
      destroyed: false,
    }));
    const tokens = tokensFor(units, 'shooter');
    const arrow: IWeaponStatus = {
      ...WEAPON_TEMPLATES[0]!,
      id: 'arrow-iv-launcher-0',
      name: 'Arrow IV Launcher',
      ranges: { short: 1, medium: 2, long: 8 },
    };

    const hexes = deriveCombatRangeHexes({
      grid,
      attacker: tokens[0]!,
      tokens,
      hexes: allHexes(grid),
      weapons: [arrow],
      combatState: makeCombatState(units),
    });

    const target = hexes.find(({ hex }) => hex.q === 0 && hex.r === -5);
    expect(target?.weaponIdsInRange).toEqual([]);
  });
});
