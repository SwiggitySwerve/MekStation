/**
 * Equipment catalog items without a price of their own, and why, as found by
 * `scripts/unit-cost/compare-equipment.ts` against MegaMek 48fcb2f64.
 */
const listed = (ids: string): readonly string[] => ids.trim().split(/\s+/);

export const UNPRICED_ITEMS: readonly {
  readonly reason: string;
  readonly ids: readonly string[];
}[] = [
  {
    reason: 'MegaMek works the price out from the unit that carries it.',
    ids: listed(`
advanced-fire-control aes antimekgear-registry armoredmotivesystem
autotacticalanalysiscomputer ba-manipulators-cargo-lifter ba-myomer-booster
bacargolifter-registry bamechanicaljumpbooster-registry basic-fire-control
caspardronecontrolsystem caspariidronecontrolsystem clan-masc
clan-partial-wing clan-targeting-computer clarmoredmotivesystem-registry
claw claws clbamyomerbooster-registry clmyomerbooster-registry
cltargeting-computer-registry communications-equipment
directtacticalanalysissystem dronecarriercontrolsystem droneoperatingsystem
eliteshieldedaerosrcs environmental-sealed-chassis
environmental-sealed-chassis-registry environmental-sealing
environmental-sealing-mech flotationhull fullyamphibiouschassis hatchet
headturret improvedcaspardronecontrolsystem
improvedcaspariidronecontrolsystem improvedshieldedaerosrcs
improvedsmartroboticcontrolsystem istargeting-computer-registry ladder lance
lightsail limitedamphibiouschassis masc mash-equipment
mechanical-jump-booster-ba nc3 offroadchassis partial-wing pintle-mount
protomechpartialwing protomek-myomer-booster quadturret quadvee-wheels
retractable-blade shieldedaerosrcs shoulderturret smartroboticcontrolsystem
spikes supercharger sword talons targeting-computer tracks
vehicular-sponson-turret vtoljetbooster
    `),
  },
  {
    reason: 'MegaMek prices it at 0: free, or counted in the cost of the unit.',
    ids: listed(`
alamomissile-registry amphibiouschassis armored-chassis ba-advanced-srm-1
ba-advanced-srm-2 ba-advanced-srm-3 ba-advanced-srm-4 ba-advanced-srm-5
ba-advanced-srm-6 ba-ammo-lrm-1 ba-ammo-lrm-2 ba-ammo-lrm-3 ba-ammo-lrm-4
ba-ammo-lrm-5 ba-srm1 ba-srm2 ba-srm3 ba-srm4 ba-srm5 ba-srm6
bacl-ammo-lrm-3-registry bacl-ammo-lrm-4-registry bacl-ammo-lrm-5-registry
bicyclechassismod bombrlp-registry camo-system-registry cargo
cargo-container-10-tons cargo-registry clan-ammo-protomech-lrm-1
clan-ammo-protomech-lrm-11 clan-ammo-protomech-lrm-12
clan-ammo-protomech-lrm-12-registry clan-ammo-protomech-lrm-13
clan-ammo-protomech-lrm-14 clan-ammo-protomech-lrm-16
clan-ammo-protomech-lrm-17 clan-ammo-protomech-lrm-18
clan-ammo-protomech-lrm-19 clan-ammo-protomech-lrm-2
clan-ammo-protomech-lrm-2-registry clan-ammo-protomech-lrm-3
clan-ammo-protomech-lrm-3-registry clan-ammo-protomech-lrm-4
clan-ammo-protomech-lrm-4-registry clan-ammo-protomech-lrm-6
clan-ammo-protomech-lrm-6-registry clan-ammo-protomech-lrm-7
clan-ammo-protomech-lrm-8 clan-ammo-protomech-lrm-9
clan-ammo-protomech-lrtorpedo-1 clan-ammo-protomech-lrtorpedo-11
clan-ammo-protomech-lrtorpedo-12 clan-ammo-protomech-lrtorpedo-13
clan-ammo-protomech-lrtorpedo-14 clan-ammo-protomech-lrtorpedo-16
clan-ammo-protomech-lrtorpedo-17 clan-ammo-protomech-lrtorpedo-18
clan-ammo-protomech-lrtorpedo-19 clan-ammo-protomech-lrtorpedo-2
clan-ammo-protomech-lrtorpedo-3 clan-ammo-protomech-lrtorpedo-4
clan-ammo-protomech-lrtorpedo-6 clan-ammo-protomech-lrtorpedo-7
clan-ammo-protomech-lrtorpedo-8 clan-ammo-protomech-lrtorpedo-9
clan-ammo-srm-1 clan-ammo-srm-1-registry clan-ammo-srm-3
clan-ammo-srm-3-registry clan-ammo-srm-5 clan-ammo-srm-5-registry
clan-ammo-srtorpedo-1 clan-ammo-srtorpedo-3 clan-ammo-srtorpedo-5
clan-heavy-machine-gun-ammo-proto clan-light-machine-gun-ammo-proto
clan-light-machine-gun-ammo-proto-registry clan-machine-gun-ammo-proto
clan-machine-gun-ammo-proto-registry clan-streak-srm-1
clan-streak-srm-1-ammo-registry clan-streak-srm-3
clan-streak-srm-3-ammo-registry clan-streak-srm-5
clan-streak-srm-5-ammo-registry cllrm2os-registry cllrm3os-registry
cllrm4os-registry clsrm1os-registry clsrm3os-registry clsrm5os-registry
compact-narc-ammo convertiblechassismod cvdunebuggychassis demolition-charge
extended-jump-jet-system externalpowerpickupchassismod
fire-extinguisher-registry girder-club hydrofoilchassismod improved-jump-jet
improved-jump-jet-heavy improved-jump-jet-light improved-jump-jet-medium
industrial-triple-strength-myomer industrial-tsm infantry-bridge-kit
jump-jet jump-jet-ba jump-jet-heavy jump-jet-light jump-jet-medium
light-minesweeper limb-club liquid-storage lithiumfusion lrtorpedo1
lrtorpedo11 lrtorpedo12 lrtorpedo13 lrtorpedo14 lrtorpedo16 lrtorpedo17
lrtorpedo18 lrtorpedo19 lrtorpedo2 lrtorpedo3 lrtorpedo4 lrtorpedo6
lrtorpedo7 lrtorpedo8 lrtorpedo9 machine-gun-bearhunter-ac
machine-gun-bearhunter-aci mech-mechanical-jump-boosters mine
mission-equipment-storage monocyclechassismod mrm-1 mrm-1-os-registry
mrm-1-registry mrm-2 mrm-2-os-registry mrm-2-registry mrm-3
mrm-3-os-registry mrm-3-registry mrm-4 mrm-4-os-registry mrm-4-registry
mrm-5 mrm-5-os-registry mrm-5-registry omnichassismod
primitive-prototype-jump-jet propchassismod protomechjumpjet-registry
prototype-improved-jump-jet prototype-triple-strength-myomer
risc-super-cooled-myomer risclaserpulsemodule snowmobilechassis srmt1os
stolchassismod submersiblechassismod sv-chassis-mod-tractor
sv-chassis-mod-trailer svdunebuggychassis trailer-hitch tree-club tsm
ultralightchassismod umu umu-ba veedropchutereuse vehiclejumpjet
vibro-shovel vstolchassismod vtol-ba
    `),
  },
  {
    reason:
      'Armor is priced by the ton, with the armor of the unit, not as an item.',
    ids: listed(`
reactive-armor stealth-armor
    `),
  },
  {
    reason: 'MegaMek has no such item.',
    ids: listed(`
badropchutereuse
    `),
  },
];

