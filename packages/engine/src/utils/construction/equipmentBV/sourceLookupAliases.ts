import { resolvePinnedLegacySizedEquipment } from '@/utils/equipment/equipmentSize';

import registryRouting from '../../../../../../public/data/equipment/registry-routing.json';

/**
 * PrototypeRL10/15/20.java:55-57,67 (MegaMek 48fcb2f64): their own records with
 * 15, 18 and 19 BV, not the production RL/10, RL/15 and RL/20 (18, 23, 24 BV).
 */
const PROTOTYPE_ROCKET_LAUNCHERS: Readonly<Record<string, string>> = {
  'prototype rocket launcher 10': 'clrocketlauncher10prototype-registry',
  'prototype-rocket-launcher-10': 'clrocketlauncher10prototype-registry',
  'rocket-launcher-10-pp': 'clrocketlauncher10prototype-registry',
  clrocketlauncher10prototype: 'clrocketlauncher10prototype-registry',
  'prototype rocket launcher 15': 'clrocketlauncher15prototype-registry',
  'prototype-rocket-launcher-15': 'clrocketlauncher15prototype-registry',
  'rocket-launcher-15-pp': 'clrocketlauncher15prototype-registry',
  clrocketlauncher15prototype: 'clrocketlauncher15prototype-registry',
  'prototype rocket launcher 20': 'rocketlauncher20prototype-registry',
  'prototype-rocket-launcher-20': 'rocketlauncher20prototype-registry',
  'rocket-launcher-20-pp': 'rocketlauncher20prototype-registry',
  clrocketlauncher20prototype: 'rocketlauncher20prototype-registry',
};

