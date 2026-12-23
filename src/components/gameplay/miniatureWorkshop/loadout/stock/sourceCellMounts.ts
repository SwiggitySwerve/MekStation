/**
 * The stock Workshop's mounts for one loaded design. The unit loader keeps
 * jump jet and weapon add-on cells it cannot place as source-only cells
 * (`bvContext.sourceOnlySlots`). Draw them only where each cell is one real,
 * unambiguous installation, and never change the loaded state.
 * @spec openspec/changes/preview-equipped-miniatures/specs/unit-sprite-system/spec.md
 */
import type { ISourceOnlyCriticalSlot } from '@/services/units/unitLoaderService/criticalSlotRecognitionTypes';
import type { UnitState } from '@/unit-editor/unitState';

import {
  classifyCriticalSlotNoticeIdentity,
  CriticalSlotEntrySubkind,
} from '@/services/units/unitLoaderService/criticalSlotNoticeEffects';
import { parseCriticalSlotToken } from '@/services/units/unitLoaderService/criticalSlotToken';
import {
  LOCATION_SLOT_COUNTS,
  type MechLocation,
} from '@/types/construction/CriticalSlotAllocation';
import { EquipmentCategory } from '@/types/equipment/EquipmentCategory';
import { isSuperHeavy } from '@/utils/construction/constructionRules/tonnage';
import { getEquipmentEntry } from '@/utils/construction/equipmentBVResolver';
import {
  getJumpJetDefinition,
  JumpJetType,
} from '@/utils/construction/movementCalculations';
import { representedCriticalSlots } from '@/utils/construction/slotOperations/parts';
import { JUMP_JET_EQUIPMENT_IDS } from '@/utils/equipment/equipmentConstants';
import { getJumpJetEquipment } from '@/utils/equipment/jumpJetUtils';

import type { IMiniatureMount } from '../types';

import { loadedMounts } from './loadedMounts';

export type IStockLoadedState = Pick<UnitState, 'tonnage' | 'equipment'> &
  Partial<Pick<UnitState, 'bvContext'>>;

/** Reuse the loader's standard and improved jet aliases. Prototype jets,
 * mechanical boosters and underwater units have different placements.
 * MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587, MiscType.java:1896,1926-1930.
 */
function jetType(lookupToken: string): JumpJetType | undefined {
  const { subkind } = classifyCriticalSlotNoticeIdentity({ lookupToken });
  if (subkind === CriticalSlotEntrySubkind.STANDARD_JETS)
    return JumpJetType.STANDARD;
  if (subkind === CriticalSlotEntrySubkind.IMPROVED_JETS)
    return JumpJetType.IMPROVED;
  return undefined;
}
/** Single-cell weapon add-ons, drawn inside the body by mount style. */
const ADD_ONS = new Set(['ppc-capacitor', 'laserinsulator']);

interface ICell {
  readonly location: MechLocation;
  readonly slot: number;
  readonly lookupToken: string;
  readonly jet: JumpJetType | undefined;
}

/** Valid, front-facing, untargeted cells that no live mount occupies. A cell
 * listed twice is dropped entirely; `rejected` names its location. */
function usableCells(
  equipment: IStockLoadedState['equipment'],
  slots: readonly Pick<ISourceOnlyCriticalSlot, 'location' | 'slot' | 'text'>[],
) {
  const occupied = representedCriticalSlots(equipment);
  const seen = new Map<string, number>();
  const parsed: (ICell & { readonly key: string; readonly ok: boolean })[] = [];
  for (const raw of slots) {
    const { lookupToken, isRearMounted, isTurretMounted } =
      parseCriticalSlotToken(raw.text);
    const size = Object.prototype.hasOwnProperty.call(
      LOCATION_SLOT_COUNTS,
      raw.location,
    )
      ? LOCATION_SLOT_COUNTS[raw.location]
      : 0;
    const key = raw.location + '\0' + raw.slot;
    seen.set(key, (seen.get(key) ?? 0) + 1);
    parsed.push({
      location: raw.location,
      slot: raw.slot,
      lookupToken,
      jet: jetType(lookupToken),
      key,
      ok:
        !isRearMounted &&
        !isTurretMounted &&
        Number.isInteger(raw.slot) &&
        raw.slot >= 0 &&
        raw.slot < size &&
        !occupied.get(raw.location)?.has(raw.slot),
    });
  }
  return parsed.map((cell) => ({
    ...cell,
    ok: cell.ok && seen.get(cell.key) === 1,
  }));
}

