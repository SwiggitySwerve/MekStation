import { RulesLevel } from '../../enums/RulesLevel';
import { TechBase } from '../../enums/TechBase';
import { ArmorTypeEnum } from '../ArmorType';

export interface Expected {
  readonly type: ArmorTypeEnum;
  readonly name: string;
  readonly tag: string;
  readonly techBase: TechBase;
  readonly rulesLevel: RulesLevel;
  /** 16 x pptMultiplier (ArmorType.java:61,302). */
  readonly pointsPerTon: number;
  /** MiscType.java:1071-1073 returns `criticalSlots`; 1244-1255 for the variable ones. */
  readonly criticalSlots: number;
  /** ArmorType.cost / Standard's 10000 (ArmorType.java:369). */
  readonly costMultiplier: number;
  /** TechAdvancement.java:691-699 prototype-else-production, minus 5 when approximate (:95). */
  readonly introductionYear: number;
  /** BVCalculator.java:1489-1509. */
  readonly bvMultiplier: number;
  /** EquipmentType.java T_ARMOR_*. */
  readonly blkCode: number;
}

export const UNIFORM: readonly Expected[] = [
  {
    // :694-721. cost :706, ppt x0.67 :718, TM rules ref :710 (guess -> Standard,
    // TechAdvancement.java:982-989), TechBase.ALL :711, 2430 approximate :713-714.
    type: ArmorTypeEnum.INDUSTRIAL,
    name: 'Industrial',
    tag: 'INDUSTRIAL',
    techBase: TechBase.INNER_SPHERE,
    rulesLevel: RulesLevel.STANDARD,
    pointsPerTon: 16 * 0.67,
    criticalSlots: 0,
    costMultiplier: 0.5,
    introductionYear: 2425,
    bvMultiplier: 1,
    blkCode: 14,
  },
  {
    // :723-742. cost :729, no ppt multiplier set (1.0), TM :732, TechBase.ALL :733,
    // 2460 not approximate :735-736.
    type: ArmorTypeEnum.HEAVY_INDUSTRIAL,
    name: 'Heavy Industrial',
    tag: 'HEAVY_INDUSTRIAL',
    techBase: TechBase.INNER_SPHERE,
    rulesLevel: RulesLevel.STANDARD,
    pointsPerTon: 16,
    criticalSlots: 0,
    costMultiplier: 1,
    introductionYear: 2460,
    bvMultiplier: 1,
    blkCode: 15,
  },
  {
    // :744-764. cost :749, ppt x0.67 :761, IO:AE rules ref :752 with a production
    // date (guess -> Advanced), IS only :753, prototype DATE_ES 2100 :755 (ITechnology.java:55).
    type: ArmorTypeEnum.PRIMITIVE,
    name: 'Primitive',
    tag: 'PRIMITIVE',
    techBase: TechBase.INNER_SPHERE,
    rulesLevel: RulesLevel.ADVANCED,
    pointsPerTon: 16 * 0.67,
    criticalSlots: 0,
    costMultiplier: 0.5,
    introductionYear: 2100,
    bvMultiplier: 1,
    blkCode: 17,
  },
  {
    // :1078-1103. cost :1083, variable slots :1084 -> 10 (MiscType.java:1250-1251),
    // ppt x0.875 :1100, static Advanced :1097, IS 3090 approximate :1094-1095.
    type: ArmorTypeEnum.IMPACT_RESISTANT,
    name: 'Impact-Resistant',
    tag: 'IMPACT_RESISTANT',
    techBase: TechBase.INNER_SPHERE,
    rulesLevel: RulesLevel.ADVANCED,
    pointsPerTon: 16 * 0.875,
    criticalSlots: 10,
    costMultiplier: 2,
    introductionYear: 3085,
    bvMultiplier: 1,
    blkCode: 25,
  },
  {
    // :1048-1076. cost :1054, variable slots :1055 -> 6 (MiscType.java:1244-1245),
    // ppt x0.625 :1073, static Advanced :1070, IS 3115 approximate :1065-1066,
    // BV x1.1 (BVCalculator.java:1496).
    type: ArmorTypeEnum.HEAT_DISSIPATING,
    name: 'Heat-Dissipating',
    tag: 'HEAT_DISSIPATING',
    techBase: TechBase.INNER_SPHERE,
    rulesLevel: RulesLevel.ADVANCED,
    pointsPerTon: 16 * 0.625,
    criticalSlots: 6,
    costMultiplier: 2.5,
    introductionYear: 3110,
    bvMultiplier: 1.1,
    blkCode: 24,
  },
  {
    // :1105-1134. cost :1110, variable slots :1111 -> 6 (MiscType.java:1244-1245),
    // ppt x0.75 :1131, static Advanced :1128, IS 3100 approximate :1125-1126,
    // BV x1.2 (BVCalculator.java:1495).
    type: ArmorTypeEnum.ANTI_PENETRATIVE_ABLATION,
    name: 'Anti-Penetrative Ablation',
    tag: 'ANTI_PENETRATIVE_ABLATION',
    techBase: TechBase.INNER_SPHERE,
    rulesLevel: RulesLevel.ADVANCED,
    pointsPerTon: 16 * 0.75,
    criticalSlots: 6,
    costMultiplier: 1.5,
    introductionYear: 3095,
    bvMultiplier: 1.2,
    blkCode: 23,
  },
];

// The two Clan variants (constants in ArmorType.clanReactiveReflective.test.ts)

// share their BLK codes with the Inner Sphere members, so they are checked here
// only for the "can be named, nothing uses them" behaviour.
export const ALL_NATIVE_ONLY = [
  ...UNIFORM.map((e) => e.type),
  ArmorTypeEnum.PATCHWORK,
  ArmorTypeEnum.REACTIVE_CLAN,
  ArmorTypeEnum.REFLECTIVE_CLAN,
] as const;
