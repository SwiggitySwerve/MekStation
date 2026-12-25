/**
 * Read-back checks for saved-design downloads: what MekStation makes of a
 * written MTF or BLK file, compared with the saved design it came from.
 *
 * - Mounts compare one-for-one by item, location, rear facing and slots
 *   (slots only where the family has them; BLK files carry none). Battle Armor
 *   mounts also compare by trooper and AP flag. Item names compare by letters
 *   and digits only, since catalog ids and BLK names spell one item
 *   differently.
 * - Every other top-level editor setting compares after dropping library
 *   bookkeeping, so a fact the writer leaves out the same way every time
 *   still shows, even when the file rewrites identically.
 * - Writing the imported design again must give the same text.
 */

import type { IEquipmentSlotAllocation } from '@/types/equipment/MountedEquipment';
import type {
  IBattleArmor,
  IBattleArmorMountedEquipment,
} from '@/types/unit/PersonnelInterfaces';
import type { BattleArmorState } from '@/unit-editor/battleArmorState';
import type { InfantryState } from '@/unit-editor/infantryState';

import { exportedItemName } from '@/services/conversion/exportedItemName';
import { BattleArmorLocation } from '@/types/construction/UnitLocation';
import { standardArmorTechLevel } from '@/types/formats/ArmorTechSide';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import {
  resolveBattleArmorArmorSelection,
  resolveBattleArmorSourceArmorTech,
} from '@/utils/construction/battlearmor/armorSelection';
import { unmountedManipulators } from '@/utils/construction/battlearmor/manipulators';
import { battleArmorEquipmentBlock } from '@/utils/construction/battlearmor/sourceEquipment';
import { findCatalogInfantryWeapon } from '@/utils/construction/infantry/catalogInfantryWeapon';
import { fieldGunAmmoLines } from '@/utils/construction/infantry/fieldGuns';
import {
  resolveEffectiveInfantryMotion,
  resolveEffectiveSpecializationMask,
} from '@/utils/construction/infantry/infantryMotionFacts';
import { infantryEditedEquipment } from '@/utils/construction/infantry/infantrySourceMounts';
import { findInfantryWeapon } from '@/utils/construction/infantry/infantryWeaponResolver';
import { getInfantryKitDivisor } from '@/utils/construction/infantry/nativeArmorKits';
import {
  ammunitionIdOfMegaMekName,
  equipmentIdOfMegaMekName,
} from '@/utils/construction/megaMekNames';
import { getSlotParts } from '@/utils/construction/slotOperations/parts';
import { itemAt } from '@/utils/indexed';

/** How many differences one caveat lists before counting the rest. */
const MAX_LISTED = 6;

/** One write: its text, or why the writer refused. */
export interface IWritten {
  readonly content?: string;
  readonly errors: readonly string[];
}

/** Catalog ids and BLK names spell one item differently ("lrm-20", "LRM 20"). */
function spelling(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, '');
}

/** A fighter keeps the file's text as the item id, so "ISLRM20" is "lrm-20". */
function itemSpelling(id: string): string {
  return spelling(
    equipmentIdOfMegaMekName(id) ?? ammunitionIdOfMegaMekName(id) ?? id,
  );
}

interface IPlacement {
  /** Compared one-for-one; the item part is spelling-insensitive. */
  readonly key: string;
  /** Shown in caveats, with the item as the state spells it. */
  readonly label: string;
}

export function hasMountList(state: object): boolean {
  return 'equipment' in state && Array.isArray(state.equipment);
}

/** Keep slotless gear and individual troopers distinct from the shared block. */
function battleArmorPlace(mount: IBattleArmorMountedEquipment): string {
  const block = battleArmorEquipmentBlock(mount.unitLocation);
  const ap = mount.isAPMount === true ? ' (AP mount)' : '';
  if (block?.kind === 'trooper') return ` (Trooper ${block.index})${ap}`;
  if (block?.kind === 'slotless') return ` (slotless)${ap}`;
  return ap;
}

function slotLabel(slots: readonly number[]): string {
  return ` slots ${[...slots].sort((a, b) => a - b).join(',')}`;
}

/** Keep each split or spreadable mount together even when parts are reordered. */
function additionalCells(mount: IEquipmentSlotAllocation): string {
  return getSlotParts(mount)
    .slice(mount.location ? 1 : 0)
    .map((part) => ` in ${part.location}${slotLabel(part.slots)}`)
    .sort()
    .join('');
}

