/**
 * TypeScript <-> Python vehicle weightClass parity (ROADMAP 3.2.9).
 *
 * The domain-ownership check scans only TS/JS, so the converter mirror
 * (`scripts/megameklab-conversion/blk_vehicle_converter.py:get_weight_class`) is
 * held to the TS owner here: synthetic band edges for every movement mode, and
 * all 1,444 rows of the pinned MegaMek 48fcb2f64 probe table.
 */

import { execFileSync } from 'node:child_process';
import path from 'node:path';

import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import {
  getVehicleWeightClass,
  toVehicleCatalogWeightClassToken,
} from '../weightClass';
import javaTable from './fixtures/vehicle-weight-class-java-48fcb2f64.json';

type JavaRow = [string, string, number, string, string];

interface ParityCase {
  readonly tonnage: number;
  /** BLK / runtime class name the converter keys on. */
  readonly unitTypeRaw: string;
  readonly unitType: UnitType;
  readonly motionType: string;
}

const SUPPORT_RAW = new Set(['SupportTank', 'LargeSupportTank', 'SupportVTOL']);

function unitTypeFor(raw: string): UnitType {
  if (SUPPORT_RAW.has(raw)) return UnitType.SUPPORT_VEHICLE;
  return raw === 'VTOL' ? UnitType.VTOL : UnitType.VEHICLE;
}

function resolvePythonExecutable(): string {
  for (const candidate of [process.env.PYTHON, 'python3', 'python']) {
    if (!candidate) continue;
    try {
      execFileSync(candidate, ['-B', '--version'], { stdio: 'ignore' });
      return candidate;
    } catch {
      // Try next executable name.
    }
  }
  throw new Error('Python executable not found for cross-language parity test');
}

function pythonTokens(cases: readonly ParityCase[]): string[] {
  const converterDir = path.resolve(
    process.cwd(),
    'scripts/megameklab-conversion',
  );
  const script = [
    'import json, sys',
    `sys.path.insert(0, ${JSON.stringify(converterDir)})`,
    'from blk_vehicle_converter import get_weight_class',
    'rows = json.loads(sys.stdin.read())',
    'print(json.dumps([get_weight_class(float(r["tonnage"]), r["unitTypeRaw"], r["motionType"]) for r in rows]))',
  ].join('\n');
  const stdout = execFileSync(resolvePythonExecutable(), ['-B', '-c', script], {
    input: JSON.stringify(cases),
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  });
  return JSON.parse(stdout) as string[];
}

function mismatches(
  cases: readonly ParityCase[],
  expected?: readonly string[],
): unknown[] {
  const python = pythonTokens(cases);
  return cases.flatMap((entry, index) => {
    const ts = toVehicleCatalogWeightClassToken(
      getVehicleWeightClass(entry.tonnage, entry.unitType, entry.motionType),
    );
    const java = expected?.[index] ?? ts;
    return ts === python[index] && ts === java
      ? []
      : [{ ...entry, ts, python: python[index], java }];
  });
}

describe('TypeScript <-> Python vehicle weightClass parity', () => {
  it('agrees on every synthetic band edge and support ceiling', () => {
    const combat = [1, 9.5, 39, 39.5, 40, 59, 60, 79, 80, 100, 100.5, 140, 200];
    const cases: ParityCase[] = [
      ...combat.flatMap((tonnage) =>
        (['Tank', 'VTOL', 'SuperHeavyTank'] as const).map((unitTypeRaw) => ({
          tonnage,
          unitTypeRaw,
          unitType: unitTypeFor(unitTypeRaw),
          motionType:
            unitTypeRaw === 'VTOL'
              ? GroundMotionType.VTOL
              : GroundMotionType.TRACKED,
        })),
      ),
      ...Object.values(GroundMotionType).flatMap((motionType) => {
        const ceiling = (
          {
            Wheeled: 80,
            Tracked: 100,
            Hover: 50,
            VTOL: 30,
            WiGE: 80,
            Naval: 300,
            Hydrofoil: 300,
            Submarine: 300,
            Rail: 300,
            Maglev: 300,
          } as Record<string, number>
        )[motionType];
        return [1, 4.999, 5, ceiling, ceiling + 0.5, 600].map((tonnage) => ({
          tonnage,
          unitTypeRaw: 'SupportTank',
          unitType: UnitType.SUPPORT_VEHICLE,
          motionType,
        }));
      }),
    ];
    expect(mismatches(cases)).toEqual([]);
  });

  it('agrees with pinned Java on all 1,444 catalog vehicles', () => {
    const rows = javaTable.rows as JavaRow[];
    expect(rows).toHaveLength(1444);
    const cases = rows.map(([, javaClass, tonnage, motionType]) => ({
      tonnage,
      unitTypeRaw: javaClass,
      unitType: unitTypeFor(javaClass),
      motionType,
    }));
    expect(
      mismatches(
        cases,
        rows.map((row) => row[4]),
      ),
    ).toEqual([]);
  });

  it('both refuse a support vehicle whose motion type has no size table', () => {
    const motions = ['', 'Unknown', 'tracked'];
    const converterDir = path.resolve(
      process.cwd(),
      'scripts/megameklab-conversion',
    );
    const script = [
      'import json, sys',
      `sys.path.insert(0, ${JSON.stringify(converterDir)})`,
      'from blk_vehicle_converter import get_weight_class',
      'out = []',
      'for m in json.loads(sys.stdin.read()):',
      '    try:',
      '        out.append(get_weight_class(20.0, "SupportTank", m))',
      '    except ValueError:',
      '        out.append("REFUSED")',
      'print(json.dumps(out))',
    ].join('\n');
    const python = JSON.parse(
      execFileSync(resolvePythonExecutable(), ['-B', '-c', script], {
        input: JSON.stringify(motions),
        encoding: 'utf8',
      }),
    ) as string[];
    const ts = motions.map((motion) => {
      try {
        return getVehicleWeightClass(20, UnitType.SUPPORT_VEHICLE, motion);
      } catch {
        return 'REFUSED';
      }
    });
    expect(python).toEqual(['REFUSED', 'REFUSED', 'REFUSED']);
    expect(ts).toEqual(python);
  });
});
