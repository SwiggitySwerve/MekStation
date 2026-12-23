/**
 * unit.contract.test.ts
 *
 * Round-trip tests for the unit contract (PR-A2 of the cross-language
 * schema bridge). The unit corpus lives at `public/data/units/**` —
 * one unit per JSON file, no wrapping `items[]` array.
 *
 * Two modes:
 *   1. Per-unitType representative fixtures (BattleMech, Battle Armor,
 *      Infantry) — fast, deterministic; surfaces a clear single failure
 *      message when one type regresses.
 *   2. Full-corpus walk (every indexed unit of all seven families, ~9.8k
 *      files) — proves the contract holds under scale, and that the
 *      browser service's runtime shape guard accepts every bundled unit.
 *      The non-mech branches stay permissive (additionalProperties: true)
 *      so those types pass the universal id+unitType check.
 *
 * `knownDriftIds` mirrors the weapon test pattern. PR-A2 closed the
 * 138 unit-corpus failures surfaced by an initial walk:
 *   - 8 mojibake unit IDs got ASCII-fied (Götterdämmerung x3, Gùn x3,
 *     Araña x1, Dökkálfar x1)
 *   - 3 infantry files had lowercase techBase / rulesLevel values
 *   - Schema added missing armor types (HEAVY_INDUSTRIAL, COMMERCIAL,
 *     IMPACT_RESISTANT, FERRO_LAMELLOR), cockpit (PRIMITIVE_INDUSTRIAL),
 *     structure (ENDO_COMPOSITE_CLAN), unitType (BATTLEARMOR uppercase)
 *   - Schema relaxed mech-only required fields via conditional `allOf`
 */

import fs from 'node:fs';
import path from 'node:path';

import {
  isDefinitionForFamily,
  UNIT_DEFINITION_FAMILIES,
} from '@/services/units/unitLoaderService/definitionTypes';
import { assertUnitShape } from '@/services/units/unitShapeGuard';
import { UnitContract, type IUnitContract } from '@/types/contracts';
import { UNIT_FAMILIES, type UnitFamily } from '@/types/unit/UnitIndex';
import { calculationScopeIssues } from '@/utils/serialization/calculationScope';

// cwd is the repo root under Jest (as unit.tonnage.contract.test.ts relies on).
// Climbing out of __dirname with `..` made the cache key cover the whole repo,
// so this 76 s suite re-ran on every change anywhere; it reads only public/data.
const REPO_ROOT = process.cwd();
const UNITS_ROOT = path.join(REPO_ROOT, 'public', 'data', 'units');

function readUnit(relPath: string): unknown {
  const fullPath = path.join(UNITS_ROOT, relPath);
  const raw = fs.readFileSync(fullPath, 'utf-8');
  return JSON.parse(raw);
}

function readSchema(): { properties: { unitType: { enum: string[] } } } {
  const file = 'public/data/equipment/_schema/unit-schema.json';
  return JSON.parse(fs.readFileSync(path.join(REPO_ROOT, file), 'utf-8'));
}

// One representative fixture per unitType present in the corpus today.
// PR-A2 schema makes mech-rich fields conditional on unitType, so each
// of these should parse cleanly.
const REPRESENTATIVE_FIXTURES = [
  {
    label: 'BattleMech (Annihilator ANH-1G)',
    relPath: 'battlemechs/3-succession-wars/advanced/Annihilator ANH-1G.json',
  },
  {
    label: 'BATTLEARMOR (Clan Sylph Squad-5)',
    relPath: 'battlearmor/clan-sylph-sqd5.json',
  },
  {
    label: 'Infantry (Foot Rifle Platoon)',
    relPath: 'infantry/foot-rifle-platoon.json',
  },
];

const MOVEMENT_POINTS = [
  'walk',
  'jump',
  'cruiseMP',
  'flankMP',
  'jumpMP',
  'groundMP',
  'umuMP',
  'vtolMP',
  'safeThrust',
  'maxThrust',
];

const isCount = (value: unknown): boolean =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0;

/**
 * Rules of `docs/data/portable-unit-contract.md` that the JSON Schema cannot
 * state for every family: family membership, whole movement points, the battle
 * armor trooper count, a non-negative stored BV and a calculation that matches
 * its scope.
 */
function portableContractIssues(
  family: UnitFamily,
  unit: IUnitContract,
): string[] {
  const facts: Readonly<Record<string, unknown>> = unit;
  const movement = (facts.movement ?? {}) as Readonly<Record<string, unknown>>;
  const issues = MOVEMENT_POINTS.filter(
    (key) => key in movement && !isCount(movement[key]),
  ).map((key) => `movement.${key} is not a whole number`);
  if (!isDefinitionForFamily(family, unit))
    issues.push('unitType not in family');
  if ((facts.family ?? family) !== family) issues.push('family conflicts');
  if (family === 'battlearmor' && facts.tonnage !== undefined) {
    if (!isCount(facts.tonnage) || facts.tonnage === 0)
      issues.push('tonnage is not a trooper count');
    else if ((facts.squadSize ?? facts.tonnage) !== facts.tonnage)
      issues.push('tonnage conflicts with squadSize');
  }
  const { bv } = facts;
  if (bv != null && !(typeof bv === 'number' && bv >= 0))
    issues.push('bv is not a non-negative number');
  issues.push(...calculationScopeIssues(facts));
  return issues;
}

