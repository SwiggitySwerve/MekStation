/**
 * Infantry weapon traits absent from the equipment catalog. Each citation is
 * pinned to MegaMek 48fcb2f64a1b. Compute.java:1317,1836-1865 tests the
 * close-range flags and crew size; InfantryWeaponHandler.java:270-275 reads
 * F_INF_NONPENETRATING. The damage-cap modifier is computed independently.
 */
interface IInfantryFireTraits {
  readonly pointBlank?: true;
  readonly encumbered?: true;
  readonly burst?: true;
  readonly tag?: true;
  readonly nonPenetrating?: true;
}

const traits: Readonly<Record<string, IInfantryFireTraits>> = {
  'aa-weapon-mk-2-man-portable-registry': { encumbered: true }, // InfantrySupportMk2PortableAAWeapon.java:79
  'autocannon-bearhunter-superheavy-registry': {
    encumbered: true,
    burst: true,
  }, // InfantrySupportClanBearhunterAutocannonWeapon.java:74,77
  'autocannon-semi-portable-registry': { encumbered: true }, // InfantrySupportPortableAutocannonWeapon.java:77
  'blade-dagger-knife-bayonet-registry': { pointBlank: true }, // InfantryArchaicDaggerWeapon.java:74
  'blade-vibro-blade-registry': { pointBlank: true }, // InfantryArchaicVibroBladeWeapon.java:73
  'blade-vibro-katana-registry': { pointBlank: true }, // InfantryArchaicVibroKatanaWeapon.java:73
  'flamer-heavy-registry': { encumbered: true }, // InfantrySupportHeavyFlamerWeapon.java:75
  'flamer-man-portable-registry': { encumbered: true }, // InfantrySupportPortableFlamerWeapon.java:74,77
  'gauss-cannon-grand-mauler-registry': { encumbered: true }, // InfantrySupportGrandMaulerGaussCannonWeapon.java:73,76
  'gauss-rifle-gungnir-heavy-support-registry': { encumbered: true }, // InfantrySupportGungnirHeavyGaussWeapon.java:69
  'gauss-rifle-light-david-registry': { encumbered: true }, // InfantrySupportDavidLightGaussRifleWeapon.java:72,75
  'gauss-rifle-light-king-david-registry': { encumbered: true }, // InfantrySupportKingDavidLightGaussRifleWeapon.java:77
  'gauss-rifle-thunderstroke-registry': { encumbered: true }, // InfantryRifleThunderstrokeWeapon.java:73
  'gauss-rifle-tsunami-heavy-registry': { encumbered: true }, // InfantrySupportTsunamiHeavyGaussRifleWeapon.java:73,76
  'infantryfederatedbarrettm42b-registry': { burst: true }, // InfantryRifleFederatedBarrettM42BWeapon.java:66
  'infantryfederatedbarrettm61a-registry': { burst: true }, // InfantryRifleFederatedBarrettM61ALaserWeapon.java:66
  'infantryheavygrenadelauncher-registry': { encumbered: true }, // InfantrySupportHeavyGrenadeLauncherWeapon.java:72,75
  'infantryheavygrenadelauncherinferno-registry': { encumbered: true }, // InfantrySupportHeavyGrenadeLauncherInfernoWeapon.java:73,78
  'infantryheavymortar-registry': { encumbered: true }, // InfantrySupportMortarHeavyWeapon.java:78
  'infantryheavysrm-registry': { encumbered: true }, // InfantrySupportSRMHeavyWeapon.java:80
  'infantryhrr-registry': { encumbered: true }, // InfantrySupportRecoillessRifleHeavyWeapon.java:76
  'infantrylightmortar-registry': { encumbered: true }, // InfantrySupportMortarLightWeapon.java:78
  'infantrylrm-registry': { encumbered: true }, // InfantrySupportLRMWeapon.java:76
  'infantrylrr-registry': { encumbered: true }, // InfantrySupportRecoillessRifleLightWeapon.java:73,76
  'infantrymrr-registry': { encumbered: true }, // InfantrySupportRecoillessRifleMediumWeapon.java:76
  'infantrystandardsrm-registry': { encumbered: true }, // InfantrySupportSRMStandardWeapon.java:81,84
  'infantrytag-registry': { encumbered: true, tag: true }, // InfantrySupportTAGWeapon.java:68
  'laser-hellbore-assault-registry': { encumbered: true }, // InfantrySupportHellboreAssaultLaserWeapon.java:73,76
  'laser-rifle-mauser-1200-lss-registry': { burst: true }, // InfantryRifleMauser1200LSSWeapon.java:66
  'laser-rifle-mauser-960-registry': { burst: true }, // InfantryRifleMauser960LaserWeapon.java:66
  'laser-rifle-mauser-iic-ias-registry': { encumbered: true, burst: true }, // InfantryRifleClanMauserIICIASWeapon.java:74
  'machine-gun-portable-registry': { encumbered: true, burst: true }, // InfantrySupportMGPortableWeapon.java:73,74
  'machine-gun-semi-portable-registry': { encumbered: true, burst: true }, // InfantrySupportMGSemiPortableWeapon.java:73,74,75
  'machine-gun-support-registry': { encumbered: true, burst: true }, // InfantrySupportMGSupportWeapon.java:73,75
  'ceres-arms-crowdbuster-registry': { nonPenetrating: true }, // InfantryShotgunCeresCrowdbusterWeapon.java:72
  'needler-pistol-registry': { nonPenetrating: true }, // InfantryPistolNeedlerPistolWeapon.java:71
  'needler-rifle-m-g-flechette-registry': { nonPenetrating: true }, // InfantryRifleMGFlechetteNeedlerWeapon.java:66
  'needler-rifle-registry': { nonPenetrating: true }, // InfantryRifleNeedlerWeapon.java:71
  'needler-rifle-shredder-heavy-registry': { nonPenetrating: true }, // InfantryRifleShredderHeavyNeedlerWeapon.java:73
  'needler-support-firedrake-registry': { encumbered: true }, // InfantrySupportFiredrakeNeedlerWeapon.java:78
  'particle-cannon-semi-portable-registry': { encumbered: true }, // InfantrySupportSemiPortablePPCWeapon.java:76
  'particle-cannon-support-registry': { encumbered: true }, // InfantrySupportHeavyPPCWeapon.java:76
  'plasma-rifle-man-portable-registry': { encumbered: true }, // InfantrySupportPortablePlasmaWeapon.java:74,79
  'sonic-stunner-registry': { nonPenetrating: true }, // InfantryPistolSonicStunnerWeapon.java:72
  'stunstick-registry': { pointBlank: true, nonPenetrating: true }, // InfantryArchaicStunstickWeapon.java:72
  'support-laser-er-heavy-clan-registry': { encumbered: true }, // InfantrySupportClanERHeavyLaserWeapon.java:76
  'support-laser-er-is-registry': { encumbered: true }, // InfantrySupportERLaserWeapon.java:76
  'support-laser-er-semi-portable-registry': { encumbered: true }, // InfantrySupportClanSemiPortableERLaserWeapon.java:76
  'support-laser-heavy-registry': { encumbered: true }, // InfantrySupportHeavyLaserWeapon.java:76
  'support-laser-registry': { encumbered: true }, // InfantrySupportLaserWeapon.java:76
  'support-laser-semi-portable-registry': { encumbered: true }, // InfantrySupportSemiPortableLaserWeapon.java:75
  'support-ppc-snub-nose-registry': { encumbered: true }, // InfantrySupportSnubNoseSupportPPCWeapon.java:69
  'support-pulse-laser-registry': { encumbered: true, burst: true }, // InfantrySupportPulseLaserWeapon.java:73,76
  'tranq-gun-registry': { nonPenetrating: true }, // InfantryPistolTranqGunWeapon.java:71
  'wire-guided-missile-launcher-registry': { encumbered: true }, // InfantrySupportWireGuidedMissileWeapon.java:69
};

export function infantryFireTraits(id: string): IInfantryFireTraits {
  return traits[id] ?? {};
}
