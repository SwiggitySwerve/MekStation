import { PHYSICAL_WEAPON_DEFINITIONS } from '@/types/equipment/PhysicalWeaponTypes';
import {
  Facing,
  GameSide,
  LockState,
  MovementType,
  type IUnitGameState,
} from '@/types/gameplay';
import {
  getEligiblePhysicalAttacks,
  SUPPORTED_PHYSICAL_ATTACK_TYPES,
  SUPPORTED_PHYSICAL_WEAPON_ATTACK_TYPES,
} from '@/utils/gameplay/physicalAttacks';
import { withVibrobladeSwitched } from '@/utils/gameplay/physicalAttacks/carriedWeapons';

import officialPhysicalWeaponCatalog from '../../../../../../public/data/equipment/official/weapons/physical.json';
import { handWeapons } from '../../../utils/gameplay/__tests__/handWeapons.test-helpers';
import {
  MODIFIER_ONLY_PHYSICAL_WEAPON_IDS,
  SLOT_ONLY_PHYSICAL_ATTACK_TYPES,
} from './physicalWeaponCatalogBoundary.test-helpers';
const EXPECTED_MODIFIER_ONLY_PHYSICAL_WEAPONS = [
  { id: 'claws', name: 'Claws', type: 'Claws' },
  { id: 'talons', name: 'Talons', type: 'Talons' },
] as const;

function sorted(values: readonly string[]): readonly string[] {
  return [...values].sort();
}

function officialPhysicalWeaponIds(): readonly string[] {
  return sorted(officialPhysicalWeaponCatalog.items.map((item) => item.id));
}

function constructionPhysicalWeaponIds(): readonly string[] {
  return sorted(
    PHYSICAL_WEAPON_DEFINITIONS.map((definition) =>
      definition.type.toLowerCase().replace(/\s+/g, '-'),
    ),
  );
}

function officialPhysicalWeaponRows(ids: readonly string[]) {
  const idSet = new Set(ids);
  return officialPhysicalWeaponCatalog.items
    .filter((item) => idSet.has(item.id))
    .map(({ id, name, type }) => ({ id, name, type }))
    .sort((left, right) => left.id.localeCompare(right.id));
}

function makeUnit(
  id: string,
  side: GameSide,
  position = { q: 0, r: 0 },
): IUnitGameState {
  return {
    id,
    side,
    position,
    facing: Facing.North,
    heat: 0,
    movementThisTurn: MovementType.Stationary,
    hexesMovedThisTurn: 0,
    armor: {},
    structure: {},
    destroyedLocations: [],
    destroyedEquipment: [],
    ammo: {},
    pilotWounds: 0,
    pilotConscious: true,
    destroyed: false,
    hasRetreated: false,
    hasEjected: false,
    lockState: LockState.Pending,
    pendingPSRs: [],
    weaponsFiredThisTurn: [],
  };
}

describe('physical weapon catalog runtime boundary', () => {
  it('partitions every official physical weapon into a runtime attack or explicit modifier-only entry', () => {
    const officialIds = officialPhysicalWeaponIds();
    const modifierOnlyIds = sorted([...MODIFIER_ONLY_PHYSICAL_WEAPON_IDS]);
    const modifierOnlyIdSet = new Set<string>(modifierOnlyIds);
    const standaloneAttackIds = officialIds.filter(
      (id) => !modifierOnlyIdSet.has(id),
    );

    expect(officialPhysicalWeaponCatalog.count).toBe(
      officialPhysicalWeaponCatalog.items.length,
    );
    expect(constructionPhysicalWeaponIds()).toEqual(officialIds);
    expect(sorted([...SUPPORTED_PHYSICAL_WEAPON_ATTACK_TYPES])).toEqual(
      sorted([...standaloneAttackIds, ...SLOT_ONLY_PHYSICAL_ATTACK_TYPES]),
    );
    expect(officialPhysicalWeaponRows(modifierOnlyIds)).toEqual(
      EXPECTED_MODIFIER_ONLY_PHYSICAL_WEAPONS,
    );
  });

  it('projects all standalone official physical weapons but not modifier-only gap entries', () => {
    const modifierOnlyPhysicalWeapons = sorted([
      ...MODIFIER_ONLY_PHYSICAL_WEAPON_IDS,
    ]);

    for (const weaponId of SUPPORTED_PHYSICAL_WEAPON_ATTACK_TYPES) {
      expect(SUPPORTED_PHYSICAL_ATTACK_TYPES).toContain(weaponId);
    }
    expect(modifierOnlyPhysicalWeapons).toEqual(['claws', 'talons']);

    const options = getEligiblePhysicalAttacks(
      {
        ...makeUnit('attacker', GameSide.Player),
        criticalSlotManifest: withVibrobladeSwitched(
          handWeapons(
            'Hatchet',
            'Sword',
            'Mace',
            'IS Lance',
            'Retractable Blade',
            'IS Flail',
            'IS Wrecking Ball',
            'IS Claw',
            'Talons',
            'Backhoe',
            'Chainsaw',
            'Dual Saw',
            'Combine',
            'MiningDrill',
            'Heavy-Duty Pile Driver',
            'Rock Cutter',
            'Spot Welder',
            'Chain Whip',
            'IS Medium Vibroblade',
          ),
          'right_arm',
          true,
        ),
      },
      makeUnit('target', GameSide.Opponent, { q: 1, r: 0 }),
      {
        attackerTonnage: 80,
        attackerPilotingSkill: 5,
        targetTonnage: 75,
        attackerRanThisTurn: true,
        attackerJumpedThisTurn: true,
        pushDestinationValid: true,
      },
    );
    const projectedAttackTypes = options.map((option) => option.attackType);

    expect(projectedAttackTypes).toEqual(
      expect.arrayContaining([...SUPPORTED_PHYSICAL_WEAPON_ATTACK_TYPES]),
    );
    for (const weaponId of modifierOnlyPhysicalWeapons) {
      expect(projectedAttackTypes).not.toContain(weaponId);
    }
  });
});
