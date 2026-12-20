import type { UnitData } from '@/pages-modules/units/detail.types';

/**
 * Saved-design versus base comparison.
 *
 * Stock records and saved designs do not list the same facts the same way,
 * so each side is first projected through the editor's open-and-save path
 * (`designEditorProjection`). Field reading and equipment naming
 * then go through the saved-unit owner (`parseUnitFields`). The diff also
 * reads family-specific facts and preserves front and rear armor separately.
 *
 * Browser-safe and pure apart from reading the equipment catalog.
 *
 * @spec openspec/specs/unit-comparison/spec.md
 * @spec openspec/changes/complete-designer-journey/specs/unit-comparison/spec.md
 */
import {
  parseUnitFields,
  type IDetailEquipmentRow,
  type IParsedUnitFields,
} from '@/pages-modules/units/detail.parse';
import { mapMechLocation } from '@/services/units/unitLoaderService/componentMappers';

import { projectEditorSave } from './designEditorProjection';
import { recordFamily } from './recordFamily';

export interface IArmorSides {
  readonly front: number;
  readonly rear?: number;
}

export interface IComparableMount {
  /** Catalog id when recorded; otherwise the display name. */
  readonly key: string;
  readonly name: string;
  readonly location: string;
  readonly rear: boolean;
}

export interface IComparableDesign {
  readonly label: string;
  readonly unitType?: string;
  readonly tonnage?: number;
  readonly techBase?: string;
  readonly armorType?: string;
  readonly armor?: ReadonlyMap<string, IArmorSides>;
  readonly fields: IParsedUnitFields;
  /** Family-specific facts the saved-unit owner does not read. */
  readonly extra?: Readonly<Record<string, number | string | undefined>>;
  readonly mounts?: readonly IComparableMount[];
  /** False when the editor could not read this side, so it is compared as recorded. */
  readonly normalized?: boolean;
}

export interface IStatDiffRow {
  readonly label: string;
  readonly design: string | null;
  readonly base: string | null;
  /** Only numeric facts recorded on both sides have a meaningful difference. */
  readonly delta?: number;
  readonly changed: boolean;
}

export interface IArmorDiffRow {
  readonly location: string;
  readonly design: IArmorSides | null;
  readonly base: IArmorSides | null;
  /** Design total minus base total at this location. */
  readonly delta: number;
  readonly changed: boolean;
}

export interface IEquipmentDiffEntry {
  readonly name: string;
  readonly location: string;
  readonly count: number;
  /** Present only for rear-facing mounts. */
  readonly rear?: true;
}

export interface IEquipmentDiff {
  /** False when either side records no equipment list at all. */
  readonly recorded: boolean;
  readonly added: readonly IEquipmentDiffEntry[];
  readonly removed: readonly IEquipmentDiffEntry[];
  readonly unchangedCount: number;
}

export interface IDesignDiff {
  readonly stats: readonly IStatDiffRow[];
  readonly armor: readonly IArmorDiffRow[];
  readonly equipment: IEquipmentDiff;
  readonly warnings: readonly string[];
}

type Dict = Readonly<Record<string, unknown>>;

function asDict(value: unknown): Dict | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Dict)
    : undefined;
}

function finite(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value)
    ? value
    : undefined;
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value ? value : undefined;
}

/**
 * One spelling per location, the record tag every family's catalog uses
 * (`CENTER_TORSO`, `TURRET`, `NOSE`): saved 'Mechs write `Center Torso`.
 */
function placeKey(location: string, raw: Dict): string {
  const family = recordFamily(raw);
  if (family !== undefined && family !== 'battlemechs') return location;
  const mech = mapMechLocation(location);
  return mech === undefined ? location : mech.toUpperCase().replace(/ /g, '_');
}

function readArmor(raw: Dict): Map<string, IArmorSides> | undefined {
  const armor = asDict(raw.armor);
  const allocation =
    asDict(armor?.allocation) ??
    asDict(armor?.byLocation) ??
    asDict(armor?.byArc);
  if (!allocation) return undefined;
  const sides = new Map<string, IArmorSides>();
  for (const [location, value] of Object.entries(allocation)) {
    const key = placeKey(location, raw);
    const flat = finite(value);
    if (flat !== undefined) {
      sides.set(key, { front: flat });
      continue;
    }
    const split = asDict(value);
    const front = finite(split?.front);
    if (front === undefined) continue;
    const rear = finite(split?.rear);
    sides.set(key, rear === undefined ? { front } : { front, rear });
  }
  return sides;
}

