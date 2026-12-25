/**
 * What a campaign pays for each implant, in C-bills, by our ability id. An
 * implant that is not listed is not sold. These are the base costs of MekHQ
 * `ProstheticType.java` at e7adc2c6 (the line of each cost is beside it),
 * without MekHQ's faction, year and legality multipliers.
 */
export const IMPLANT_PRICES = {
  artificial_pain_shunt: 50_000, // :892
  vdni: 1_400_000, // :1168
  bvdni: 2_000_000, // :258
  proto_dni: 2_500_000, // :1140
  ei_implant: 1_500_000, // :696
  comm_implant: 8_000, // :430
  boost_comm_implant: 8_000, // :416
  // The ear (:458) gives it for less than the eye (:514).
  mm_implants: 600_000,
  enh_mm_implants: 17_000_000, // :528
  // The plain ear (:444) gives it for less than the signal ear (:472).
  cyber_imp_audio: 200_000,
  cyber_imp_visual: 650_000, // :486
  cyber_imp_laser: 600_000, // :500
  // Infantry prosthetics. MekHQ's MASC leg (:1008) grants no ability.
  pl_enhanced: 50_000, // :710
  pl_ienhanced: 101_000, // :816
  pl_tail: 60_000, // :724
  pl_extra_limbs: 400_000, // :752
  pl_glider: 90_000, // :790
  pl_flight: 120_000, // :946
  suicide_implants: 250, // :738
  gas_effuser_pheromone: 40_000, // :918
  gas_effuser_toxin: 10_000, // :1154
  // These three need all four limbs done: two arms and two legs.
  dermal_armor: 2 * 450_000 + 2 * 562_500, // :570, :612
  dermal_camo_armor: 2 * 330_000 + 2 * 412_500, // :584, :626
  tsm_implant: 2 * 750_000 + 2 * 937_500, // :598, :640
} as const;

export type ImplantId = keyof typeof IMPLANT_PRICES;

export function isSoldImplant(id: string): id is ImplantId {
  return Object.hasOwn(IMPLANT_PRICES, id);
}
