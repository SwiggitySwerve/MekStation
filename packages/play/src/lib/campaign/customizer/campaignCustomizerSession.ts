import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';
import type { RulesLevel } from '@/types/enums/RulesLevel';
import type { IMountedEquipmentInstance } from '@/types/equipment/MountedEquipment';
import type { UnitState } from '@/unit-editor/unitState';
import type { MechBuildConfig } from '@/utils/construction/constructionRules/types';

import { campaignJsonEquals } from '@/lib/campaign/delivery/foldCampaignGrantDelivery';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration } from '@/types/construction/MechConfigurationSystem';
import { TechBase } from '@/types/enums/TechBase';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import {
  armorResultToAllocation,
  createDefaultUnitState,
} from '@/unit-editor/unitState';
import {
  calculateArmorWeight,
  calculateOptimalArmorAllocation,
} from '@/utils/construction/armorCalculations';
import {
  calculateIntegralHeatSinks,
  calculateWalkMP,
} from '@/utils/construction/engineCalculations';
import { filterOutArmorSlots } from '@/utils/equipment/armorSlotUtils';
import { filterOutEnhancementEquipment } from '@/utils/equipment/enhancementEquipmentUtils';
import {
  filterOutHeatSinks,
  resizeHeatSinkEquipment,
} from '@/utils/equipment/heatSinkEquipmentUtils';
import { filterOutInternalStructure } from '@/utils/equipment/internalStructureSlotUtils';
import {
  filterOutJumpJets,
  resizeJumpJetEquipment,
} from '@/utils/equipment/jumpJetUtils';
import { projectMechBuildConfig } from '@/utils/validation/mechValidationProjection';

import { refitWork, type IRefitWork } from '../refit/refitWork';

export interface BuildCampaignEditorUnitStateParams {
  readonly editorUnitId: string;
  readonly unit: IRosterUnitProjection;
  readonly currentConfiguration: MechBuildConfig;
  readonly rulesLevel: RulesLevel;
}

function walkMpFrom(config: MechBuildConfig): number {
  if (config.tonnage <= 0) return 4;
  return Math.max(
    1,
    calculateWalkMP(config.engineRating, config.tonnage, config.cockpitType),
  );
}

function buildArmorAllocation(
  config: MechBuildConfig,
): UnitState['armorAllocation'] {
  return armorResultToAllocation(
    calculateOptimalArmorAllocation(
      config.totalArmorPoints,
      config.tonnage,
      config.configuration,
    ),
  );
}

export function buildCampaignEditorUnitState({
  currentConfiguration,
  editorUnitId,
  rulesLevel,
  unit,
}: BuildCampaignEditorUnitStateParams): UnitState {
  const defaultState = createDefaultUnitState({
    id: editorUnitId,
    name: unit.unitName,
    tonnage: currentConfiguration.tonnage,
    techBase: TechBase.INNER_SPHERE,
    walkMP: walkMpFrom(currentConfiguration),
  });

  return {
    ...defaultState,
    name: unit.unitName,
    chassis: unit.unitName,
    model: unit.chassisVariant,
    rulesLevel,
    unitType: UnitType.BATTLEMECH,
    tonnage: currentConfiguration.tonnage,
    configuration:
      currentConfiguration.configuration ?? defaultState.configuration,
    frankenStructure: currentConfiguration.frankenStructure,
    engineRating: currentConfiguration.engineRating,
    engineType: currentConfiguration.engineType,
    gyroType: currentConfiguration.gyroType,
    internalStructureType: currentConfiguration.internalStructureType,
    armorType: currentConfiguration.armorType,
    armorTonnage: calculateArmorWeight(
      currentConfiguration.totalArmorPoints,
      currentConfiguration.armorType,
    ),
    armorAllocation: buildArmorAllocation(currentConfiguration),
    cockpitType: currentConfiguration.cockpitType,
    heatSinkType: currentConfiguration.heatSinkType,
    heatSinkCount: currentConfiguration.totalHeatSinks,
    jumpMP: currentConfiguration.jumpMP,
    jumpJetType: currentConfiguration.jumpJetType ?? defaultState.jumpJetType,
    lamType: currentConfiguration.lamType,
    isModified: false,
    lastModifiedAt: Date.now(),
  };
}