type IUsableCell = ReturnType<typeof usableCells>[number];

/** Contiguous runs of one location's improved cells, split into pairs. Any
 * invalid cell or odd run makes the location ambiguous. */
function improvedPairs(cells: readonly IUsableCell[]): number[][] {
  if (cells.some((cell) => !cell.ok)) return [];
  const slots = cells.map((cell) => cell.slot).sort((a, b) => a - b);
  const pairs: number[][] = [];
  for (let i = 0; i < slots.length; i += 2) {
    if (slots[i + 1] !== slots[i] + 1) return [];
    pairs.push([slots[i], slots[i + 1]]);
  }
  return pairs;
}

function jetMounts(
  state: IStockLoadedState,
  cells: readonly IUsableCell[],
): IMiniatureMount[] {
  // Superheavy frames have no supported jet installation. MegaMek
  // 48fcb2f64a1b3f2d575707ce5653dad64927b587, TestMek.java:141-142,1056-1062.
  if (
    isSuperHeavy(state.tonnage) ||
    state.equipment.some((m) => JUMP_JET_EQUIPMENT_IDS.includes(m.equipmentId))
  )
    return [];
  const jets = cells.filter((cell) => cell.jet !== undefined);
  const type = jets[0]?.jet;
  if (type === undefined || jets.some((cell) => cell.jet !== type)) return [];
  const equipment = getJumpJetEquipment(state.tonnage, type);
  const perJet = getJumpJetDefinition(type)?.slotsPerJump;
  if (!equipment || equipment.criticalSlots !== perJet) return [];
  const groups: (readonly [MechLocation, number[]])[] = [];
  if (type === JumpJetType.STANDARD) {
    for (const cell of jets)
      if (cell.ok) groups.push([cell.location, [cell.slot]]);
  } else {
    const byLocation = new Map<MechLocation, IUsableCell[]>();
    for (const cell of jets)
      byLocation.set(cell.location, [
        ...(byLocation.get(cell.location) ?? []),
        cell,
      ]);
    for (const [location, located] of byLocation)
      for (const pair of improvedPairs(located)) groups.push([location, pair]);
  }
  return groups.map(([location, slots]) => ({
    instanceId: 'source:' + location + ':' + slots[0],
    equipmentId: equipment.id,
    name: equipment.name,
    category: EquipmentCategory.MOVEMENT,
    weight: equipment.weight,
    criticalSlots: equipment.criticalSlots,
    location,
    slots,
  }));
}

function addOnMounts(
  state: IStockLoadedState,
  cells: readonly IUsableCell[],
): IMiniatureMount[] {
  const live = new Set(state.equipment.map((m) => m.equipmentId.toLowerCase()));
  return cells.flatMap((cell) => {
    if (!cell.ok || cell.jet !== undefined) return [];
    const entry = getEquipmentEntry(cell.lookupToken);
    if (!entry || !ADD_ONS.has(entry.id) || live.has(entry.id)) return [];
    if (entry.criticalSlots !== 1) return [];
    return [
      {
        instanceId: 'source:' + cell.location + ':' + cell.slot,
        equipmentId: entry.id,
        name: entry.name,
        category: EquipmentCategory.MISC_EQUIPMENT,
        ...(entry.weight !== undefined ? { weight: entry.weight } : {}),
        criticalSlots: 1,
        location: cell.location,
        slots: [cell.slot],
      },
    ];
  });
}

/** Accept only the session's already authorized positions, with no unit lookup. */
export function recordedJetMounts(
  tonnage: number,
  slots: readonly {
    readonly location: MechLocation;
    readonly slotIndex: number;
    readonly name: string;
  }[],
): readonly IMiniatureMount[] {
  const cells = usableCells(
    [],
    slots.map(({ location, slotIndex, name }) => ({
      location,
      slot: slotIndex,
      text: name,
    })),
  );
  return jetMounts({ tonnage, equipment: [] }, cells);
}

/** The single owner for a loaded stock state: the loader's own mounts, then
 * jump jets and weapon add-ons that only its source cells record. */
export function stockStateMounts(
  state: IStockLoadedState,
): readonly IMiniatureMount[] {
  const cells = usableCells(
    state.equipment,
    state.bvContext?.sourceOnlySlots ?? [],
  );
  return [
    ...loadedMounts(state.equipment),
    ...jetMounts(state, cells),
    ...addOnMounts(state, cells),
  ];
}
