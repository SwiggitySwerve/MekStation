/**
 * The artillery and mortar rounds added to the catalog, on a saved design:
 * MegaMek's values, and the same round after a download and an import. MegaMek
 * 48fcb2f64a1b, AmmoType.java:1342-1355, 1500-1512, 1614-1675, 1837-1848 and
 * 2834-2855, 11974-12101; mines' Battle Value TWRulesAmmo.java:215-222.
 */
import type { IFullUnit } from '@/services/units/CanonicalUnitService';
import type { UnitData } from '@/utils/construction/validate-bv-types';

import {
  buildEditableMechBVInput,
  buildEditableMechProjectionInput,
  projectEditableMech,
} from '@/services/construction/editableMechProjection';
import { getEquipmentLoader } from '@/services/equipment/EquipmentLoaderService';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { customUnitApiService } from '@/services/units/CustomUnitApiService';
import {
  ammoStatsForCriticalSlot,
  defaultCatalogAmmoLookup,
} from '@/simulation/runner/UnitHydrationAmmo';
import { RulesLevel } from '@/types/enums/RulesLevel';
import { TechBase } from '@/types/enums/TechBase';
import { Era } from '@/types/temporal/Era';
import { createCalculatedEquipment } from '@/unit-editor/unitEquipmentAddition';
import {
  createDefaultUnitState,
  type UnitState,
} from '@/unit-editor/unitState';
import { getAmmunitionEntry } from '@/utils/construction/equipmentBV/resolution';
import { calculateUnitBV } from '@/utils/construction/mechBV/calculator';
import { ammoTypeAndRack } from '@/utils/construction/nativeAmmoGroup';
import { serializeCustomUnitState } from '@/utils/serialization/CustomUnitSerializer';

import { importMTFDefinition } from '../importMTFDefinition';
import { exportSavedUnitDesign } from '../unitDesignExport';
import { UnitLoaderService } from '../unitLoaderService/unitLoader';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: jest.requireActual(
    '@/__tests__/helpers/officialEquipmentDiskReader.test-helpers',
  ).readOfficialEquipmentJson,
}));
jest.mock('@/services/units/CustomUnitApiService', () => ({
  customUnitApiService: { getById: jest.fn() },
}));

const lookup = getEquipmentLookupService();
beforeAll(async () => {
  await lookup.initialize();
  await getEquipmentRegistry().initialize();
});

const LONG_TOM = ['islongtom-registry', 'LONG_TOM:25'];
const SNIPER = ['issniper-registry', 'SNIPER:20'];
const THUMPER = ['isthumper-registry', 'THUMPER:15'];
const ARROW = ['arrow-iv-launcher', 'ARROW_IV:20'];
const CLAN_ARROW = ['clan-arrow-iv-launcher', 'ARROW_IV:20'];
const mortar = (size: number) => [`mech-mortar-${size}`, `MEK_MORTAR:${size}`];
const clanMortar = (size: number) => [
  `clan-mech-mortar-${size}`,
  `MEK_MORTAR:${size}`,
];

/** Id, name in a MegaMek file, launcher, shots, price, Battle Value, year. */
const ROUNDS = [
  ['smoke-long-tom-ammo', 'Smoke Long Tom Ammo', LONG_TOM, 5, 10000, 46, 1950],
  ['smoke-sniper-ammo', 'Smoke Sniper Ammo', SNIPER, 10, 6000, 11, 1950],
  ['smoke-thumper-ammo', 'Smoke Thumper Ammo', THUMPER, 20, 4500, 5, 1950],
  [
    'cluster-long-tom-ammo',
    'Cluster Long Tom Ammo',
    LONG_TOM,
    5,
    10000,
    46,
    1950,
  ],
  ['cluster-sniper-ammo', 'Cluster Sniper Ammo', SNIPER, 10, 6000, 11, 1950],
  ['cluster-thumper-ammo', 'Cluster Thumper Ammo', THUMPER, 20, 4500, 5, 1950],
  [
    'flechette-long-tom-ammo',
    'Flechette Long Tom Ammo',
    LONG_TOM,
    5,
    10000,
    46,
    2100,
  ],
  [
    'flechette-sniper-ammo',
    'Flechette Sniper Ammo',
    SNIPER,
    10,
    6000,
    11,
    2100,
  ],
  [
    'flechette-thumper-ammo',
    'Flechette Thumper Ammo',
    THUMPER,
    20,
    4500,
    5,
    2100,
  ],
  [
    'copperhead-long-tom-ammo',
    'Copperhead Long Tom Ammo',
    LONG_TOM,
    5,
    15000,
    46,
    2640,
  ],
  [
    'copperhead-sniper-ammo',
    'Copperhead Sniper Ammo',
    SNIPER,
    10,
    15000,
    11,
    2640,
  ],
  [
    'copperhead-thumper-ammo',
    'Copperhead Thumper Ammo',
    THUMPER,
    20,
    15000,
    5,
    2640,
  ],
  [
    'fascam-long-tom-ammo',
    'FASCAM Long Tom Ammo',
    LONG_TOM,
    5,
    15000,
    100,
    2621,
  ],
  ['fascam-sniper-ammo', 'FASCAM Sniper Ammo', SNIPER, 10, 9000, 160, 2621],
  ['fascam-thumper-ammo', 'FASCAM Thumper Ammo', THUMPER, 20, 6750, 240, 2621],
  ['arrow-iv-smoke-ammo', 'ISArrowIVSmokeAmmo', ARROW, 5, 10000, 30, 2595],
  [
    'clan-arrow-iv-smoke-ammo',
    'CLArrowIVSmokeAmmo',
    CLAN_ARROW,
    5,
    10000,
    30,
    2595,
  ],
  // About 3055, which MegaMek counts from five years earlier.
  [
    'is-ammo-sg-mortar-1',
    'IS Ammo SG Mortar-1',
    mortar(1),
    24,
    28000,
    1.2,
    3050,
  ],
  [
    'is-ammo-sg-mortar-2',
    'IS Ammo SG Mortar-2',
    mortar(2),
    12,
    28000,
    2.4,
    3050,
  ],
  [
    'is-ammo-sg-mortar-4',
    'IS Ammo SG Mortar-4',
    mortar(4),
    6,
    28000,
    3.6,
    3050,
  ],
  [
    'is-ammo-sg-mortar-8',
    'IS Ammo SG Mortar-8',
    mortar(8),
    4,
    28000,
    7.2,
    3050,
  ],
  [
    'is-ammo-sc-mortar-4-registry',
    'IS Ammo SC Mortar-4',
    mortar(4),
    6,
    28000,
    3.6,
    2521,
  ],
  [
    'clan-ammo-sc-mortar-1-registry',
    'Clan Ammo SC Mortar-1',
    clanMortar(1),
    24,
    28000,
    1.2,
    2830,
  ],
  [
    'clan-ammo-sc-mortar-2-registry',
    'Clan Ammo SC Mortar-2',
    clanMortar(2),
    12,
    28000,
    2.4,
    2830,
  ],
  [
    'clan-ammo-sc-mortar-4-registry',
    'Clan Ammo SC Mortar-4',
    clanMortar(4),
    6,
    28000,
    3.6,
    2830,
  ],
] as const;

