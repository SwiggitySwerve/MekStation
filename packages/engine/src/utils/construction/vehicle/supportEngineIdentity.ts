import {
  JAVA_DATE_ES,
  JAVA_DATE_PS,
} from '@/types/construction/ArmorIntroduction';

/**
 * Support-vehicle (`Engine.SUPPORT_VEE_ENGINE`) intro dates and short names
 * (`Engine.java:245-259,518-524,957-1101` at `48fcb2f64a1b3f2d575707ce5653dad64927b587`).
 *
 * All 10 valid support-vehicle engines carry `TechBase.ALL`, omit the rating
 * prefix in `Engine.getShortEngineName()`, and never set `Engine.LARGE_ENGINE`
 * (`Engine.java:259`). Non-support engine types (`XL`, `XXL`, `LIGHT`, `COMPACT`)
 * fail `Engine.isValidEngine()` (`Engine.java:245-253`), setting `engineType = -1`
 * so `TestEntity.hasIncorrectIntroYear` emits no intro-year error for them.
 */
const SUPPORT_ENGINES: Readonly<
  Record<string, { readonly name: string; readonly year: number }>
> = {
  FUSION: { name: 'Fusion', year: JAVA_DATE_ES }, // SUPPORT_FUSION_TA :993-997,1029-1030
  FISSION: { name: 'Fission', year: JAVA_DATE_ES }, // SUPPORT_FISSION_TA :987-991,1081-1082
  MAGLEV: { name: 'MagLev', year: JAVA_DATE_ES }, // SUPPORT_MAGLEV_TA :999-1003,1086-1087
  ICE: { name: 'ICE', year: JAVA_DATE_PS }, // SUPPORT_ICE_TA :963-967,1019-1020
  FUEL_CELL: { name: 'Fuel Cell', year: JAVA_DATE_PS }, // SUPPORT_FUEL_CELL_TA :975-979,1067-1068
  STEAM: { name: 'Steam', year: JAVA_DATE_PS }, // SUPPORT_STEAM_TA :957-961,1088-1089
  BATTERY: { name: 'Battery', year: JAVA_DATE_PS }, // SUPPORT_BATTERY_TA :969-973,1090-1091
  SOLAR: { name: 'Solar', year: JAVA_DATE_PS }, // SUPPORT_SOLAR_TA :981-985,1092-1093
  NONE: { name: 'None', year: JAVA_DATE_PS }, // SUPPORT_NONE_TA :1005-1009,1094-1095
  EXTERNAL: { name: 'External', year: JAVA_DATE_PS }, // SUPPORT_EXTERNAL_TA :1011-1014,1096-1097
};

/** The native support engine set is wider than the subset with a local mass model. */
export function supportEngineInfo(
  name: string,
): (typeof SUPPORT_ENGINES)[string] | undefined {
  return Object.hasOwn(SUPPORT_ENGINES, name)
    ? SUPPORT_ENGINES[name]
    : undefined;
}
