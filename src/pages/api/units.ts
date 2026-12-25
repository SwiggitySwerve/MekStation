/**
 * Units API
 *
 * Query and retrieve canonical unit data.
 *
 * GET /api/units - List/query units
 * GET /api/units?id=<id> - Get single unit by ID
 *
 * Query Parameters:
 * - id: Get specific unit by ID
 * - techBase: Filter by tech base (Inner Sphere, Clan, Mixed)
 * - era: Filter by era
 * - weightClass: Filter by weight class (LIGHT, MEDIUM, HEAVY, ASSAULT)
 * - unitType: Filter by unit type (BattleMech, Vehicle, etc.)
 * - minTonnage: Minimum tonnage
 * - maxTonnage: Maximum tonnage
 * - includeBV=true: Return index entries enriched with live Battle Value
 */
import type { NextApiRequest, NextApiResponse } from 'next';

import type { IUnitIndexEntry } from '@/types/unit/UnitIndex';

import {
  rejectNonGetDataRequest as rejectUnitsNonGet,
  sendLoggedSuccessApiError,
  type ApiDataResponse,
} from '@/api-routes/routeHelpers';
import { IUnitQueryCriteria } from '@/services/core/types';
import { getCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import { getNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import { WeightClass } from '@/types/enums/WeightClass';
import { Era } from '@/types/temporal/Era';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { isUnitFamily, matchesUnitFamily } from '@/types/unit/UnitIndex';
import {
  UNIT_TECH_LABELS,
  unitTechLabel,
  type UnitTechLabel,
} from '@/utils/unit/unitTechLabel';

type UnitsApiResponse = ApiDataResponse;

/**
 * Type guard to validate a technology label
 */
function isValidTechBase(value: string): value is UnitTechLabel {
  return UNIT_TECH_LABELS.some((label) => label === value);
}

/**
 * Type guard to validate Era enum value
 */
function isValidEra(value: string): value is Era {
  return Object.values(Era).includes(value as Era);
}

/**
 * Type guard to validate WeightClass enum value
 */
function isValidWeightClass(value: string): value is WeightClass {
  return Object.values(WeightClass).includes(value as WeightClass);
}

/**
 * Type guard to validate UnitType
 */
function isValidUnitType(value: string): value is UnitType {
  return Object.values(UnitType).includes(value as UnitType);
}

/**
 * Parse string to integer, returning undefined if invalid
 */
function parseIntOrUndefined(value: string): number | undefined {
  const parsed = parseInt(value, 10);
  return isNaN(parsed) ? undefined : parsed;
}

function isEnabledQueryFlag(value: string | string[] | undefined): boolean {
  if (Array.isArray(value)) {
    return value.some((entry) => isEnabledQueryFlag(entry));
  }
  return value === 'true' || value === '1';
}

function filterUnitsByCriteria(
  units: readonly IUnitIndexEntry[],
  criteria: IUnitQueryCriteria,
): readonly IUnitIndexEntry[] {
  return units.filter((unit) => {
    if (
      criteria.family !== undefined &&
      !matchesUnitFamily(unit, criteria.family)
    )
      return false;
    if (
      criteria.techBase !== undefined &&
      unitTechLabel(unit) !== criteria.techBase
    ) {
      return false;
    }
    if (criteria.era !== undefined && unit.era !== criteria.era) {
      return false;
    }
    if (
      criteria.weightClass !== undefined &&
      unit.weightClass !== criteria.weightClass
    ) {
      return false;
    }
    if (
      criteria.unitType !== undefined &&
      unit.unitType !== criteria.unitType
    ) {
      return false;
    }
    if (
      criteria.minTonnage !== undefined &&
      unit.tonnage < criteria.minTonnage
    ) {
      return false;
    }
    if (
      criteria.maxTonnage !== undefined &&
      unit.tonnage > criteria.maxTonnage
    ) {
      return false;
    }
    return true;
  });
}

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse<UnitsApiResponse>,
): Promise<void> {
  if (rejectUnitsNonGet(req, res)) return;
  const family = req.query.family ?? 'battlemechs';
  if (!isUnitFamily(family))
    return res
      .status(400)
      .json({ success: false, error: 'Invalid unit family' });

  try {
    const {
      id,
      techBase,
      era,
      weightClass,
      unitType,
      minTonnage,
      maxTonnage,
      includeBV,
    } = req.query;

    // Get single unit by ID
    if (id && typeof id === 'string') {
      const unit = await getCanonicalUnitService().getById(id, { family });

      if (!unit) {
        return res.status(404).json({
          success: false,
          error: `Unit not found: ${id}`,
        });
      }

      return res.status(200).json({
        success: true,
        data: unit,
      });
    }

    // Build query criteria from query parameters using type-safe spread
    const criteria: IUnitQueryCriteria = {
      ...(req.query.family !== undefined && { family }),
      ...(typeof techBase === 'string' &&
        isValidTechBase(techBase) && { techBase }),
      ...(typeof era === 'string' && isValidEra(era) && { era }),
      ...(typeof weightClass === 'string' &&
        isValidWeightClass(weightClass) && { weightClass }),
      ...(typeof unitType === 'string' &&
        isValidUnitType(unitType) && { unitType }),
      ...(typeof minTonnage === 'string' && {
        minTonnage: parseIntOrUndefined(minTonnage),
      }),
      ...(typeof maxTonnage === 'string' && {
        maxTonnage: parseIntOrUndefined(maxTonnage),
      }),
    };

    // Query units
    const units = isEnabledQueryFlag(includeBV)
      ? filterUnitsByCriteria(
          await getNodeCanonicalUnitService().getIndexWithBV({ family }),
          criteria,
        )
      : await getCanonicalUnitService().query(criteria);

    return res.status(200).json({
      success: true,
      data: units,
      count: units.length,
    });
  } catch (error) {
    sendLoggedSuccessApiError(res, 'Units API error:', error);
    return;
  }
}