function readMounts(
  raw: Dict,
  rows: readonly IDetailEquipmentRow[] | undefined,
): IComparableMount[] | undefined {
  if (!rows || !Array.isArray(raw.equipment)) return undefined;
  const entries: readonly unknown[] = raw.equipment;
  // `parseUnitFields` maps the list one to one, so row i names entry i.
  return rows.map((row, index) => {
    const entry = asDict(entries[index]);
    return {
      key: text(entry?.id) ?? text(entry?.equipmentId) ?? row.name,
      name: row.name,
      location: placeKey(row.location, raw),
      rear: entry?.isRearMounted === true,
    };
  });
}

/** Project a stock or saved serialized unit into comparable facts. */
export function toComparableDesign(
  recorded: Dict,
  label: string,
): IComparableDesign {
  const saved = projectEditorSave(recorded);
  const raw = saved ?? recorded;
  // The owner reads only `parsedData`; the record columns are not needed.
  const fields = parseUnitFields({ parsedData: raw } as unknown as UnitData);
  const movement = asDict(raw.movement);
  const family = recordFamily(raw);
  const battleArmor = family === 'battlearmor' ? raw : undefined;
  const infantry = family === 'infantry' ? raw : undefined;
  const personnelMovement = battleArmor || infantry ? movement : undefined;
  const platoon = asDict(infantry?.platoon);
  const secondary = asDict(infantry?.secondaryWeapon);
  return {
    label,
    unitType: text(raw.unitType),
    // Battle Armor saves put squad size in tonnage. Infantry can carry a
    // zero placeholder. Neither is a measurement of chassis mass.
    tonnage: battleArmor || infantry ? undefined : finite(raw.tonnage),
    techBase: text(raw.techBase),
    armorType: text(asDict(raw.armor)?.type),
    armor: readArmor(raw),
    fields,
    extra: {
      squadSize: finite((battleArmor ?? platoon)?.squadSize),
      squadCount: finite(platoon?.squadCount),
      totalTroopers: finite(platoon?.totalTroopers),
      armorPerTrooper:
        finite(battleArmor?.armorPerTrooper) ??
        finite(asDict(battleArmor?.armor)?.perTrooper),
      armorKit: text(infantry?.armorKit),
      damageDivisor: finite(infantry?.damageDivisor),
      primaryWeapon:
        text(infantry?.primaryWeapon) ??
        text(asDict(infantry?.primaryWeapon)?.name),
      secondaryWeapon: text(secondary?.name),
      secondaryPerSquad: finite(secondary?.count),
      groundMP: finite(personnelMovement?.groundMP),
      umuMP: finite(personnelMovement?.umuMP),
      cruiseMP: finite(movement?.cruiseMP),
      flankMP: finite(movement?.flankMP),
      safeThrust: finite(movement?.safeThrust),
      maxThrust: finite(movement?.maxThrust),
      fuel: finite(raw.fuel),
      structuralIntegrity: finite(raw.structuralIntegrity),
      motionType: text(raw.motionType),
    },
    mounts: readMounts(raw, fields.equipment),
    normalized: saved !== undefined,
  };
}

function sidesTotal(sides: IArmorSides | null | undefined): number {
  return sides ? sides.front + (sides.rear ?? 0) : 0;
}

function armorTotal(design: IComparableDesign): number | undefined {
  if (!design.armor) return design.fields.totalArmor;
  let total = 0;
  for (const sides of design.armor.values()) total += sidesTotal(sides);
  return total;
}

function words(value: string | undefined): string | undefined {
  return value?.replace(/_/g, ' ');
}

type StatValue = number | string | undefined;

function formatStat(value: StatValue, suffix: string): string | null {
  return value === undefined ? null : String(value) + suffix;
}

const STATS: ReadonlyArray<
  readonly [string, (design: IComparableDesign) => StatValue, string?]
> = [
  ['Tonnage', (d) => d.tonnage, 't'],
  ['Unit Type', (d) => d.unitType],
  ['Tech Base', (d) => words(d.techBase)],
  ['Squad Size', (d) => d.extra?.squadSize],
  ['Squad Count', (d) => d.extra?.squadCount],
  ['Total Troopers', (d) => d.extra?.totalTroopers],
  ['Motion Type', (d) => words(text(d.extra?.motionType))],
  [
    'Engine',
    (d) => {
      const { type, rating } = d.fields.engine ?? {};
      return type === undefined && rating === undefined
        ? undefined
        : [words(type), rating].filter((part) => part !== undefined).join(' ');
    },
  ],
  ['Structure', (d) => words(d.fields.structure?.type)],
  ['Structural Integrity', (d) => d.extra?.structuralIntegrity],
  ['Ground MP', (d) => d.extra?.groundMP],
  ['UMU MP', (d) => d.extra?.umuMP],
  ['Walk MP', (d) => d.fields.movement?.walkMP],
  ['Run MP', (d) => d.fields.movement?.runMP],
  ['Cruise MP', (d) => d.extra?.cruiseMP],
  ['Flank MP', (d) => d.extra?.flankMP],
  ['Jump MP', (d) => d.fields.movement?.jumpMP],
  ['Safe Thrust', (d) => d.extra?.safeThrust],
  ['Max Thrust', (d) => d.extra?.maxThrust],
  ['Fuel', (d) => d.extra?.fuel],
  [
    'Heat Sinks',
    (d) => {
      const { total, type } = d.fields.heatSinks ?? {};
      return total === undefined
        ? undefined
        : [total, words(type)].filter((part) => part !== undefined).join(' ');
    },
  ],
  ['Armor Type', (d) => words(d.armorType)],
  ['Armor per Trooper', (d) => d.extra?.armorPerTrooper, ' pts'],
  ['Armor Kit', (d) => d.extra?.armorKit],
  ['Damage Divisor', (d) => d.extra?.damageDivisor],
  ['Total Armor', armorTotal, ' pts'],
  ['Primary Weapon', (d) => d.extra?.primaryWeapon],
  ['Secondary Weapon', (d) => d.extra?.secondaryWeapon],
  ['Secondary per Squad', (d) => d.extra?.secondaryPerSquad],
];

