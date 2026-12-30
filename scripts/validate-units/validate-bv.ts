#!/usr/bin/env npx tsx
import * as fs from 'fs';
import * as path from 'path';

import type {
  UnitData,
  ValidationResult,
} from '../../packages/engine/src/utils/construction/validate-bv-types';

import { parseValidateBvArgs, VALIDATE_BV_USAGE } from './validate-bv-cli';
import { writeValidationReportArtifacts } from './validate-bv-reporting';

interface IndexUnit {
  id: string;
  chassis: string;
  model: string;
  tonnage: number;
  techBase: string;
  year: number;
  role: string;
  path: string;
  rulesLevel: string;
  cost?: number;
  bv?: number;
}
interface IndexFile {
  version: string;
  generatedAt: string;
  totalUnits: number;
  units: IndexUnit[];
}

const DEFAULT_REFERENCE_DIR = 'scripts/data-migration';
const MINIMUM_BV_COVERAGE_FLOOR = 4196;

const VALIDATE_BV_EXIT_CODES = {
  missingReferenceData: 2,
  belowCoverageFloor: 3,
  accuracyGateFailure: 4,
} as const;

// === ALLOWLIST ===
const UNSUPPORTED_CONFIGURATIONS = new Set(['LAM']);

const EXCLUDED_UNIT_IDS = new Set([
  'uni-atae-70-artillerymech', // IndustrialMech with Thumper — not a valid mech construction
]);

function getExclusionReason(
  unit: UnitData,
  indexUnit: IndexUnit,
): string | null {
  if (EXCLUDED_UNIT_IDS.has(unit.id)) return `Excluded: not a valid setup`;
  if (UNSUPPORTED_CONFIGURATIONS.has(unit.configuration))
    return `Unsupported configuration: ${unit.configuration}`;
  if (indexUnit.bv === 0) return 'Zero BV in index';
  if ((unit.armor?.type?.toUpperCase() ?? '').includes('PATCHWORK'))
    return 'Patchwork armor';
  if (
    !unit.armor?.allocation ||
    Object.keys(unit.armor.allocation).length === 0
  )
    return 'Missing armor allocation data';
  return null;
}

// === ROOT CAUSE ANALYSIS ===
function classifyRootCause(result: ValidationResult, unit: UnitData): string {
  if (result.status === 'error' || result.calculatedBV === null)
    return 'calculation-error';
  if (
    result.status === 'exact' ||
    result.status === 'within1' ||
    result.status === 'within2'
  )
    return 'none';
  const diff = result.difference!;
  const absPct = Math.abs(result.percentDiff!);
  if (result.issues.some((i) => i.includes('Unresolved weapons')))
    return 'unresolved-weapon';
  const hasAmmo =
    unit.criticalSlots &&
    Object.values(unit.criticalSlots).some(
      (slots) =>
        Array.isArray(slots) &&
        slots.some(
          (s) => s && typeof s === 'string' && s.toLowerCase().includes('ammo'),
        ),
    );
  if (diff > 0 && absPct > 5)
    return Math.abs(diff) > 200
      ? 'possible-missing-penalty'
      : 'overcalculation';
  if (diff < 0 && absPct > 5) {
    if (hasAmmo && (result.breakdown?.ammoBV ?? 0) === 0)
      return 'missing-ammo-bv';
    return 'undercalculation';
  }
  return 'minor-discrepancy';
}

function errorResult(
  iu: IndexUnit,
  indexBV: number,
  error: string,
): ValidationResult {
  return {
    unitId: iu.id,
    chassis: iu.chassis,
    model: iu.model,
    tonnage: iu.tonnage,
    indexBV,
    calculatedBV: null,
    difference: null,
    percentDiff: null,
    status: 'error',
    error,
    issues: [],
  };
}