describe('UnitContract round-trip', () => {
  describe('Per-unitType representative fixtures', () => {
    for (const fixture of REPRESENTATIVE_FIXTURES) {
      it(`${fixture.label} parses through UnitContract`, () => {
        const unit = readUnit(fixture.relPath);
        const result = UnitContract.safeParse(unit);
        if (!result.success) {
          throw new Error(
            `UnitContract.safeParse failed for ${fixture.relPath}:\n` +
              JSON.stringify(result.error.issues.slice(0, 5), null, 2),
          );
        }
        expect(result.success).toBe(true);
      });
    }
  });

  describe('Full corpus walk (every indexed unit of every family)', () => {
    // Skip if the corpus is missing (e.g. shallow checkout); CI always
    // has it via the setup-node-and-install action's fetch-assets.
    const corpusAvailable = fs.existsSync(UNITS_ROOT);

    // The browser CanonicalUnitService validates only a cheap shape guard at
    // runtime (the full contract costs ~2 ms per BattleMech); this walk is
    // where every bundled unit meets the full contract, and it also proves the
    // guard accepts every bundled unit.
    (corpusAvailable ? it.each : it.skip.each)([...UNIT_FAMILIES])(
      'every indexed %s unit parses through UnitContract and passes the runtime shape guard',
      (family: UnitFamily) => {
        const dir = path.join(UNITS_ROOT, family);
        const index = JSON.parse(
          fs.readFileSync(path.join(dir, 'index.json'), 'utf-8'),
        ) as { totalUnits: number; units: { id: string; path: string }[] };
        expect(index.units.length).toBeGreaterThan(0);
        expect(index.units).toHaveLength(index.totalUnits);

        const failures: { file: string; id: unknown; issue: unknown }[] = [];
        const rows = new Map(index.units.map((row) => [row.path, row.id]));
        const ids = new Set<string>();
        let indexed = 0;
        // Walk the files on disk: a few are not listed in index.json.
        const files = fs
          .readdirSync(dir, { recursive: true, encoding: 'utf-8' })
          .map((name) => name.split(path.sep).join('/'))
          .filter(
            (name) =>
              name.endsWith('.json') &&
              !/(^|\/)(index|units-manifest)\.json$/.test(name),
          );
        for (const name of files) {
          const file = path.relative(REPO_ROOT, path.join(dir, name));
          const rowId = rows.get(name);
          let parsed: unknown;
          try {
            parsed = JSON.parse(fs.readFileSync(path.join(dir, name), 'utf-8'));
          } catch (e) {
            failures.push({
              file,
              id: rowId,
              issue: `JSON read/parse error: ${e}`,
            });
            continue;
          }
          const result = UnitContract.safeParse(parsed);
          if (!result.success) {
            failures.push({
              file,
              id: rowId,
              // First issue keeps the failure summary readable.
              issue: result.error.issues[0],
            });
            continue;
          }
          const issues = portableContractIssues(family, result.data);
          if (ids.has(result.data.id)) issues.push('duplicate id in family');
          ids.add(result.data.id);
          if (issues.length > 0) {
            failures.push({ file, id: result.data.id, issue: issues });
            continue;
          }
          if (rowId === undefined) continue;
          try {
            assertUnitShape(parsed, { id: rowId, family }, file);
          } catch (e) {
            failures.push({ file, id: rowId, issue: String(e) });
            continue;
          }
          indexed++;
        }

        if (failures.length > 0) {
          throw new Error(
            `${family}: ${failures.length} unit file(s) failed the contract or the shape guard:\n` +
              JSON.stringify(failures.slice(0, 5), null, 2),
          );
        }
        // Every indexed unit was actually validated, none skipped.
        expect(indexed).toBe(index.units.length);
      },
      // Allow extra time — the BattleMech walk parses ~4.3k JSON files.
      60_000,
    );
  });

  it('assigns every schema unitType to exactly one family', () => {
    const assigned: string[] = UNIT_FAMILIES.flatMap((family) => [
      ...UNIT_DEFINITION_FAMILIES[family].unitTypes,
    ]);
    const schema = readSchema();
    expect([...assigned].sort()).toEqual(
      [...schema.properties.unitType.enum].sort(),
    );
  });

  it.each([
    [{ calculationScope: 'defensive-only', final: 0 }, /final or offensive/],
    [
      { calculationScope: 'defensive-only', offensive: 0 },
      /final or offensive/,
    ],
    [{ calculationScope: 'complete' }, /requires final/],
    [{ calculationScope: 'complete', final: -1 }, /requires final/],
    [{ calculationScope: 'partial' }, /calculationScope "partial"/],
  ])('rejects the BV calculation %j', (calculation, issue) => {
    const unit = UnitContract.parse({
      id: 'fake-unit',
      unitType: 'DropShip',
      ...calculation,
    });
    expect(portableContractIssues('capital', unit).join('; ')).toMatch(issue);
  });

  it.each([
    {},
    { calculationScope: 'defensive-only', defensive: 12 },
    { calculationScope: 'complete', final: 0 },
  ])('accepts the BV calculation %j', (calculation) => {
    const unit = UnitContract.parse({
      id: 'fake-unit',
      unitType: 'DropShip',
      ...calculation,
    });
    expect(portableContractIssues('capital', unit)).toEqual([]);
  });

  it('rejects a unit with an unknown unitType (negative control)', () => {
    const bogus = { id: 'fake-unit', unitType: 'NotARealUnitType' };
    const result = UnitContract.safeParse(bogus);
    expect(result.success).toBe(false);
  });

  it('rejects a unit missing required id (negative control)', () => {
    const bogus = { unitType: 'BattleMech' };
    const result = UnitContract.safeParse(bogus);
    expect(result.success).toBe(false);
  });

  it('rejects armor without a concrete layout', () => {
    const bogus = {
      id: 'fake-unit',
      unitType: 'Vehicle',
      armor: {
        type: 'STANDARD',
      },
    };
    const result = UnitContract.safeParse(bogus);
    expect(result.success).toBe(false);
  });
});