/** A new suit's manipulators, which the file mounts, as mounts. */
function armSettings(state: object): object[] {
  const suit = state as IBattleArmor & {
    equipment: readonly IBattleArmorMountedEquipment[];
  };
  return unmountedManipulators(suit, suit.equipment).map(({ line }) => {
    const [equipmentId, arm] = line.split(':');
    return {
      equipmentId,
      location:
        arm === 'LA'
          ? BattleArmorLocation.LEFT_ARM
          : BattleArmorLocation.RIGHT_ARM,
    };
  });
}

/**
 * Where each mount sits: item, location, rear facing and slots when the family
 * has them; Battle Armor adds the trooper and AP flag.
 */
function placementsOf(state: object): IPlacement[] {
  const equipment = 'equipment' in state ? state.equipment : undefined;
  const items: readonly unknown[] = Array.isArray(equipment) ? equipment : [];
  const battleArmor =
    'unitType' in state && state.unitType === UnitType.BATTLE_ARMOR;
  return [...items, ...(battleArmor ? armSettings(state) : [])].flatMap(
    (item) => {
      if (!item || typeof item !== 'object') return [];
      const { equipmentId, location, slots, isRearMounted } = item as {
        equipmentId?: unknown;
        location?: unknown;
        slots?: unknown;
        isRearMounted?: unknown;
      };
      if (typeof equipmentId !== 'string') return [];
      const where =
        typeof location === 'string' && location ? ` in ${location}` : '';
      const rear = isRearMounted === true ? ' (rear)' : '';
      const cells = Array.isArray(slots) ? slotLabel(slots) : '';
      const extra = additionalCells(item as IEquipmentSlotAllocation);
      const suit = battleArmor
        ? battleArmorPlace(item as IBattleArmorMountedEquipment)
        : '';
      const place = `${where}${rear}${cells}${extra}${suit}`;
      return [
        {
          key: `${itemSpelling(equipmentId)}${place}`,
          label: `${equipmentId}${place}`,
        },
      ];
    },
  );
}

/** Multiset difference: entries of `from` not matched one-for-one in `other`. */
function unmatched(from: readonly IPlacement[], other: readonly IPlacement[]) {
  const pool = new Map<string, number>();
  for (const entry of other)
    pool.set(entry.key, (pool.get(entry.key) ?? 0) + 1);
  return from.filter((entry) => {
    const left = pool.get(entry.key) ?? 0;
    if (left === 0) return true;
    pool.set(entry.key, left - 1);
    return false;
  });
}

export function listed(entries: readonly string[]): string {
  const shown = entries.slice(0, MAX_LISTED).join('; ');
  const rest = entries.length - MAX_LISTED;
  return rest > 0 ? `${shown}; and ${rest} more` : shown;
}

export function placementCaveats(saved: object, readBack: object): string[] {
  const before = placementsOf(saved);
  const after = placementsOf(readBack);
  const lost = unmatched(before, after).map((entry) => entry.label);
  const gained = unmatched(after, before).map((entry) => entry.label);
  return [
    ...(lost.length > 0
      ? [`Equipment the file does not place as saved: ${listed(lost)}.`]
      : []),
    ...(gained.length > 0
      ? [
          `Equipment placed differently when the file is read: ${listed(gained)}.`,
        ]
      : []),
  ];
}

/**
 * Keys that hold library bookkeeping, generated ids or source records rather
 * than construction; `equipment` is compared mount by mount instead.
 */
const NOT_SETTINGS = new Set([
  'id',
  'instanceId',
  'assignmentId',
  'sourceRow',
  'createdAt',
  'lastModifiedAt',
  'librarySave',
  'librarySource',
  'sourceDefinition',
  'sourceIdentity',
  'sourcePublication',
  'blkSource',
  'bvContext',
  'selectionMemory',
]);

function isUnset(value: unknown): boolean {
  return (
    value === undefined ||
    value === null ||
    value === false ||
    value === '' ||
    typeof value === 'function' ||
    (Array.isArray(value) && value.length === 0) ||
    (typeof value === 'object' &&
      value !== null &&
      !Array.isArray(value) &&
      Object.keys(value).length === 0)
  );
}