export function extractMechBuildConfigFromUnitState(
  state: Parameters<typeof projectMechBuildConfig>[0],
): MechBuildConfig {
  return projectMechBuildConfig(state);
}

/** Build fields that differ between two refit configurations. */
export function countRefitConfigurationChanges(
  current: MechBuildConfig,
  target: MechBuildConfig,
): number {
  const keys = Object.keys({ ...current, ...target }) as Array<
    keyof MechBuildConfig
  >;
  // Legacy saves omit the Biped default; that alone is not a refit edit.
  const valueFor = (config: MechBuildConfig, key: keyof MechBuildConfig) =>
    key === 'configuration'
      ? (config.configuration ?? MechConfiguration.BIPED)
      : config[key];
  return keys.filter(
    (key) => !campaignJsonEquals(valueFor(current, key), valueFor(target, key)),
  ).length;
}

/** The parts of a design that the build configuration does not hold. */
export type RefitLoadout = Pick<
  UnitState,
  'equipment' | 'armorAllocation' | 'enhancement' | 'armActuators' | 'quirks'
>;

export interface IRefitChanges {
  /**
   * Build fields that differ, plus items added, removed or moved, plus one
   * each when armor moved between locations, an arm lost or got an actuator,
   * and quirks changed.
   */
  readonly count: number;
  /** Items the edit left without a place, named once for each item. */
  readonly unplaced: readonly string[];
}

/**
 * Items a build choice installs, and reinstalls under new ids with no place
 * when it changes (`useUnitStructureStore.helpers.ts`).
 */
function isBuildItem(item: IMountedEquipmentInstance): boolean {
  return [
    filterOutHeatSinks,
    filterOutJumpJets,
    filterOutInternalStructure,
    filterOutArmorSlots,
    filterOutEnhancementEquipment,
  ].some((filterOut) => filterOut([item]).length === 0);
}

/** What an item is and where it sits; never its editor id or list position. */
function mountSignature(
  item: IMountedEquipmentInstance,
  all: readonly IMountedEquipmentInstance[],
): string {
  const cells = (location?: string, slots: readonly number[] = []) => [
    location ?? null,
    [...slots].sort((a, b) => a - b),
  ];
  const ammo = all.find((other) => other.instanceId === item.linkedAmmoId);
  return JSON.stringify([
    item.equipmentId,
    cells(item.location, item.slots),
    item.splitSlots && cells(item.splitSlots.location, item.splitSlots.slots),
    (item.spreadSlots ?? [])
      .map((part) => JSON.stringify(cells(part.location, part.slots)))
      .sort(),
    item.isRearMounted,
    ammo && [ammo.equipmentId, ammo.location ?? null],
  ]);
}

/** The entries of one list that have no partner left in the other. */
function withoutPartner<T>(
  items: readonly T[],
  others: readonly T[],
  keyOf: (item: T) => string,
): readonly T[] {
  const spare = new Map<string, number>();
  for (const other of others)
    spare.set(keyOf(other), (spare.get(keyOf(other)) ?? 0) + 1);
  return items.filter((item) => {
    const left = spare.get(keyOf(item)) ?? 0;
    spare.set(keyOf(item), left - 1);
    return left <= 0;
  });
}

/**
 * What a refit changed: the one answer for the shown count, the Save button
 * and the check on save. `refitWork.ts` says what work the changes take.
 *
 * While a build field differs, the items that field installs are left out:
 * the store reinstalls them, and the field already counts that work. Armor
 * per location counts only while the armor total is unchanged, for the same
 * reason. `opened` is the design the editor started from; a unit with no
 * design has none, so only its build fields are compared.
 */