function diffArmor(
  design: IComparableDesign,
  base: IComparableDesign,
): IArmorDiffRow[] {
  const locations = [
    ...new Set([
      ...(design.armor?.keys() ?? []),
      ...(base.armor?.keys() ?? []),
    ]),
  ];
  return locations.flatMap((location) => {
    const mine = design.armor?.get(location) ?? null;
    const theirs = base.armor?.get(location) ?? null;
    // A saved 'Mech writes every configuration's locations; zero on both
    // sides is a location neither design armors, not a change.
    if (sidesTotal(mine) === 0 && sidesTotal(theirs) === 0) return [];
    return [
      {
        location,
        design: mine,
        base: theirs,
        delta: sidesTotal(mine) - sidesTotal(theirs),
        changed:
          (mine?.front ?? 0) !== (theirs?.front ?? 0) ||
          (mine?.rear ?? 0) !== (theirs?.rear ?? 0),
      },
    ];
  });
}

function countMounts(
  mounts: readonly IComparableMount[],
): Map<string, IEquipmentDiffEntry> {
  const counts = new Map<string, IEquipmentDiffEntry>();
  for (const { key, name, location, rear } of mounts) {
    const id = [key, location, rear ? 'rear' : ''].join('\u0000');
    const prior = counts.get(id);
    counts.set(id, {
      name,
      location,
      count: (prior?.count ?? 0) + 1,
      ...(rear ? { rear: true as const } : {}),
    });
  }
  return counts;
}

function diffEquipment(
  design: IComparableDesign,
  base: IComparableDesign,
): IEquipmentDiff {
  const mine = design.mounts;
  const theirs = base.mounts;
  if (!mine || !theirs) {
    return { recorded: false, added: [], removed: [], unchangedCount: 0 };
  }
  const mineCounts = countMounts(mine);
  const theirCounts = countMounts(theirs);
  const surplus = (
    from: Map<string, IEquipmentDiffEntry>,
    against: Map<string, IEquipmentDiffEntry>,
  ) =>
    [...from.entries()]
      .map(([key, entry]) => ({
        ...entry,
        count: entry.count - (against.get(key)?.count ?? 0),
      }))
      .filter((entry) => entry.count > 0);
  let unchangedCount = 0;
  for (const [key, entry] of mineCounts) {
    unchangedCount += Math.min(entry.count, theirCounts.get(key)?.count ?? 0);
  }
  return {
    recorded: true,
    added: surplus(mineCounts, theirCounts),
    removed: surplus(theirCounts, mineCounts),
    unchangedCount,
  };
}

export function diffDesigns(
  design: IComparableDesign,
  base: IComparableDesign,
): IDesignDiff {
  const stats = STATS.flatMap(([label, read, suffix = '']) => {
    const mine = read(design);
    const theirs = read(base);
    // A fact neither family records (cruise MP on a 'Mech) is not a row.
    if (mine === undefined && theirs === undefined) return [];
    return [
      {
        label,
        design: formatStat(mine, suffix),
        base: formatStat(theirs, suffix),
        changed: mine !== theirs,
        ...(typeof mine === 'number' && typeof theirs === 'number'
          ? { delta: mine - theirs }
          : {}),
      },
    ];
  });
  const warnings =
    design.unitType && base.unitType && design.unitType !== base.unitType
      ? [
          `${design.unitType} vs ${base.unitType}. Some fields differ by unit type.`,
        ]
      : [];
  const unread = [design, base].filter((side) => side.normalized === false);
  if (unread.length > 0) {
    warnings.push(
      `${unread.map((side) => side.label).join(' and ')} couldn’t open in the editor. Comparing raw records may flag equipment name differences.`,
    );
  }
  return {
    stats,
    armor: diffArmor(design, base),
    equipment: diffEquipment(design, base),
    warnings,
  };
}
