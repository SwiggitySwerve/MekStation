/**
 * @spec openspec/specs/record-sheet-export/spec.md
 * MegaMekLab 62bf19360382049e2e6a1e8f24e859e27bdc5878,
 * PrintTank.java:173-174 and PrintAero.java:158-163.
 */
import { blkConstructionEngineName } from '@/services/conversion/blkEngineIdentity';
import {
  javaShortEngineName,
  type VehicleEngineType,
} from '@/types/construction/EngineType';
import { supportEngineInfo } from '@/utils/construction/vehicle/supportEngineIdentity';

/** Name the selected engine without deriving a second rating or a tech date. */
export function recordSheetEngineDescription(
  type: VehicleEngineType | undefined,
  rating: number | undefined,
  support: boolean,
): string | undefined {
  if (type === undefined) return undefined;
  const name = blkConstructionEngineName(type);
  if (support) return supportEngineInfo(name)?.name;
  if (rating === undefined || !Number.isFinite(rating)) return undefined;
  return javaShortEngineName(name, rating);
}
