import {
  type IQuickGameUnit,
  type IQuickGameUnitRequest,
  calculateForceTotals,
  createQuickGameUnit,
} from '@/types/quickgame';
import { parseUnitReference } from '@/types/unit/UnitIndex';
import { calculateAdjustedBV } from '@/utils/construction/battleValuePilot';
import { calculateUnitBV } from '@/utils/construction/bvAdapter';
import { infantryKind } from '@/utils/gameplay/infantry/identity';

export type QuickGameUnitWithBaseBV = IQuickGameUnit & {
  readonly baseBV?: number;
};

export type QuickGameUnitRequestWithBaseBV = IQuickGameUnitRequest & {
  readonly baseBV?: number;
};

function assertValidQuickGameBV(bv: unknown, context: string): number {
  if (typeof bv !== 'number' || !Number.isFinite(bv) || bv < 0) {
    throw new Error(`Invalid Battle Value for ${context}: ${String(bv)}`);
  }
  return bv;
}

/**
 * The tonnage a Quick Game records for a unit of this reference: platoons and
 * squads have none (a squad's catalog `tonnage` is its size).
 */
export function quickGameTonnage(
  reference: string,
  tonnage: number | undefined,
): number {
  const { family } = parseUnitReference(reference);
  return infantryKind({ unitType: family }) ? 0 : (tonnage ?? 0);
}

/**
 * Resolve base 4/5 BV for a real unit definition via the authoritative live
 * `calculateUnitBV` owner. Missing or uncomputable BV throws instead of
 * defaulting to 0, while units with a legitimate 0 BV are preserved.
 */
export function resolveQuickGameDefinitionBV(definition: unknown): number {
  return assertValidQuickGameBV(calculateUnitBV(definition), 'unit definition');
}

function resolveQuickGameUnitBaseBV(unit: QuickGameUnitWithBaseBV): number {
  const candidate = unit.baseBV !== undefined ? unit.baseBV : unit.bv;
  return assertValidQuickGameBV(candidate, unit.name || unit.sourceUnitId);
}

/**
 * Create a Quick Game unit record storing base 4/5 BV independently from its
 * pilot-adjusted BV (`BVCalculator.java:161-167,1252-1295,1409-1411`, pin
 * `48fcb2f64a`).
 */
export function createQuickGameUnitRecord(
  request: QuickGameUnitRequestWithBaseBV,
): QuickGameUnitWithBaseBV {
  const rawBaseBV = request.baseBV !== undefined ? request.baseBV : request.bv;
  const baseBV = assertValidQuickGameBV(
    rawBaseBV,
    request.name || request.sourceUnitId,
  );
  const unit = createQuickGameUnit({ ...request, bv: baseBV });
  const bv = calculateAdjustedBV(baseBV, unit.gunnery, unit.piloting);
  return {
    ...unit,
    baseBV,
    bv,
  };
}

/**
 * Recalculate a Quick Game unit's BV from its stored base BV for new pilot
 * skills without compounding across repeated changes.
 */
export function applyQuickGameUnitSkills(
  unit: QuickGameUnitWithBaseBV,
  gunnery: number,
  piloting: number,
): QuickGameUnitWithBaseBV {
  const baseBV = resolveQuickGameUnitBaseBV(unit);
  const bv = calculateAdjustedBV(baseBV, gunnery, piloting);
  return {
    ...unit,
    baseBV,
    bv,
    gunnery,
    piloting,
  };
}

export function computeQuickGameForceTotals(
  units: readonly Pick<IQuickGameUnit, 'bv' | 'tonnage'>[],
): { totalBV: number; totalTonnage: number } {
  for (const unit of units) {
    assertValidQuickGameBV(unit.bv, 'force unit');
  }
  return calculateForceTotals(units);
}
