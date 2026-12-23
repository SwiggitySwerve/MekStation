import fs from 'fs';
import path from 'path';

import {
  mapRulesLevel,
  mapTechBase,
} from '@/services/units/unitLoaderService/componentMappers';
import { createInfantryStore } from '@/stores/useInfantryStore';
import { UnitContract, type IUnitContract } from '@/types/contracts';
import { CURRENT_UNIT_SCHEMA_VERSION } from '@/types/contracts/generated/unit.zod';
import { RULES_LEVEL_TAGS } from '@/types/enums/RulesLevel';
import { TechBase } from '@/types/enums/TechBase';
import { Era } from '@/types/temporal/Era';
import { SquadMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { InfantryMotive } from '@/types/unit/InfantryInterfaces';
import {
  InfantryArmorKit,
  InfantrySpecialization,
} from '@/types/unit/PersonnelInterfaces';
import {
  computeInfantryStateBV,
  createDefaultInfantryState,
  type InfantryState,
} from '@/unit-editor/infantryState';
import { calculateUnitBV } from '@/utils/construction/bvAdapter';
import {
  computeInfantryCarryingWeightFromContract,
  computeInfantryCarryingWeightFromState,
} from '@/utils/construction/infantry/carryingWeight';
import {
  buildFieldGun,
  findFieldGunCatalogEntry,
} from '@/utils/construction/infantry/fieldGuns';
import { resolveInfantryProtection } from '@/utils/construction/infantry/infantryBVAdapter';
import { resolveEffectiveInfantryFacts } from '@/utils/construction/infantry/infantryEffectiveFacts';
import {
  infantryLibraryBVInput,
  mapInfantryDefinition,
} from '@/utils/construction/infantry/libraryMapping';
import {
  resolveInfantryOffenseSource,
  squadMotionTypeForMotive,
  totalTroopers,
} from '@/utils/construction/infantry/platoonComposition';
import {
  getEditorSaveEra,
  serializeCustomSmallUnitState,
} from '@/utils/serialization/CustomUnitSerializer';

const INFANTRY_DIR = 'public/data/units/infantry';

function loadCatalogDoc(filename: string): IUnitContract {
  return UnitContract.parse(
    JSON.parse(fs.readFileSync(path.join(INFANTRY_DIR, filename), 'utf8')),
  );
}

function openFromContract(doc: IUnitContract): InfantryState {
  const mapped = mapInfantryDefinition(doc);
  return { ...createDefaultInfantryState(mapped), ...mapped };
}

function savePortable(state: InfantryState, id = `custom-${state.id}`) {
  const saved = serializeCustomSmallUnitState(state, {
    id,
    chassis: state.chassis,
    variant: state.model,
    era: getEditorSaveEra(state) ?? Era.LATE_SUCCESSION_WARS,
  });
  return UnitContract.parse(JSON.parse(JSON.stringify(saved)));
}

/**
 * Construct a provably historical pre-Phase-2 portable infantry document
 * matching `HEAD` (`8c230145b`) `mapInfantryDefinition` + `infantryEditorSchema`
 * + `serializeCustomSmallUnitState` directly from a canonical catalog file.
 *
 * Pre-Phase-2 (`8c230145b`) behavior facts:
 * - `armorKit` matched only `InfantryArmorKit` enum display strings, falling back
 *   to `InfantryArmorKit.NONE` for all MegaMek `F_ARMOR_KIT` / flag-only units.
 * - `specialization` defaulted to `InfantrySpecialization.NONE`.
 * - `hasAntiMechTraining` defaulted to `false`.
 * - `beastMount` and all Phase-2 explicit fields (`mountedInstallations`,
 *   `motiveDeclaration`, `specializationMask`, `armorKitName`,
 *   `customArmorDamageDivisor`, `customArmorName`, `armorFlags`,
 *   `prostheticEnhancements`, `prostheticEnhancementCounts`, `disposableWeapon`,
 *   `srmMunition`, `manualMPOverride`) did not exist on `smallUnitEditor`.
 * - `fieldGuns` mapped only the 13-entry `FIELD_GUN_CATALOG` without
 *   `assignmentId` or `sourceRow` (non-catalog artillery/guns mapped to `[]`).
 * - `augmentationType` was `source.augmentations?.join(', ')` (`""` when `[]`).
 */
interface PrePhase2EditorPayload {
  name: string;
  chassis: string;
  model: string;
  mulId: string;
  year: number;
  rulesLevel: ReturnType<typeof mapRulesLevel>;
  techBase: ReturnType<typeof mapTechBase>;
  librarySource: IUnitContract;
  unitType: UnitType.INFANTRY;
  umuMP?: number;
  squadSize: number;
  numberOfSquads: number;
  motionType: SquadMotionType;
  infantryMotive: InfantryMotive;
  platoonComposition: { squads: number; troopersPerSquad: number };
  groundMP: number;
  jumpMP: number;
  primaryWeapon: string;
  primaryWeaponId?: string;
  secondaryWeapon?: string;
  secondaryWeaponId?: string;
  secondaryWeaponCount: number;
  armorKit: InfantryArmorKit;
  damageDivisor: number;
  specialization: InfantrySpecialization;
  hasAntiMechTraining: boolean;
  isAugmented: boolean;
  augmentationType?: string;
  fieldGuns: Array<{
    weaponId: string;
    equipmentId: string;
    name: string;
    ammoRounds: number;
    crewCount: number;
    crew: number;
  }>;
}

function buildPrePhase2Editor(source: IUnitContract): PrePhase2EditorPayload {
  if (
    !source.chassis ||
    source.year === undefined ||
    !source.rulesLevel ||
    !source.techBase ||
    !source.platoon ||
    !source.primaryWeapon
  ) {
    throw new Error('Expected a complete catalog infantry definition');
  }
  const motionType =
    source.motionType === 'SUBMARINE'
      ? SquadMotionType.UMU
      : Object.entries(SquadMotionType).find(
          ([key]) => key === source.motionType,
        )?.[1];
  if (!motionType) {
    throw new Error(
      `Unsupported test motionType: ${String(source.motionType)}`,
    );
  }
  const infantryMotive =
    Object.values(InfantryMotive).find(
      (motive) => squadMotionTypeForMotive(motive) === motionType,
    ) ?? InfantryMotive.FOOT;
  const primary =
    typeof source.primaryWeapon === 'string'
      ? { name: source.primaryWeapon, id: source.primaryWeapon }
      : source.primaryWeapon;
  const armorKit =
    Object.values(InfantryArmorKit).find((kit) => kit === source.armorKit) ??
    InfantryArmorKit.NONE;

  const tags: Record<string, string | string[]> = {
    motion_type: source.motiveType ?? 'Leg',
    Primary: primary.name,
    squadn: String(source.platoon.squadCount),
    armordivisor: String(source.customArmorDamageDivisor ?? 1),
    specialization: String(source.specializations ?? 0),
    augmentation: source.augmentations ?? [],
    ...source.prostheticEnhancements,
    ...Object.fromEntries(
      Object.entries(source.prostheticEnhancementCounts ?? {}).map(([k, v]) => [
        `${k}Count`,
        String(v),
      ]),
    ),
    'Troopers Equipment': (source.equipment ?? [])
      .filter((e) => e.location === 'TROOPERS')
      .map((e) => e.name ?? e.id),
    'Field Guns Equipment': (source.equipment ?? [])
      .filter((e) => e.location === 'FIELD_GUNS')
      .map((e) => e.name ?? e.id),
  };
  if (source.secondaryWeapon) {
    tags.Secondary = source.secondaryWeapon.name;
    tags.secondn = String(source.secondaryWeapon.count ?? 0);
  }
  for (const flag of source.armorFlags ?? []) tags[flag] = '';
  if (source.armorKit) tags.armorKit = source.armorKit;
  if (source.customArmorName) tags.armor_name = source.customArmorName;
  const protection = resolveInfantryProtection(tags);
  const movement = resolveInfantryOffenseSource(
    tags,
    protection.isArmorEncumbering,
  );

  if (movement.runMP === undefined || movement.jumpMP === undefined)
    throw new Error('Expected known catalog movement');
  const model = source.model ?? '';
  return {
    name: [source.chassis, model].filter(Boolean).join(' '),
    chassis: source.chassis,
    model,
    mulId: String(source.mulId ?? -1),
    year: source.year,
    rulesLevel: mapRulesLevel(source.rulesLevel),
    techBase: mapTechBase(source.techBase),
    librarySource: JSON.parse(JSON.stringify(source)) as IUnitContract,
    unitType: UnitType.INFANTRY,
    umuMP: movement.umuMP,
    squadSize: source.platoon.squadSize,
    numberOfSquads: source.platoon.squadCount,
    motionType,
    infantryMotive,
    platoonComposition: {
      squads: source.platoon.squadCount,
      troopersPerSquad: source.platoon.squadSize,
    },
    groundMP: movement.runMP,
    jumpMP: movement.jumpMP,
    primaryWeapon: primary.name,
    primaryWeaponId: primary.id,
    ...(source.secondaryWeapon
      ? {
          secondaryWeapon: source.secondaryWeapon.name,
          secondaryWeaponId: source.secondaryWeapon.id,
          secondaryWeaponCount: source.secondaryWeapon.count,
        }
      : { secondaryWeaponCount: 0 }),
    armorKit,
    damageDivisor: source.damageDivisor ?? 1,
    specialization: InfantrySpecialization.NONE,
    hasAntiMechTraining: false,
    isAugmented: !!source.augmentations?.length,
    augmentationType: source.augmentations?.join(', '),
    fieldGuns: (source.equipment ?? [])
      .filter((e) => e.location === 'FIELD_GUNS')
      .flatMap((e) => {
        const gun = findFieldGunCatalogEntry(e);
        return gun ? [buildFieldGun(gun, 0)] : [];
      }),
  };
}

function buildPrePhase2PortableDoc(
  source: IUnitContract,
  options?: {
    editEditor?: (editor: PrePhase2EditorPayload) => void;
    editContract?: (contract: Record<string, unknown>) => void;
  },
): IUnitContract {
  const baselineEditor = buildPrePhase2Editor(source);
  const editor: PrePhase2EditorPayload = JSON.parse(
    JSON.stringify(baselineEditor),
  );
  options?.editEditor?.(editor);

  const projectOld = (value: PrePhase2EditorPayload) => ({
    unitType: value.unitType,
    year: value.year,
    mulId: value.mulId,
    techBase: value.techBase === TechBase.CLAN ? 'CLAN' : 'INNER_SPHERE',
    rulesLevel: RULES_LEVEL_TAGS[value.rulesLevel],
    platoon: {
      squadSize: value.squadSize,
      squadCount: value.numberOfSquads,
      totalTroopers: totalTroopers(value.platoonComposition),
    },
    motionType: value.motionType.toUpperCase(),
    motiveType: squadMotionTypeForMotive(value.infantryMotive),
    primaryWeapon: {
      id: value.primaryWeaponId ?? value.primaryWeapon,
      name: value.primaryWeapon,
    },
    secondaryWeapon: value.secondaryWeapon
      ? {
          id: value.secondaryWeaponId ?? value.secondaryWeapon,
          name: value.secondaryWeapon,
          count: value.secondaryWeaponCount,
        }
      : undefined,
    armorKit: value.armorKit,
    damageDivisor: value.damageDivisor,
  });

  const baseProj = projectOld(baselineEditor);
  const curProj = projectOld(editor);
  const patch: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(curProj)) {
    if (
      JSON.stringify(v) !== JSON.stringify(baseProj[k as keyof typeof baseProj])
    ) {
      patch[k] = v;
    }
  }

  const raw: Record<string, unknown> = {
    ...JSON.parse(JSON.stringify(source)),
    ...patch,
    schemaVersion: CURRENT_UNIT_SCHEMA_VERSION,
    id: `legacy-${source.id}`,
    chassis: editor.chassis,
    model: editor.model,
    variant: editor.model,
    family: 'infantry',
    unitType: UnitType.INFANTRY,
    era: source.era,
    smallUnitEditor: editor,
  };
  options?.editContract?.(raw);
  return UnitContract.parse(raw);
}