/** Native lookup names and converter spellings with exact BV catalog identities. */
export const SOURCE_LOOKUP_ALIASES: Readonly<Record<string, string>> = {
  ...PROTOTYPE_ROCKET_LAUNCHERS,
  // LongTomCannon.java:60-73, CLChemicalLaserMedium.java:56-74,
  // ISRISCHyperLaser.java:70-83, InfantrySupportWireGuidedMissileWeapon.java:57-64.
  'long-tom-cannon': 'long-tom',
  'medium-chemical-laser': 'clan-medium-chemical-laser',
  'risc-hyper-laser': 'isrischyperlaser-registry',
  'wire-guided-missile-launcher': 'wire-guided-missile-launcher-registry',
  // FU-101: the MTF crit token of ISFluidGun (48fcb2f6: 6 BV, 2 t, 2 slots).
  'is fluid gun': 'fluid-gun',
  // Pinned EquipmentType lookup names; preserve the registered variant.
  'clapgaussrifle-ammo': 'apgaussrifle',
  'autocannon/2': 'ac-2',
  'autocannon/5': 'ac-5',
  'autocannon/10': 'ac-10',
  'autocannon/20': 'ac-20',
  'light auto cannon/2': 'lac-2',
  'light auto cannon/5': 'lac-5',
  'hyper velocity auto cannon/2': 'hyper-velocity-auto-cannon-2',
  'hyper velocity auto cannon/5': 'hyper-velocity-auto-cannon-5',
  'hyper velocity auto cannon/10': 'hyper-velocity-auto-cannon-10',
  // ISHVAC2.java:60, ISHVAC5.java:60, ISHVAC10.java:61.
  ishvac2: 'hyper-velocity-auto-cannon-2',
  ishvac5: 'hyper-velocity-auto-cannon-5',
  ishvac10: 'hyper-velocity-auto-cannon-10',
  'binary laser (blazer) cannon': 'blazer-cannon',
  'tsemp cannon': 'tsemp-cannon',
  bajumpjet: 'jump-jet-ba',
  bajumpbooster: 'jump-booster-ba',
  bapartialwing: 'partial-wing-ba',
  baparafoil: 'parafoil',
  bavtol: 'vtol-ba',
  baumu: 'umu-ba',
  'armored chassis': 'armored-chassis',
  'fed-suns-infantry-kit-3067+': 'fed-suns-infantry-kit-3067',
  'free-worlds-league-infantry-kit-3035+':
    'free-worlds-league-infantry-kit-3035',
  'lyran-alliance-lyran-commonwealth-3060+-infantry-kit':
    'lyran-alliance-lyran-commonwealth-3060-infantry-kit',
  'clothing,-fatigues-civilian-non-armored':
    'clothing-fatigues-civilian-non-armored',
  'environment-suit,-hostile': 'environment-suit-hostile',
  'ballistic-plate,-standard': 'ballistic-plate-standard',
  'environment-suit,-marine': 'environment-suit-marine',
  'flak,-standard': 'flak-standard',
  'clothing,-leather-synthetic-hide': 'clothing-leather-synthetic-hide',
  'spacesuit,-combat': 'spacesuit-combat',
  'ablative-flak,-concealed': 'ablative-flak-concealed',
  'myomer,-vest': 'myomer-vest',
  'ba-compact-narc-ammo': 'compact-narc-ammo',
  // weapons/battleArmor/clan/CLBARecoillessRifle{Light,Medium,Heavy}.java:59-65
  'clbalight recoilless rifle': 'balight-recoilless-rifle',
  clbalightrecoillessrifle: 'balight-recoilless-rifle',
  isbalightrecoillessrifle: 'balight-recoilless-rifle',
  'islight recoilless rifle': 'balight-recoilless-rifle',
  'isbalight recoilless rifle': 'balight-recoilless-rifle',
  'clbamedium recoilless rifle': 'bamedium-recoilless-rifle',
  clbamediumrecoillessrifle: 'bamedium-recoilless-rifle',
  isbamediumrecoillessrifle: 'bamedium-recoilless-rifle',
  'is ba medium recoilless rifle': 'bamedium-recoilless-rifle',
  'isbamedium recoilless rifle': 'bamedium-recoilless-rifle',
  'clbaheavy recoilless rifle': 'baheavy-recoilless-rifle',
  clbaheavyrecoillessrifle: 'baheavy-recoilless-rifle',
  isbaheavyrecoillessrifle: 'baheavy-recoilless-rifle',
  'isheavy recoilless rifle': 'baheavy-recoilless-rifle',
  'isbaheavy recoilless rifle': 'baheavy-recoilless-rifle',
  // Converter slugs for ISRifle{Light,Medium,Heavy}.java
  // "Rifle (Cannon, ...)", 48fcb2f64.
  'light-rifle': 'rifle-cannon-light',
  'medium-rifle': 'rifle-cannon-medium',
  'heavy-rifle': 'rifle-cannon-heavy',
  // Converter slugs for AmmoType.java "IS Heavy Flamer Ammo" (:6043-6052) and
  // "Taser Ammo" (:12270-12278).
  'is-heavy-flamer-ammo': 'is-heavy-flamer-ammo-registry',
  'taser-ammo': 'taser-ammo-registry',
  // Converter slug (`pt:size:1.0` stripped) for the infantry
  // "Gauss Rifle, Light (King David)"
  // (InfantrySupportKingDavidLightGaussRifleWeapon.java:65-73, 4.87 BV).
  'gauss-rifle,-light-king-david': 'gauss-rifle-light-king-david-registry',
  // The infantry "Machine Gun (Light)" (InfantrySupportMGLightWeapon.java:64-72,
  // 1.5 BV): its native name and converter slug. The name is that item's internal
  // name, so EquipmentType.get (EquipmentType.java:888-896) finds it before the
  // battle-armor gun that only displays it (CLBAMGLight.java:56-57, internal
  // name CLBALightMG), whatever the unit is.
  'machine gun (light)': 'machine-gun-light-registry',
  'machine-gun-light': 'machine-gun-light-registry',
  // FU-101: the MTF crit token of Clan Mech Mortar-4 (48fcb2f6), which the
  // general normalizer shortens to "clan mech mortar".
  'clan mech mortar-4': 'clan-mech-mortar-4',
  // Lookup name of ISMASS (MiscType.java:4947-4950, 48fcb2f6), which the
  // general normalizer leaves as "clan mass".
  'clan mass': 'mass',
  // FU-101 crit tokens with an existing record of Java's values (48fcb2f64):
  // CLERPulseLaserSmall.java:59 (36 BV, 1.5 t), ISMekTaser.java:70 (40 BV, 4 t),
  // AmmoType.java:13938 / :14120 / :10867.
  clersmallpulselaser: 'clan-er-small-pulse-laser',
  'mek taser': 'battlemech-taser',
  climpammoac5: 'impammoac5',
  climpgaussammo: 'impgaussammo',
  'isinarc explosive pods': 'inarc-explosive-pods',
  // Look-up unit files (48fcb2f64). ISBARL3.java:56 is "Rocket Launcher 3".
  isbarl3: 'rl3',
  // The catalog holds one record for the IS and Clan shaped charge bins, which
  // agree in shots and BV (AmmoType.java, "Clan Ammo SC Mortar-1" and "-2").
  'clan-ammo-sc-mortar-1': 'is-ammo-sc-mortar-1-registry',
  'clan-ammo-sc-mortar-2': 'is-ammo-sc-mortar-2-registry',
  // An Artemis-capable bin has its plain bin's BV (AmmoType.java:16641); these
  // racks have no record of their own.
  'clan-ammo-lrm-5-clan-artemis-capable': 'clan-ammo-lrm-5-registry',
  'clan-ammo-lrm-5-clan-artemis-v-capable': 'clan-ammo-lrm-5-registry',
  'is-ammo-srm-2-artemis-capable': 'ammo-srm-2',
  'clan-ammo-srm-2-clan-artemis-capable': 'clan-ammo-srm-2-registry',
  'clan-ammo-srm-2-clan-artemis-v-capable': 'clan-ammo-srm-2-registry',
  'clan-ammo-srm-4-clan-artemis-v-capable': 'clan-ammo-srm-4-registry',
  'clan-ammo-srm-6-clan-artemis-v-capable': 'clan-ammo-srm-6-registry',
  'is-ammo-mml-3-lrm-artemis-capable': 'is-ammo-mml-3-lrm-registry',
  'is-ammo-mml-3-srm-artemis-capable': 'is-ammo-mml-3-srm-registry',
};