export function describeRefitChanges(
  current: MechBuildConfig,
  target: MechBuildConfig,
  opened: RefitLoadout | null,
  edited: RefitLoadout,
): IRefitChanges {
  const fields = countRefitConfigurationChanges(current, target);
  if (!opened) return { count: fields, unplaced: [] };

  const compared = ({ equipment }: RefitLoadout) =>
    fields === 0 ? equipment : equipment.filter((item) => !isBuildItem(item));
  const before = compared(opened);
  const after = compared(edited);
  const gone = withoutPartner(before, after, (item) =>
    mountSignature(item, opened.equipment),
  );
  const fitted = withoutPartner(after, before, (item) =>
    mountSignature(item, edited.equipment),
  );
  // A swap or a move is one item gone and one fitted: count it once.
  const items = Math.max(gone.length, fitted.length);
  // The enhancement is a choice the build configuration leaves out. Its items
  // count it already, unless they were left out above.
  const enhancement = opened.enhancement === edited.enhancement ? 0 : 1;
  const places = new Set([
    ...Object.keys(opened.armorAllocation),
    ...Object.keys(edited.armorAllocation),
  ]) as Set<keyof RefitLoadout['armorAllocation']>;
  const armorMoved =
    current.totalArmorPoints === target.totalArmorPoints &&
    Array.from(places).some(
      (place) =>
        (opened.armorAllocation[place] ?? 0) !==
        (edited.armorAllocation[place] ?? 0),
    );
  const arms = [MechLocation.LEFT_ARM, MechLocation.RIGHT_ARM] as const;
  const arm = ({ armActuators }: RefitLoadout, place: (typeof arms)[number]) =>
    armActuators?.[place] ?? { lowerArm: true, hand: true };
  const armsChanged = arms.some(
    (place) => !campaignJsonEquals(arm(opened, place), arm(edited, place)),
  );
  const quirks = ({ quirks: ids = [], equipment }: RefitLoadout) =>
    [
      ...ids,
      ...equipment.flatMap(
        ({ weaponQuirks }) =>
          weaponQuirks?.ids.map((id) => `${weaponQuirks.weapon}:${id}`) ?? [],
      ),
    ]
      .sort()
      .join();
  const quirksChanged = quirks(opened) !== quirks(edited);
  const loadout =
    (fields === 0 ? Math.max(items, enhancement) : items + enhancement) +
    [armorMoved, armsChanged, quirksChanged].filter(Boolean).length;

  // MegaMek TestMek.java:537-543: a unit with equipment left unplaced is illegal.
  const unplacedIn = (equipment: RefitLoadout['equipment']) =>
    equipment.filter((item) => !item.location);
  const unplaced = withoutPartner(
    unplacedIn(edited.equipment),
    unplacedIn(opened.equipment),
    (item) => item.equipmentId,
  ).map((item) => item.name);

  return { count: fields + loadout, unplaced };
}

/**
 * The work of a refit in the editor. A unit with no design of its own is
 * compared with the plain unit the editor built for it, whose heat sinks and
 * jump jets have no place in either.
 */
export function campaignRefitWork(
  opened: UnitState | null,
  plain: BuildCampaignEditorUnitStateParams,
  edited: UnitState,
): IRefitWork {
  if (opened) return refitWork(opened, edited);
  const fitted = (state: UnitState): UnitState => ({
    ...state,
    equipment: resizeJumpJetEquipment(
      resizeHeatSinkEquipment(
        state.equipment,
        state.heatSinkType,
        Math.max(
          0,
          state.heatSinkCount -
            calculateIntegralHeatSinks(state.engineRating, state.engineType),
        ),
      ),
      state.tonnage,
      state.jumpMP,
      state.jumpJetType,
    ),
  });
  return refitWork(fitted(buildCampaignEditorUnitState(plain)), fitted(edited));
}

export function campaignEditorSessionKey(
  campaignId: string,
  unitId: string,
  editorUnitId: string,
): string {
  return `${campaignId}:${unitId}:${editorUnitId}`;
}