/**
 * A setting as compared: bookkeeping dropped, unset flags and empty values
 * treated as absent, keys sorted, and item ids (`…Id`) spelling-insensitive.
 */
function comparable(value: unknown, key = ''): unknown {
  if (isUnset(value)) return undefined;
  if (typeof value === 'string')
    return key.endsWith('Id') ? spelling(value) : value;
  if (Array.isArray(value))
    return value.map((item) => comparable(item) ?? null);
  if (typeof value !== 'object' || value === null) return value;
  const record = value as Record<string, unknown>;
  const entries = Object.keys(record)
    .sort()
    .flatMap((name): [string, unknown][] => {
      if (NOT_SETTINGS.has(name)) return [];
      const item = comparable(record[name], name);
      return item === undefined ? [] : [[name, item]];
    });
  return entries.length === 0 ? undefined : Object.fromEntries(entries);
}

/**
 * A worn infantry kit is a TROOPERS row in the save and `armorKit` after a BLK
 * read; the writer emits one or the other (BlkExportInfantry), and `armorKit`
 * is compared as its own setting.
 */
function isKitRow(row: unknown): boolean {
  if (!row || typeof row !== 'object') return false;
  const { location, name } = row as { location?: unknown; name?: unknown };
  if (location !== 'TROOPERS' || typeof name !== 'string') return false;
  try {
    return getInfantryKitDivisor(name) !== undefined;
  } catch {
    return false;
  }
}

/** Settings MekStation holds in two places, projected to the shared part. */
const SETTING_PROJECTIONS: Readonly<
  Record<string, (value: unknown) => unknown>
> = {
  mountedInstallations: (rows) =>
    Array.isArray(rows) ? rows.filter((row) => !isKitRow(row)) : rows,
};

/** Where two compared settings first part ways, as a dotted path. */
function firstDifference(
  was: unknown,
  is: unknown,
  path: readonly string[] = [],
): readonly string[] | undefined {
  if (JSON.stringify(was) === JSON.stringify(is)) return undefined;
  if (
    was &&
    is &&
    typeof was === 'object' &&
    typeof is === 'object' &&
    Array.isArray(was) === Array.isArray(is)
  ) {
    const before = was as Record<string, unknown>;
    const after = is as Record<string, unknown>;
    for (const key of new Set([
      ...Object.keys(before),
      ...Object.keys(after),
    ])) {
      const found = firstDifference(before[key], after[key], [...path, key]);
      if (found) return found;
    }
  }
  return path;
}

/** "hasAPMount" → "has AP mount". */
function settingLabel(name: string): string {
  return name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .split(' ')
    .map((word) => (/^[A-Z][a-z]/.test(word) ? word.toLowerCase() : word))
    .join(' ');
}

function shownValue(value: unknown): string | undefined {
  if (value === undefined || value === null || value === '') return 'not set';
  if (typeof value === 'string')
    return JSON.stringify(value.length > 40 ? `${value.slice(0, 40)}…` : value);
  if (typeof value === 'number' || typeof value === 'boolean')
    return String(value);
  return undefined;
}

/**
 * A platoon with its weapons by catalog name, as the editor has labels of its
 * own, and with the facts a new one leaves to its other settings.
 */
function asWrittenPlatoon(platoon: InfantryState): Record<string, unknown> {
  const motion = resolveEffectiveInfantryMotion(platoon);
  const motive = motion.ok ? motion.motiveType : '';
  const named = (name?: string, id?: string) => {
    const weapon = findInfantryWeapon({ id, name });
    return (
      findCatalogInfantryWeapon(weapon?.editor?.catalogId ?? weapon?.id)
        ?.name ?? name
    );
  };
  const { mountedInstallations, fieldGuns } = platoon;
  return {
    ...platoon,
    fieldGuns: fieldGuns.map((gun) => ({ ...gun, ammoRounds: undefined })),
    mountedInstallations: [
      ...(mountedInstallations ?? []).filter(
        (row) => row.location !== 'FIELD_GUNS',
      ),
      // The rounds shown on an added gun are bins in the file.
      ...infantryEditedEquipment({ mountedInstallations }, fieldGuns).flatMap(
        ({ id, name = id, location }) =>
          location === 'FIELD_GUNS' ? [exportedItemName(id, name)] : [],
      ),
      ...fieldGunAmmoLines(fieldGuns),
    ],
    primaryWeapon: named(platoon.primaryWeapon, platoon.primaryWeaponId),
    primaryWeaponId: undefined,
    secondaryWeapon:
      platoon.secondaryWeapon &&
      named(platoon.secondaryWeapon, platoon.secondaryWeaponId),
    secondaryWeaponId: undefined,
    motiveDeclaration: platoon.motiveDeclaration ?? motive,
    specializationMask:
      platoon.specializationMask ??
      resolveEffectiveSpecializationMask(
        platoon.specialization,
        0,
        motive,
        false,
      ),
    customArmorDamageDivisor: platoon.customArmorDamageDivisor ?? 1,
    umuMP: platoon.umuMP ?? 0,
  };
}

