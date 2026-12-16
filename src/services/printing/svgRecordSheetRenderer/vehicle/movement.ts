import type { IVehicleRecordSheetData } from '@/types/printing';

/**
 * @spec openspec/specs/record-sheet-export/spec.md
 * MegaMekLab 62bf19360382049e2e6a1e8f24e859e27bdc5878,
 * PrintTank.java:175-180 omits the entire Jumping line at zero.
 */
export function vehicleJumpMP(
  data: IVehicleRecordSheetData,
): number | undefined {
  return data.jumpMP !== undefined && data.jumpMP > 0 ? data.jumpMP : undefined;
}