// === MAIN ===
async function main(): Promise<void> {
  const {
    outputPath,
    referenceDir,
    minimumCoverageFloor,
    minimumCoverageFloorWasExplicit,
    filter,
    limit,
    verbose,
    help,
  } = parseValidateBvArgs(process.argv.slice(2), {
    cwd: process.cwd(),
    defaultReferenceDir: DEFAULT_REFERENCE_DIR,
    defaultMinimumCoverageFloor: MINIMUM_BV_COVERAGE_FLOOR,
  });
  if (help) {
    console.log(VALIDATE_BV_USAGE);
    process.exit(0);
  }

  if (!Number.isFinite(minimumCoverageFloor) || minimumCoverageFloor <= 0) {
    console.error(
      `Invalid BV minimum coverage floor: ${minimumCoverageFloor}. Expected a positive integer.`,
    );
    process.exit(VALIDATE_BV_EXIT_CODES.belowCoverageFloor);
  }

  console.log(
    '\nBV Validation Report (Engine-based)\n====================================',
  );

  const indexPath = path.resolve(
    process.cwd(),
    'public/data/units/battlemechs/index.json',
  );
  if (!fs.existsSync(indexPath)) {
    console.error('Index not found');
    process.exit(1);
  }

  const indexData: IndexFile = JSON.parse(fs.readFileSync(indexPath, 'utf-8'));
  let units = indexData.units;
  if (filter) {
    units = units.filter(
      (u) =>
        u.chassis.toLowerCase().includes(filter!.toLowerCase()) ||
        u.model.toLowerCase().includes(filter!.toLowerCase()),
    );
  }
  if (limit && limit > 0) units = units.slice(0, limit);
  console.log(`  Total units: ${units.length}`);

  const basePath = path.resolve(process.cwd(), 'public/data/units/battlemechs');
  const results: ValidationResult[] = [];
  const excluded: Array<{ unit: string; reason: string }> = [];

  // Load MegaMek BV cache: authoritative BV reference extracted from MegaMek's
  // runtime engine.
  const megamekBVMap = new Map<string, number>();
  {
    const megamekCachePath = path.join(referenceDir, 'megamek-bv-cache.json');
    if (fs.existsSync(megamekCachePath)) {
      const cache = JSON.parse(fs.readFileSync(megamekCachePath, 'utf-8'));
      for (const [id, bv] of Object.entries(
        cache.entries as Record<string, number>,
      )) {
        if (bv > 0) megamekBVMap.set(id, bv);
      }
      console.log(
        `  MegaMek BV reference available for: ${megamekBVMap.size} units`,
      );
    }
  }

  if (megamekBVMap.size === 0) {
    console.error(
      `BV reference dataset is missing or empty. Expected megamek-bv-cache.json under ${referenceDir}.`,
    );
    process.exit(VALIDATE_BV_EXIT_CODES.missingReferenceData);
  }

  // Loaded here because the calculator brings in much of the engine, which the
  // exits above do not use.
  const { calculateUnitBV } =
    await import('../../packages/engine/src/utils/construction/mechBV/calculator');

  const origWarn = console.warn;
  console.warn = () => {};

  for (let i = 0; i < units.length; i++) {
    const iu = units[i];
    if (verbose)
      console.log(`  [${i + 1}/${units.length}] ${iu.chassis} ${iu.model}`);
    else if (i % 200 === 0 || i === units.length - 1)
      process.stdout.write(
        `\r  Processing: ${i + 1}/${units.length} (${Math.floor(((i + 1) / units.length) * 100)}%)`,
      );

    const unitPath = path.join(basePath, iu.path);
    if (!fs.existsSync(unitPath)) {
      // Preserve the existing missing-file report value, including absent legacy BV.
      results.push(errorResult(iu, iu.bv!, 'File not found'));
      continue;
    }

    let ud: UnitData;
    try {
      ud = JSON.parse(fs.readFileSync(unitPath, 'utf-8'));
    } catch {
      results.push(errorResult(iu, iu.bv ?? 0, 'Parse error'));
      continue;
    }

    const excl = getExclusionReason(ud, iu);
    if (excl) {
      excluded.push({ unit: `${iu.chassis} ${iu.model}`, reason: excl });
      continue;
    }

    // A unit the reference lacks goes into an explicit reference-missing tally
    // that feeds the coverage floor.
    const referenceBV = megamekBVMap.get(iu.id);
    if (!referenceBV) {
      excluded.push({
        unit: `${iu.chassis} ${iu.model}`,
        reason: 'No reference BV available',
      });
      continue;
    }

    try {
      const { bv: calcBV, breakdown, issues } = calculateUnitBV(ud, iu.id);
      const diff = calcBV - referenceBV;
      const pct = (diff / referenceBV) * 100;
      const absPct = Math.abs(pct);
      const status: ValidationResult['status'] =
        diff === 0
          ? 'exact'
          : absPct <= 1
            ? 'within1'
            : absPct <= 2
              ? 'within2'
              : absPct <= 3
                ? 'within3'
                : 'over3';
      const r: ValidationResult = {
        unitId: iu.id,
        chassis: iu.chassis,
        model: iu.model,
        tonnage: iu.tonnage,
        indexBV: referenceBV,
        calculatedBV: calcBV,
        difference: diff,
        percentDiff: pct,
        status,
        breakdown,
        issues,
      };
      r.rootCause = classifyRootCause(r, ud);
      results.push(r);
    } catch (err) {
      results.push(errorResult(iu, referenceBV, String(err)));
    }
  }

  console.warn = origWarn;
  if (!verbose) console.log('');

  const effectiveCoverageFloor =
    !minimumCoverageFloorWasExplicit && (filter || (limit && limit > 0))
      ? 1
      : minimumCoverageFloor;

  const reportOutcome = writeValidationReportArtifacts({
    totalUnits: units.length,
    excluded,
    results,
    outputPath,
    coverageFloor: effectiveCoverageFloor,
  });
  if (!reportOutcome.coverageFloorPassed) {
    console.error(
      `\nBV validation coverage below minimum floor: calculated ${reportOutcome.calculated}, required ${reportOutcome.coverageFloor}.`,
    );
    process.exit(VALIDATE_BV_EXIT_CODES.belowCoverageFloor);
  }
  if (!reportOutcome.accuracyGatesPassed) {
    console.error('\nBV validation accuracy gate failed.');
    process.exit(VALIDATE_BV_EXIT_CODES.accuracyGateFailure);
  }
  console.log('\n🎉 ALL ACCURACY GATES PASSED!');
}

main().catch((e) => {
  console.error('Fatal:', e);
  process.exit(1);
});