describe('legacy pre-Phase-2 portable infantry backward compatibility', () => {
  describe('unedited legacy saves preserve native kits, equipment, masks, augmentations, beast mounts, artillery, BV, and mass', () => {
    it.each([
      ['divisor-1 MegaMek kit', 'bandit-motorized-point-rifle.json'],
      [
        'divisor-2 Clan kit',
        'aa-mechanized-infantry-mechanized-aa-infantry.json',
      ],
      ['armor-flags-only without kit name', 'skaret-assassins-jàrnfòlk.json'],
      [
        'Sneak Suit + non-kit trooper gear + Demo Engineers mask (2)',
        'commando-battlefield-infiltration-units.json',
      ],
      [
        'Mixed tech + Combat Engineers mask (63) + duplicate Demolition Charges',
        'clan-engineer-point-demolition.json',
      ],
      [
        'AntiMekGear + WoB kit + augmentations + prosthetics',
        'manei-domini-attack-squad-tau-zombie.json',
      ],
      [
        'Beast:Hipposaur + Hostile Environment Suit + SCUBA mask (4096)',
        'beast-infantry-hipposaur-auto-rifle-auto-cannon.json',
      ],
      [
        'non-catalog field artillery (CLArrowIV) + ammo + 1-MP cap',
        'clan-field-artillery-arrow-iv.json',
      ],
      [
        'Motorized SCUBA + Marine Environment Suit + SCUBA mask (4096)',
        'frogmen-blue-water-marine-response-teams-frogmen.json',
      ],
      [
        'Microcopter motive declaration',
        'vtol-infantry-hachiman-taro-enterprise-extraction-force.json',
      ],
    ])(
      'preserves exact facts, BV, carrying mass, and equipment on reopen + resave: %s (%s)',
      (_label, filename) => {
        const source = loadCatalogDoc(filename);
        const stockBV = calculateUnitBV(source);
        const stockWeight = computeInfantryCarryingWeightFromContract(source);
        expect(stockWeight.available).toBe(true);

        const legacyDoc = buildPrePhase2PortableDoc(source);
        expect(
          (legacyDoc.smallUnitEditor as Record<string, unknown>)
            .mountedInstallations,
        ).toBeUndefined();

        // Direct BV calculation from legacy portable contract matches stock.
        expect(calculateUnitBV(legacyDoc)).toBe(stockBV);

        // Reopen into editor state preserves exact BV, carrying mass, and native facts.
        const reopened = openFromContract(legacyDoc);
        expect(reopened.mountedInstallations).toBeDefined();
        expect(computeInfantryStateBV(reopened).final).toBe(stockBV);
        expect(computeInfantryCarryingWeightFromState(reopened)).toEqual(
          stockWeight,
        );

        const effective = resolveEffectiveInfantryFacts(reopened);
        expect(effective.armorKit).toBe(source.armorKit ?? undefined);
        expect(effective.specializations).toBe(source.specializations ?? 0);
        expect(effective.augmentations).toEqual(source.augmentations ?? []);
        expect(effective.equipment.map((e) => [e.location, e.name])).toEqual(
          (source.equipment ?? []).map((e) => [e.location, e.name]),
        );

        // Resave produces a clean Phase-2 portable doc matching stock BV, weight, and equipment.
        const resaved = savePortable(reopened);
        expect(calculateUnitBV(resaved)).toBe(stockBV);
        expect(computeInfantryCarryingWeightFromContract(resaved)).toEqual(
          stockWeight,
        );
        expect(resaved.armorKit).toBe(source.armorKit);
        expect(resaved.armorFlags ?? []).toEqual(source.armorFlags ?? []);
        expect(resaved.effectiveArmorFlags ?? []).toEqual(
          source.effectiveArmorFlags ?? [],
        );
        expect(resaved.specializations).toBe(source.specializations ?? 0);
        expect(resaved.augmentations).toEqual(source.augmentations ?? []);
        expect(
          (resaved.equipment ?? []).map((e) => [e.location, e.name]),
        ).toEqual((source.equipment ?? []).map((e) => [e.location, e.name]));
      },
    );

    // TestInfantry.java:176-307,538-552 (48fcb2f64). The raw document,
    // a persisted draft, and the full editor must all price the same load.
    it.each([
      'commando-battlefield-infiltration-units.json',
      'beast-infantry-hipposaur-auto-rifle-auto-cannon.json',
      'clan-field-artillery-arrow-iv.json',
      'clan-engineer-point-demolition.json',
    ])(
      'charges directly from the legacy contract and draft for %s',
      (filename) => {
        const source = loadCatalogDoc(filename);
        const stock = computeInfantryCarryingWeightFromContract(source);
        expect(stock.available).toBe(true);
        const legacy = buildPrePhase2PortableDoc(source);
        const draft = buildPrePhase2Editor(source);
        expect(computeInfantryCarryingWeightFromContract(legacy)).toEqual(
          stock,
        );
        expect(computeInfantryCarryingWeightFromState(draft)).toEqual(stock);
      },
    );

    it('accepts the public carrying-weight slice without unrelated editor fields', () => {
      const source = loadCatalogDoc(
        'beast-infantry-hipposaur-auto-rifle-auto-cannon.json',
      );
      const draft = buildPrePhase2Editor(source);
      const {
        techBase,
        motionType,
        infantryMotive,
        specialization,
        hasAntiMechTraining,
        fieldGuns,
        platoonComposition,
        librarySource,
      } = draft;
      expect(
        computeInfantryCarryingWeightFromState({
          techBase,
          motionType,
          infantryMotive,
          specialization,
          hasAntiMechTraining,
          fieldGuns,
          platoonComposition,
          librarySource,
        }),
      ).toEqual(computeInfantryCarryingWeightFromContract(source));
    });

    it('honors an explicit removal of the specialization in the portable document', () => {
      const source = loadCatalogDoc(
        'commando-battlefield-infiltration-units.json',
      );
      const legacy = buildPrePhase2PortableDoc(source, {
        editContract: (doc) => {
          doc.specializations = 0;
        },
      });
      const expected = computeInfantryCarryingWeightFromState(
        openFromContract(legacy),
      );
      expect(expected.available).toBe(true);
      expect(expected).not.toEqual(
        computeInfantryCarryingWeightFromContract(source),
      );
      expect(computeInfantryCarryingWeightFromContract(legacy)).toEqual(
        expected,
      );
    });

    it('normalizes legacy empty augmentationType "" to undefined when not augmented', () => {
      const source = loadCatalogDoc('bandit-motorized-point-rifle.json');
      const legacyDoc = buildPrePhase2PortableDoc(source);
      expect(
        (legacyDoc.smallUnitEditor as Record<string, unknown>).augmentationType,
      ).toBe('');

      const reopened = openFromContract(legacyDoc);
      expect(reopened.isAugmented).toBe(false);
      expect(reopened.augmentationType).toBeUndefined();
      expect(reopened.armorKit).toBe(InfantryArmorKit.STANDARD);
      expect(reopened.armorKitName).toBe('Clothing, Leather/Synthetic Hide');
    });

    it('protects direct resolveEffectiveInfantryFacts and infantryLibraryBVInput calls on legacy persisted drafts without mountedInstallations', () => {
      const source = loadCatalogDoc(
        'manei-domini-attack-squad-tau-zombie.json',
      );
      const stockBV = calculateUnitBV(source);
      const legacyEditor = buildPrePhase2Editor(source);
      const legacyDraftState: InfantryState = {
        ...createDefaultInfantryState(),
        ...legacyEditor,
      };
      expect(legacyDraftState.mountedInstallations).toBeUndefined();

      const effective = resolveEffectiveInfantryFacts(legacyDraftState);
      expect(effective.armorKit).toBe('Word of Blake Infantry Kit');
      expect(effective.hasAntiMekGear).toBe(true);
      expect(effective.damageDivisor).toBe(3);
      expect(effective.prostheticEnhancements).toEqual(
        source.prostheticEnhancements,
      );

      const bvInput = infantryLibraryBVInput(legacyDraftState);
      expect(bvInput?.hasArmorKit).toBe(true);
      expect(bvInput?.damageDivisor).toBe(3);
      expect(computeInfantryStateBV(legacyDraftState).final).toBe(stockBV);
    });
  });

  describe('deliberately changed or cleared legacy edits are preserved', () => {
    it('preserves deliberate kit clear on a divisor > 1 legacy unit (armorKit: None, damageDivisor: 1)', () => {
      const source = loadCatalogDoc(
        'aa-mechanized-infantry-mechanized-aa-infantry.json',
      );
      const legacyCleared = buildPrePhase2PortableDoc(source, {
        editEditor: (editor) => {
          editor.armorKit = InfantryArmorKit.NONE;
          editor.damageDivisor = 1;
        },
      });

      const reopened = openFromContract(legacyCleared);
      expect(reopened.armorKit).toBe(InfantryArmorKit.NONE);
      expect(reopened.armorKitName).toBeUndefined();
      expect(reopened.damageDivisor).toBe(1);
      expect(computeInfantryStateBV(reopened).final).toBe(73);

      const resaved = savePortable(reopened);
      expect(resaved.armorKit).toBeUndefined();
      expect(resaved.equipment ?? []).toEqual([]);
      expect(calculateUnitBV(resaved)).toBe(73);

      // Clearing an encumbering divisor-2 kit must also drop encumberingarmor/spacesuit flags (not treat div=1 as custom override).
      const hippo = loadCatalogDoc(
        'beast-infantry-hipposaur-auto-rifle-auto-cannon.json',
      );
      const legacyHippoCleared = buildPrePhase2PortableDoc(hippo, {
        editEditor: (editor) => {
          editor.armorKit = InfantryArmorKit.NONE;
          editor.damageDivisor = 1;
        },
      });
      const reopenedHippo = openFromContract(legacyHippoCleared);
      expect(reopenedHippo.armorKit).toBe(InfantryArmorKit.NONE);
      expect(reopenedHippo.armorKitName).toBeUndefined();
      expect(reopenedHippo.armorFlags).toEqual([]);
      // Hipposaur mount (4x) alone without Hostile Environment Suit (2x) -> divisor 4.
      expect(reopenedHippo.damageDivisor).toBe(4);

      // Clearing WoB kit on augmented Tau Zombie (source div 3 -> editor div 1) must strip kit -> unarmored tsm(0.5)+dermal(1)=1.5.
      const zombie = loadCatalogDoc(
        'manei-domini-attack-squad-tau-zombie.json',
      );
      const legacyZombieCleared = buildPrePhase2PortableDoc(zombie, {
        editEditor: (editor) => {
          editor.armorKit = InfantryArmorKit.NONE;
          editor.damageDivisor = 1;
        },
      });
      const reopenedZombie = openFromContract(legacyZombieCleared);
      expect(reopenedZombie.armorKit).toBe(InfantryArmorKit.NONE);
      expect(reopenedZombie.armorKitName).toBeUndefined();
      expect(reopenedZombie.damageDivisor).toBe(1.5);
    });

    it('preserves deliberate kit replacement to a different enum kit while keeping non-kit gear and specialization mask', () => {
      const source = loadCatalogDoc(
        'commando-battlefield-infiltration-units.json',
      );
      const legacyFlak = buildPrePhase2PortableDoc(source, {
        editEditor: (editor) => {
          editor.armorKit = InfantryArmorKit.FLAK;
          editor.damageDivisor = 1;
        },
      });

      const reopened = openFromContract(legacyFlak);
      expect(reopened.armorKit).toBe(InfantryArmorKit.FLAK);
      expect(reopened.armorKitName).toBe('Flak, Standard');
      expect(reopened.armorFlags).toEqual([]);
      expect(reopened.specialization).toBe(InfantrySpecialization.ENGINEER);
      expect(reopened.specializationMask).toBe(2);

      const resaved = savePortable(reopened);
      expect(resaved.armorKit).toBe('Flak, Standard');
      expect(resaved.armorFlags).toEqual([]);
      expect(resaved.effectiveArmorFlags).toEqual([]);
      expect(resaved.specializations).toBe(2);
      expect(
        (resaved.equipment ?? []).map((e) => [e.location, e.name]),
      ).toEqual([
        ['TROOPERS', 'Demolition Charge'],
        ['TROOPERS', 'Flak, Standard'],
      ]);
    });

    it('preserves deliberate kit change to Standard on a divisor-2 faction kit (same enum bucket)', () => {
      const source = loadCatalogDoc(
        'manei-domini-attack-squad-tau-zombie.json',
      );
      const legacyStandard = buildPrePhase2PortableDoc(source, {
        editEditor: (editor) => {
          editor.armorKit = InfantryArmorKit.STANDARD;
          editor.damageDivisor = 1;
        },
      });

      const reopened = openFromContract(legacyStandard);
      expect(reopened.armorKit).toBe(InfantryArmorKit.STANDARD);
      expect(reopened.armorKitName).toBe('Generic Infantry Kit');
      // Generic Infantry Kit (div 1) + dermal_armor (+1) = 2 (not WoB kit 2 + 1 = 3)
      expect(reopened.damageDivisor).toBe(2);
      expect(reopened.hasAntiMechTraining).toBe(true);

      const resaved = savePortable(reopened);
      expect(resaved.armorKit).toBe('Generic Infantry Kit');
      expect(resaved.damageDivisor).toBe(2);
      expect(
        (resaved.equipment ?? []).some((e) => e.name === 'AntiMekGear'),
      ).toBe(true);
    });

    it('preserves deliberate Ablative kit selection despite legacy damageDivisor 1.5', () => {
      const source = loadCatalogDoc('bandit-motorized-point-rifle.json');
      const legacyAblative = buildPrePhase2PortableDoc(source, {
        editEditor: (editor) => {
          editor.armorKit = InfantryArmorKit.ABLATIVE;
          editor.damageDivisor = 1.5;
        },
      });

      const reopened = openFromContract(legacyAblative);
      expect(reopened.armorKit).toBe(InfantryArmorKit.ABLATIVE);
      expect(reopened.armorKitName).toBe('Ablative, Standard');
      expect(reopened.armorFlags).toContain('encumberingarmor');

      const resaved = savePortable(reopened);
      expect(resaved.armorKit).toBe('Ablative, Standard');
      expect(resaved.armorFlags).toContain('encumberingarmor');
    });

    it('preserves deliberate custom damageDivisor override (setDamageDivisor(3)) in legacy save', () => {
      const source = loadCatalogDoc(
        'aa-mechanized-infantry-mechanized-aa-infantry.json',
      );
      const legacyCustomDiv = buildPrePhase2PortableDoc(source, {
        editEditor: (editor) => {
          editor.damageDivisor = 3;
        },
      });

      const reopened = openFromContract(legacyCustomDiv);
      expect(reopened.damageDivisor).toBe(3);
      expect(reopened.customArmorDamageDivisor).toBe(3);
      expect(reopened.armorKitName).toBeUndefined();
      expect(computeInfantryStateBV(reopened).final).toBe(139);

      const resaved = savePortable(reopened);
      expect(resaved.damageDivisor).toBe(3);
      expect(resaved.customArmorDamageDivisor).toBe(3);
      expect(calculateUnitBV(resaved)).toBe(139);
    });

    it('preserves explicit top-level contract clear on divisor-1 kit and flag-only units', () => {
      const bandit = loadCatalogDoc('bandit-motorized-point-rifle.json');
      const clearedBandit = buildPrePhase2PortableDoc(bandit, {
        editContract: (raw) => {
          delete raw.armorKit;
          raw.equipment = [];
        },
      });
      const reopenedBandit = openFromContract(clearedBandit);
      expect(reopenedBandit.armorKit).toBe(InfantryArmorKit.NONE);
      expect(reopenedBandit.armorKitName).toBeUndefined();
      expect(reopenedBandit.mountedInstallations).toEqual([]);

      const skaret = loadCatalogDoc('skaret-assassins-jàrnfòlk.json');
      const clearedSkaret = buildPrePhase2PortableDoc(skaret, {
        editContract: (raw) => {
          raw.armorFlags = [];
          raw.effectiveArmorFlags = [];
        },
      });
      const reopenedSkaret = openFromContract(clearedSkaret);
      expect(reopenedSkaret.armorKit).toBe(InfantryArmorKit.NONE);
      expect(reopenedSkaret.armorFlags).toEqual([]);
    });

    it('preserves deliberate specialization change in legacy save without losing armor kit or equipment', () => {
      const source = loadCatalogDoc(
        'commando-battlefield-infiltration-units.json',
      );
      const legacyMarine = buildPrePhase2PortableDoc(source, {
        editEditor: (editor) => {
          editor.specialization = InfantrySpecialization.MARINE;
        },
      });

      const reopened = openFromContract(legacyMarine);
      expect(reopened.specialization).toBe(InfantrySpecialization.MARINE);
      expect(reopened.specializationMask).toBe(64);
      expect(reopened.armorKitName).toBe('Sneak Suit (Camo/IR/ECM)');

      const resaved = savePortable(reopened);
      expect(resaved.specializations).toBe(64);
      expect(resaved.armorKit).toBe('Sneak Suit (Camo/IR/ECM)');
    });

    it('preserves deliberate augmentation clear without leaking stale prosthetics on re-enable', () => {
      const source = loadCatalogDoc(
        'manei-domini-attack-squad-tau-zombie.json',
      );
      const legacyUnaug = buildPrePhase2PortableDoc(source, {
        editEditor: (editor) => {
          editor.isAugmented = false;
          editor.augmentationType = undefined;
        },
      });

      const reopened = openFromContract(legacyUnaug);
      expect(reopened.isAugmented).toBe(false);
      expect(reopened.augmentationType).toBeUndefined();
      expect(reopened.prostheticEnhancements).toBeUndefined();
      expect(reopened.prostheticEnhancementCounts).toBeUndefined();
      expect(reopened.armorKitName).toBe('Word of Blake Infantry Kit');
      expect(reopened.damageDivisor).toBe(2);
      expect(reopened.hasAntiMechTraining).toBe(true);

      // Re-enabling a different augmentation later must NOT resurrect old prosthetics.
      const store = createInfantryStore(reopened);
      store.getState().setAugmented(true, 'dermal_armor');
      expect(store.getState().prostheticEnhancements).toBeUndefined();
      const resaved = savePortable(store.getState());
      expect(resaved.augmentations).toEqual(['dermal_armor']);
      expect(resaved.prostheticEnhancements).toBeUndefined();
      expect(resaved.prostheticEnhancementCounts).toBeUndefined();
    });

    it('preserves deliberate motive switch away from Beast mount and drops coupled SCUBA bit', () => {
      const source = loadCatalogDoc(
        'beast-infantry-hipposaur-auto-rifle-auto-cannon.json',
      );
      const legacyFoot = buildPrePhase2PortableDoc(source, {
        editEditor: (editor) => {
          editor.motionType = SquadMotionType.FOOT;
          editor.infantryMotive = InfantryMotive.FOOT;
          editor.groundMP = 1;
          editor.jumpMP = 0;
          editor.umuMP = 0;
        },
      });

      const reopened = openFromContract(legacyFoot);
      expect(reopened.beastMount).toBeUndefined();
      expect(reopened.motiveDeclaration).toBe('Leg');
      expect(reopened.specializationMask).toBe(0);
      expect(reopened.armorKitName).toBe('Environment Suit, Hostile');
      // Without Hipposaur 4x mount, Hostile Environment Suit divisor is 2.
      expect(reopened.damageDivisor).toBe(2);

      const resaved = savePortable(reopened);
      expect(resaved.motionType).toBe('FOOT');
      expect(resaved.motiveType).toBe('Leg');
      expect(resaved.beastMount).toBeUndefined();
      expect(resaved.specializations).toBe(0);
      expect(resaved.armorKit).toBe('Environment Suit, Hostile');
    });

    it('preserves deliberate removal of catalog field guns without resurrecting them', () => {
      const source = loadCatalogDoc('field-gun-century-mhaf-wheeled-ac2.json');
      const legacyOneRemoved = buildPrePhase2PortableDoc(source, {
        editEditor: (editor) => {
          editor.fieldGuns = editor.fieldGuns.slice(0, 2);
        },
      });

      const reopenedTwo = openFromContract(legacyOneRemoved);
      expect(reopenedTwo.fieldGuns).toHaveLength(2);
      const resavedTwo = savePortable(reopenedTwo);
      expect(
        (resavedTwo.equipment ?? []).filter(
          (e) => e.location === 'FIELD_GUNS' && e.name === 'Autocannon/2',
        ),
      ).toHaveLength(2);

      const legacyAllRemoved = buildPrePhase2PortableDoc(source, {
        editEditor: (editor) => {
          editor.fieldGuns = [];
        },
      });
      const reopenedZero = openFromContract(legacyAllRemoved);
      expect(reopenedZero.fieldGuns).toHaveLength(0);
      const resavedZero = savePortable(reopenedZero);
      expect(
        (resavedZero.equipment ?? []).filter(
          (e) => e.location === 'FIELD_GUNS',
        ),
      ).toEqual([]);
    });

    it('preserves deliberate clear when legacy source already used an exact enum armorKit string', () => {
      const base = loadCatalogDoc('bandit-motorized-point-rifle.json');
      const enumSource = UnitContract.parse({
        ...base,
        armorKit: InfantryArmorKit.FLAK,
        equipment: [],
      });
      const legacyCleared = buildPrePhase2PortableDoc(enumSource, {
        editEditor: (editor) => {
          editor.armorKit = InfantryArmorKit.NONE;
          editor.damageDivisor = 1;
        },
      });
      const reopened = openFromContract(legacyCleared);
      expect(reopened.armorKit).toBe(InfantryArmorKit.NONE);
      expect(reopened.armorKitName).toBeUndefined();
    });
  });

  describe('repeated save/edit/reopen cycles stay idempotent and never resurrect deletions', () => {
    it('keeps kit, specialization, AntiMekGear, augmentations, artillery, and beast deletions cleared after upgrade', () => {
      // 1. Divisor-1 kit: legacy reopen -> resave -> reopen -> clear kit -> resave -> reopen
      const banditLegacy = buildPrePhase2PortableDoc(
        loadCatalogDoc('bandit-motorized-point-rifle.json'),
      );
      const banditPass1 = savePortable(openFromContract(banditLegacy), 'b-1');
      expect(banditPass1.armorKit).toBe('Clothing, Leather/Synthetic Hide');
      const banditPass2 = savePortable(openFromContract(banditPass1), 'b-1');
      expect(banditPass2).toEqual(banditPass1);

      const banditStore = createInfantryStore(openFromContract(banditPass2));
      banditStore.getState().setArmorKit(InfantryArmorKit.NONE);
      const banditCleared = savePortable(banditStore.getState(), 'b-2');
      const banditReopened = openFromContract(banditCleared);
      expect(banditReopened.armorKit).toBe(InfantryArmorKit.NONE);
      expect(banditReopened.armorKitName).toBeUndefined();
      expect(banditReopened.mountedInstallations).toEqual([]);

      // 2. Specialization + Sneak Suit: clear both after upgrade, keep Demolition Charge
      const commandoLegacy = buildPrePhase2PortableDoc(
        loadCatalogDoc('commando-battlefield-infiltration-units.json'),
      );
      const commandoUpgraded = savePortable(
        openFromContract(commandoLegacy),
        'c-1',
      );
      expect(commandoUpgraded.specializations).toBe(2);
      expect(commandoUpgraded.armorKit).toBe('Sneak Suit (Camo/IR/ECM)');
      const commandoStore = createInfantryStore(
        openFromContract(commandoUpgraded),
      );
      commandoStore.getState().setSpecialization(InfantrySpecialization.NONE);
      commandoStore.getState().setArmorKit(InfantryArmorKit.NONE);
      const commandoCleared = savePortable(commandoStore.getState(), 'c-2');
      const commandoReopened = openFromContract(commandoCleared);
      expect(commandoReopened.specialization).toBe(InfantrySpecialization.NONE);
      expect(commandoReopened.specializationMask).toBe(0);
      expect(commandoReopened.armorKit).toBe(InfantryArmorKit.NONE);
      expect(commandoReopened.mountedInstallations?.map((m) => m.name)).toEqual(
        ['Demolition Charge'],
      );

      // 3. AntiMekGear + Augmentations: clear both after upgrade, keep WoB kit
      const zombieLegacy = buildPrePhase2PortableDoc(
        loadCatalogDoc('manei-domini-attack-squad-tau-zombie.json'),
      );
      const zombieUpgraded = savePortable(
        openFromContract(zombieLegacy),
        'z-1',
      );
      expect(
        (zombieUpgraded.equipment ?? []).some((e) => e.name === 'AntiMekGear'),
      ).toBe(true);
      const zombieStore = createInfantryStore(openFromContract(zombieUpgraded));
      zombieStore.getState().setAntiMechTraining(false);
      zombieStore.getState().setAugmented(false);
      const zombieCleared = savePortable(zombieStore.getState(), 'z-2');
      const zombieReopened = openFromContract(zombieCleared);
      expect(zombieReopened.hasAntiMechTraining).toBe(false);
      expect(zombieReopened.isAugmented).toBe(false);
      expect(zombieReopened.prostheticEnhancements).toBeUndefined();
      expect(
        zombieReopened.mountedInstallations?.some(
          (m) => m.name === 'AntiMekGear',
        ),
      ).toBe(false);
      expect(zombieReopened.armorKitName).toBe('Word of Blake Infantry Kit');

      // 4. Non-catalog field artillery: remove CLArrowIV after upgrade -> stays gone with ammo
      const arrowLegacy = buildPrePhase2PortableDoc(
        loadCatalogDoc('clan-field-artillery-arrow-iv.json'),
      );
      const arrowUpgraded = savePortable(openFromContract(arrowLegacy), 'a-1');
      expect(
        (arrowUpgraded.equipment ?? []).some((e) => e.name === 'CLArrowIV'),
      ).toBe(true);
      const arrowStore = createInfantryStore(openFromContract(arrowUpgraded));
      const arrowRow = arrowStore
        .getState()
        .mountedInstallations?.find((m) => m.name === 'CLArrowIV');
      expect(arrowRow).toBeDefined();
      arrowStore.getState().removeMountedInstallation(arrowRow!.id);
      const arrowCleared = savePortable(arrowStore.getState(), 'a-2');
      const arrowReopened = openFromContract(arrowCleared);
      expect(arrowReopened.fieldGuns).toEqual([]);
      expect(
        arrowReopened.mountedInstallations?.filter(
          (m) => m.location === 'FIELD_GUNS',
        ),
      ).toEqual([]);

      // 5. Beast mount: remove Beast:Hipposaur after upgrade -> stays Leg with SCUBA cleared
      const hippoLegacy = buildPrePhase2PortableDoc(
        loadCatalogDoc('beast-infantry-hipposaur-auto-rifle-auto-cannon.json'),
      );
      const hippoUpgraded = savePortable(openFromContract(hippoLegacy), 'h-1');
      expect(hippoUpgraded.beastMount).toBe('Beast:Hipposaur');
      const hippoStore = createInfantryStore(openFromContract(hippoUpgraded));
      hippoStore.getState().setBeastMount(undefined);
      const hippoCleared = savePortable(hippoStore.getState(), 'h-2');
      const hippoReopened = openFromContract(hippoCleared);
      expect(hippoReopened.beastMount).toBeUndefined();
      expect(hippoReopened.motiveDeclaration).toBe('Leg');
      expect(hippoReopened.specializationMask).toBe(0);
      expect(hippoReopened.armorKitName).toBe('Environment Suit, Hostile');
    });
  });
});
