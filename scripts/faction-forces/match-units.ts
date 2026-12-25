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
  readonly engine: { readonly type: string };
  readonly gyro?: { readonly type: string };
  readonly cockpit: string;
  readonly structure: { readonly type: string };
  readonly armor: { readonly type: string };
  readonly heatSinks: { readonly type: string };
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
    !['FUSION', 'ICE', 'FUEL_CELL', 'FISSION'].includes(unit.engine.type) ||
    !['STANDARD', 'NONE', undefined].includes(unit.gyro?.type) ||
    !['STANDARD', 'PRIMITIVE', 'INDUSTRIAL', 'PRIMITIVE_INDUSTRIAL'].includes(
      unit.cockpit,
    ) ||
    !['STANDARD', 'INDUSTRIAL'].includes(unit.structure.type) ||
    ![
      'STANDARD',
      'PRIMITIVE',
      'INDUSTRIAL',
      'HEAVY_INDUSTRIAL',
      'COMMERCIAL',
    ].includes(unit.armor.type) ||
    unit.heatSinks.type !== 'SINGLE' ||
    unit.equipment.some(({ id }) => !introductory.has(id))
  );
}

const normal = (name: string): string =>
  name.replace(/["']/g, '').replace(/\s+/g, ' ').trim().toLowerCase();

/**
 * The names a source model may have here. The source writes a Clan 'Mek as
 * "Mad Cat (Timber Wolf)"; the catalog mostly keeps one of the two.
 */
function namesOf(chassis: string, model: string): readonly string[] {
  const both = /^(.*?)\s*\(([^)]*)\)$/.exec(chassis);
  return [chassis, ...(both ? [both[1]!, both[2]!] : [])].map((name) =>
    // The catalog calls the model without a name "Unknown".
    normal(`${name} ${model || 'Unknown'}`),
  );
}

export function createUnitMatcher(input: {
  readonly catalog: readonly ICatalogUnit[];
  /** name_changes.txt: "old name|current name" lines. */
  readonly nameChanges: string;
  readonly readUnit: (unit: ICatalogUnit) => IUnitFile;
  readonly introductory: ReadonlySet<string>;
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
    if (unit) {
      const file = input.readUnit(unit);
      // A mixed unit on a Clan chassis is a Clan unit to the Java.
      const clan =
        unit.techBase === 'CLAN' || file.componentTechBases?.chassis === 'CLAN';
      facts = {
        id: unit.id,
        introYear: unit.year,
        tonnage: unit.tonnage,
        clanOrMixed: unit.techBase !== 'INNER_SPHERE',
        starLeague: !clan && hasAdvancedTech(file, input.introductory),
      };
    } else missing.add(key);
    found.set(key, facts);
    return facts;
  }

  return {
    match,
    /** Writes what was not found. */
    report(most: number): void {
      const names = Array.from(missing).sort();
      process.stdout.write(
        `'Mech models with no catalog unit: ${names.length} of ${found.size}\n`,
      );
      for (const name of names.slice(0, most))
        process.stdout.write(`  ${name}\n`);
    },
  };
}