/** Exact native identities at MegaMek 48fcb2f6; FU-79 IDENTITY-REVIEW.md. */
const NATIVE_IDENTITY_CORRECTIONS: Readonly<Record<string, string>> = {
  clerflamer: 'clan-er-flamer',
  'is heavy machine gun ammo': 'heavy-machine-gun-ammo-full',
  'is light machine gun ammo': 'light-machine-gun-ammo-full',
  'is machine gun ammo': 'ammo-mg-full',
  'is narc beacon': 'narc',
  iserflamer: 'er-flamer',
  isnarcbeacon: 'narc',
  novacews: 'nova-combined-electronic-warfare-system-cews',
  // MiscType.java:6192-6193: a registered lookup name of NovaCEWS.
  'nova cews': 'nova-combined-electronic-warfare-system-cews',
  // EquipmentTypeLookup.java:342: the internal name the BLK files use; the
  // catalog entry is named "...Non-BattleArmor)" (MiscType.java:7694-7703).
  'manipulator (non-mech/non-battle armor)':
    'manipulator-non-mech-non-battlearmor',
  'small vsp laser': 'small-vsp-laser',
  'is lb 10-x ac ammo': 'lb-10-x-ammo',
  'is lb 2-x ac ammo': 'lb-2-x-ammo',
  'is lb 20-x ac ammo': 'lb-20-x-ammo',
  'is lb 5-x ac ammo': 'lb-5-x-ammo',
  // ISMekMortar8.java (10 t, 5 slots; 48fcb2f64). The general normalizer shortens
  // the name to "is mech mortar", and unit tech base would swap the legacy record
  // for the 5 t Clan one. IS Mech Mortar-4 has the same gap, but only
  // owner-excluded `ge` sources use it.
  'is mech mortar-8': 'mech-mortar-8',
  // MiscType.java:8774-8776: registered lookup name of Communications Equipment.
  commsgear: 'communications-equipment',
  'is streak srm 2 ammo': 'streak-srm-ammo',
  ...PROTOTYPE_ROCKET_LAUNCHERS,
  rocketlauncher20prototype: 'rocketlauncher20prototype-registry',
};

export interface IRetiredEquipment {
  /** The id of the record that remains. */
  readonly id: string;
  readonly isAmmo: boolean;
}

const RETIRED_EQUIPMENT = new Map<string, IRetiredEquipment>(
  Object.entries(registryRouting.retiredIds).flatMap(([kind, ids]) =>
    Object.entries(ids).map(
      ([old, id]) => [old, { id, isAmmo: kind === 'ammunition' }] as const,
    ),
  ),
);

/**
 * The catalog held some items twice. The id of the removed record is another
 * name for the one that remains, so saved designs, campaigns and battles that
 * hold it still load. A bin can share the remaining id with its launcher
 * (`clan-streak-srm-2`): read `isAmmo` before choosing the record.
 */
export const retiredEquipment = (id: string): IRetiredEquipment | undefined =>
  RETIRED_EQUIPMENT.get(id.toLowerCase().trim());

/** The id an item has today, for tables keyed by equipment id. */
export const currentEquipmentId = (id: string): string =>
  retiredEquipment(id)?.id ?? id;

const saysAmmo = (id: string) => id.includes('ammo');
const AMMO_MOUNT_IDS = new Map(
  [...RETIRED_EQUIPMENT].flatMap(([old, { id, isAmmo }]) =>
    isAmmo && !saysAmmo(id) ? [[id, old] as const] : [],
  ),
);

/**
 * The id for a mount that keeps no category beside it. Ten bins, such as
 * `apgaussrifle`, do not say that they are ammunition; their retired ids do.
 */
export const bareMountId = (id: string, isAmmo: boolean): string =>
  (isAmmo ? AMMO_MOUNT_IDS.get(id) : undefined) ?? id;

/** Native identity precedes fuzzy aliases and unit-tech preferences. */
export function nativeIdentityId(name: string): string | undefined {
  const key = name.toLowerCase().trim();
  if (Object.prototype.hasOwnProperty.call(NATIVE_IDENTITY_CORRECTIONS, key)) {
    return NATIVE_IDENTITY_CORRECTIONS[key];
  }
  const retired = retiredEquipment(key);
  if (retired) return retired.id;
  const sized = resolvePinnedLegacySizedEquipment(key);
  // MiscType.java:8603-8629 registers each cargo size by name. Keep its
  // existing registry identity while the size owner measures the mount.
  return sized?.canonicalId === 'cargo' ? undefined : sized?.canonicalId;
}