/** The settings as the file has to name them, where a draft does not. */
function asWritten(state: object): Record<string, unknown> {
  const type = 'unitType' in state ? state.unitType : undefined;
  if (type === UnitType.INFANTRY)
    return asWrittenPlatoon(state as InfantryState);
  if (type !== UnitType.BATTLE_ARMOR) return { ...state };
  const suit = state as BattleArmorState;
  const { armorTypeCode, armorEdited } = resolveBattleArmorArmorSelection(suit);
  return {
    ...suit,
    armorType: armorTypeCode,
    sourceArmorTech:
      resolveBattleArmorSourceArmorTech(suit, armorEdited) ??
      standardArmorTechLevel(suit.chassisTechBase ?? suit.techBase),
  };
}

export function settingCaveats(saved: object, readBack: object): string[] {
  const before = asWritten(saved);
  const after = asWritten(readBack);
  const names = [...new Set([...Object.keys(before), ...Object.keys(after)])];
  const changed = names.flatMap((name) => {
    if (name === 'equipment' || NOT_SETTINGS.has(name)) return [];
    const project = SETTING_PROJECTIONS[name] ?? ((value: unknown) => value);
    const was = comparable(project(before[name]), name);
    const is = comparable(project(after[name]), name);
    const path = firstDifference(was, is);
    if (!path) return [];
    const label = settingLabel(name);
    const savedText = shownValue(before[name]);
    const fileText = shownValue(after[name]);
    if (savedText !== undefined && fileText !== undefined)
      return [`${label} is ${savedText} in the save, ${fileText} in the file`];
    return [
      path.length > 0
        ? `${label} differs at ${path.join('.')}`
        : `${label} differs`,
    ];
  });
  return changed.length === 0
    ? []
    : [`Saved settings that read back differently: ${listed(changed)}.`];
}

/**
 * Lines that differ between two writes, by longest common subsequence. A line
 * lost in one place and gained in another has moved.
 */
function lineChanges(first: string, second: string): string[] {
  const a = first.split('\n');
  const b = second.split('\n');
  const common: number[][] = Array.from({ length: a.length + 1 }, () =>
    new Array<number>(b.length + 1).fill(0),
  );
  /** The common-line count of `a` from line i and `b` from line j. */
  const cell = (i: number, j: number) => itemAt(itemAt(common, i), j);
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      itemAt(common, i)[j] =
        a[i] === b[j]
          ? cell(i + 1, j + 1) + 1
          : Math.max(cell(i + 1, j), cell(i, j + 1));
  const lost: string[] = [];
  const gained: string[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      i++;
      j++;
    } else if (
      j < b.length &&
      (i === a.length || cell(i, j + 1) >= cell(i + 1, j))
    ) {
      if (itemAt(b, j).trim()) gained.push(itemAt(b, j).trim());
      j++;
    } else {
      if (itemAt(a, i).trim()) lost.push(itemAt(a, i).trim());
      i++;
    }
  }
  const changes = lost.map((line) => {
    const at = gained.indexOf(line);
    if (at < 0) return `loses "${line}"`;
    gained.splice(at, 1);
    return `moves "${line}"`;
  });
  return [...changes, ...gained.map((line) => `gains "${line}"`)];
}

export function rewriteCaveats(content: string, rewritten: IWritten): string[] {
  if (rewritten.content === undefined || rewritten.errors.length > 0)
    return [
      `The file imports, but MekStation could not write the imported copy again to compare: ${rewritten.errors.join('; ')}`,
    ];
  const changes = lineChanges(content, rewritten.content);
  return changes.length === 0
    ? []
    : [`Writing the imported file again ${listed(changes)}.`];
}