/**
 * What MegaMek prices at 0, by the name a unit file writes (lower case, letters
 * and digits only), for each calculator that has to skip it.
 */
export const FREE_NAMES = {
  /** 'Mech critical slots: the RISC module and the chain drapes (MiscType.java). */
  mechItems: /^isrisclaserpulsemodule$|^chaindrape(apron|cape|poncho)$/,
  /** MiscType.java, its default cost. */
  battleArmorItems:
    /^(camosystem|missionequipmentstorage|machinegunbearhunterac)$/,
  /** Battle armor rounds (common/equipment/AmmoType.java:14756). */
  battleArmorRounds:
    /^(baadvancedsrm|basrm|baclammolrm|isbaammolrm|ismrm|bacompactnarcammo)/,
  /**
   * ProtoMech LRM, SRM 1, 3 and 5, their Streaks and Proto machine guns
   * (common/equipment/AmmoType.java, its default cost).
   */
  protoMechRounds:
    /^clanammoprotomechlrm|^clanammosrm[135]\d|machinegunammoproto|^clanstreaksrm[135]ammo/,
} as const;

/** Catalog items whose price is not MegaMek's, and where it comes from. */
export const OTHER_PRICES: readonly {
  readonly reason: string;
  readonly ids: readonly string[];
}[] = [
  {
    // MekHQ parts/equipment/HeatSink.java:71-77.
    reason:
      'A spare heat sink costs what MekHQ asks; MegaMek counts them with the engine.',
    ids: listed(`
      single-heat-sink double-heat-sink clan-double-heat-sink laser-heat-sink
    `),
  },
  {
    reason:
      'Priced on the entry of the same id in miscellaneous/other.json; physical.json has no price field.',
    ids: listed('mace flail wrecking-ball'),
  },
  {
    reason: 'MegaMek has no such item; the price is the catalog’s own.',
    ids: listed(`
      improved-small-laser improved-medium-laser vintage-bulletproof-vest
      vintage-bomb-suit
    `),
  },
];
