/**
 * Stable component-layer re-export of the shared pure unit mass formatting owner.
 *
 * Domain/service layers (such as record-sheet rendering) import directly from
 * `@/utils/physical/unitMassFormatting` to avoid component dependencies.
 */
export {
  formatKilograms,
  formatNativeUnitMass,
  formatOptionalNativeKilograms,
  getNativeMassLabel,
  smallSupportMassContextFromRecord,
  usesSmallSupportKilogramReadout,
  type SmallSupportMassContext,
} from '@/utils/physical/unitMassFormatting';