describe.each(ROUNDS)(
  '%s',
  (id, nativeName, [launcher = '', group], shots, price, battleValue, year) => {
    const techBase = id.startsWith('clan-')
      ? TechBase.CLAN
      : TechBase.INNER_SPHERE;
    function design(): UnitState {
      const state = createDefaultUnitState({
        name: 'Gun Carrier A',
        tonnage: 100,
        techBase,
        walkMP: 2,
      });
      const mount = (itemId: string, location: string, slots: number[]) => {
        const item = lookup.getById(itemId);
        if (!item) throw new Error(`not in the catalog: ${itemId}`);
        return {
          ...createCalculatedEquipment(item, itemId, state),
          location: location as UnitState['equipment'][number]['location'],
          slots,
        };
      };
      return {
        ...state,
        chassis: 'Gun Carrier',
        model: 'A',
        equipment: [
          mount('medium-laser', 'Left Torso', [0]),
          mount(id, 'Right Torso', [0]),
        ],
      };
    }
    const bv = (state: UnitState) =>
      calculateUnitBV(
        buildEditableMechBVInput(
          projectEditableMech(buildEditableMechProjectionInput(state), 4),
        ) as unknown as UnitData,
      ).bv;

    it('has the values of MegaMek', () => {
      expect(getEquipmentLoader().getAmmunitionById(id)).toMatchObject({
        id,
        shotsPerTon: shots,
        weight: 1,
        criticalSlots: 1,
        costPerTon: price,
        battleValue,
        introductionYear: year,
        rulesLevel: id.includes('-sc-')
          ? RulesLevel.STANDARD
          : RulesLevel.ADVANCED,
        isExplosive: true,
      });
      expect(lookup.getById(id)?.compatibleWeaponIds).toContain(launcher);
      expect([id, nativeName].map(ammoTypeAndRack)).toEqual([group, group]);
      expect(getAmmunitionEntry(nativeName)?.id).toBe(id);
    });

    it('comes back from a download as the same round', async () => {
      const state = design();
      const definition = serializeCustomUnitState(state, {
        id: 'saved-design-1',
        chassis: 'Gun Carrier',
        variant: 'A',
        era: Era.DARK_AGE,
      });
      jest.mocked(customUnitApiService.getById).mockResolvedValue({
        ...definition,
        currentVersion: 3,
      } as unknown as IFullUnit);
      const result = await exportSavedUnitDesign({
        id: 'saved-design-1',
        chassis: 'Gun Carrier',
        variant: 'A',
        unitType: definition.unitType,
        currentVersion: 3,
        parsedData: definition as unknown as Record<string, unknown>,
      });
      if (result.status !== 'ready') throw new Error(JSON.stringify(result));
      expect(result.caveats).toEqual([]);
      expect(result.readBackMatches).toBe(true);
      // MegaMek reads this display name as the Inner Sphere round, the first
      // one of that name (EquipmentType.java:888-892).
      expect(result.file.content.split('\n')).toContain(
        id.startsWith('is-ammo-sc-')
          ? 'Shaped Charge Mortar 4 Ammo'
          : nativeName,
      );

      const imported = await importMTFDefinition(result.file.content);
      if (!imported.success) throw new Error(JSON.stringify(imported.error));
      const opened = new UnitLoaderService().mapToUnitState(
        imported.data.definition as never,
        false,
      );
      const round = opened.equipment.find(
        ({ location }) => location === 'Right Torso',
      );
      expect([round?.equipmentId, round?.weight]).toEqual([id, 1]);
      expect(bv(opened)).toBe(bv(state));
    });

    it('is loaded in a battle', () => {
      const lookupRound = defaultCatalogAmmoLookup();
      expect(ammoStatsForCriticalSlot(nativeName, lookupRound)?.id).toBe(id);
      expect(lookupRound(id)?.id).toBe(id);
    });
  },
);
