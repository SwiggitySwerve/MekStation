/**
 * Finds the catalog unit of a force generator model and reads from it the
 * facts ModelRecord takes from a unit (ModelRecord.analyzeModel).
 */
import type { IRatModel } from './rat-generator';

export interface ICatalogUnit {
  readonly id: string;
  readonly chassis: string;
  readonly model: string;
  readonly tonnage: number;
  readonly techBase: string;
  readonly year: number;
  readonly path: string;
}

interface IUnitFile {
  readonly unitType?: string;
  readonly engine: { readonly type: string };
  readonly gyro?: { readonly type: string };
  /** The next three are a 'Mech's. */
  readonly cockpit?: string;
  readonly structure?: { readonly type: string };
  readonly armor: { readonly type: string };
  readonly heatSinks?: { readonly type: string };
  /** The next two are a vehicle's. */
  readonly motionType?: string;
  readonly movement?: { readonly cruiseMP?: number };
  readonly equipment: readonly { readonly id: string }[];
  readonly componentTechBases?: { readonly chassis?: string };
}

/**
 * Star League or later technology (ModelRecord.unitHasLosTech and the
 * equipment not to be had in 3000): an advanced part of the chassis, double
 * heat sinks, or equipment our catalog does not rate introductory.
 */
function hasAdvancedTech(
  unit: IUnitFile,
  introductory: ReadonlySet<string>,
): boolean {
  return (
    ![
      'FUSION',
      'ICE',
      'FUEL_CELL',
      'FISSION',
      'BATTERY',
      'STEAM',
      'NONE',
    ].includes(unit.engine.type) ||
    !['STANDARD', 'NONE', undefined].includes(unit.gyro?.type) ||
    ![
      'STANDARD',
      'PRIMITIVE',
      'INDUSTRIAL',
      'PRIMITIVE_INDUSTRIAL',
      undefined,
    ].includes(unit.cockpit) ||
    !['STANDARD', 'INDUSTRIAL', undefined].includes(unit.structure?.type) ||
    ![
      'STANDARD',
      'PRIMITIVE',
      'INDUSTRIAL',
      'HEAVY_INDUSTRIAL',
      'COMMERCIAL',
      'BAR',
    ].includes(unit.armor.type) ||
    !['SINGLE', undefined].includes(unit.heatSinks?.type) ||
    unit.equipment.some(({ id }) => !introductory.has(id))
  );
}

/** Only 'Mechs and vehicles are balanced by their technology. */
const isBalanced = ({ unitType = '' }: IUnitFile): boolean =>
  !['Infantry', 'BattleArmor', 'Aerospace'].includes(unitType);

/**
 * How the vehicles of a table move (IUnitGenerator.MIXED_TANK_VTOL): no rails
 * and nothing that floats.
 */
const GROUND_AND_VTOL = ['Tracked', 'Wheeled', 'Hover', 'WiGE', 'VTOL'];
/** What infantry on foot never uses (IUnitGenerator.ALL_INFANTRY_MODES). */
const NOT_FOR_INFANTRY = ['SUBMARINE', 'VTOL'];

/** Whether MekHQ draws a unit that moves like this one. */
function movesRight({ unitType, motionType }: IUnitFile): boolean {
  if (!motionType || ['BattleArmor', 'Aerospace'].includes(unitType ?? ''))
    return true;
  return unitType === 'Infantry'
    ? !NOT_FOR_INFANTRY.includes(motionType)
    : GROUND_AND_VTOL.includes(motionType);
}

const normal = (name: string): string =>
  name.replace(/["']/g, '').replace(/\s+/g, ' ').trim().toLowerCase();

/**
 * The names a source model may have here. The source writes a Clan 'Mek as
 * "Mad Cat (Timber Wolf)"; the catalog mostly keeps one of the two.
 */
function namesOf(chassis: string, model: string): readonly string[] {
  const both = /^(.*?)\s*\(([^)]*)\)$/.exec(chassis);
  return [chassis, ...(both ? [both[1]!, both[2]!] : [])].flatMap((name) =>
    // The catalog calls the 'Mech without a model name "Unknown", and leaves
    // the name of such a vehicle empty.
    (model ? [model] : ['Unknown', '']).map((of) => normal(`${name} ${of}`)),
  );
}
export function createUnitMatcher(input: {
  readonly catalog: readonly ICatalogUnit[];
  /** name_changes.txt: "old name|current name" lines. */
  readonly nameChanges: string;
  readonly readUnit: (unit: ICatalogUnit) => IUnitFile;
  readonly introductory: ReadonlySet<string>;
  /** What the report calls them. */
  readonly kind: string;
  /** A heavier unit is never drawn. */
  readonly mostTons?: number;
}) {
  const byName = new Map<string, ICatalogUnit>();
  for (const unit of input.catalog) {
    const name = normal(`${unit.chassis} ${unit.model}`);
    if (!byName.has(name)) byName.set(name, unit);
  }
  // Both ways: either the source or the catalog may hold the older name.
  const otherNames = new Map<string, string[]>();
  for (const line of input.nameChanges.split('\n')) {
    const [old, now] = line.split('|');
    if (line.startsWith('#') || !old || !now) continue;
    for (const [from, to] of [
      [normal(old), normal(now)],
      [normal(now), normal(old)],
    ] as const) {
      otherNames.set(from, [...(otherNames.get(from) ?? []), to]);
    }
  }

  const found = new Map<string, IRatModel | undefined>();
  const missing = new Set<string>();
  function match(chassis: string, model: string): IRatModel | undefined {
    const key = `${chassis} ${model}`.trim();
    if (found.has(key)) return found.get(key);
    const names = namesOf(chassis, model);
    const unit = [
      ...names,
      ...names.flatMap((name) => otherNames.get(name) ?? []),
    ]
      .map((name) => byName.get(name))
      .find((candidate) => candidate !== undefined);
    let facts: IRatModel | undefined;
    const file = unit && input.readUnit(unit);

    if (!unit || !file) missing.add(key);
    else if (movesRight(file)) {
      // A mixed unit on a Clan chassis is a Clan unit to the Java.
      const clan =
        unit.techBase === 'CLAN' || file.componentTechBases?.chassis === 'CLAN';
      facts = {
        id: unit.id,
        introYear: unit.year,
        tonnage: unit.tonnage,
        clanOrMixed: unit.techBase !== 'INNER_SPHERE',
        starLeague:
          !clan &&
          isBalanced(file) &&
          hasAdvancedTech(file, input.introductory),
        ...((file.movement?.cruiseMP === 0 ||
          unit.tonnage > (input.mostTons ?? Infinity)) && { neverDrawn: true }),
      };
    }
    found.set(key, facts);
    return facts;
  }

  return {
    match,
    /** Writes what was not found. */
    report(most: number): void {
      const names = Array.from(missing).sort();
      process.stdout.write(
        `${input.kind} models with no catalog unit: ${names.length} of ${found.size}\n`,
      );
      for (const name of names.slice(0, most))
        process.stdout.write(`  ${name}\n`);
    },
  };
}
