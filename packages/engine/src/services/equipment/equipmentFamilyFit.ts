/**
 * Which families an equipment picker keeps an item from: the only owner of that
 * answer beside the catalog's `allowedUnitTypes`.
 *
 * Many catalog records have no `allowedUnitTypes`, and a missing list means
 * "not described". The pickers read it as "fits every unit", so battle armor was
 * offered 'Mech computers. This table holds the families for which MegaMekLab
 * 62bf193 answers no: MekUtil.isMekEquipment and isMekWeapon,
 * TankUtil.isTankEquipment, AeroUtil.isAeroEquipment,
 * BattleArmorUtil.isBAEquipment, ProtoMekUtil.isProtoMekEquipment and, for
 * ammunition, UnitUtil.canUseAmmo (UnitUtil.java:1791-1801), over the flags of
 * MegaMek 48fcb2f64. It also names items whose list is too wide, because a
 * weapon flag alone does not say capital weapon or battle armor rack.
 *
 * Only the pickers read it. Weight and legality checks read `allowedUnitTypes`,
 * so a stored design keeps every item it has. An item that an official unit of
 * the family carries is never kept from that family.
 */

import { type IEquipmentItem, EquipmentCategory } from '@/types/equipment';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { isProtoMechCatalogEquipment } from '@/utils/construction/protomech/equipmentLegality';

type Exclusion = readonly [families: readonly UnitType[], ids: string];

const MECHS = [UnitType.BATTLEMECH, UnitType.OMNIMECH, UnitType.INDUSTRIALMECH];
const VEHICLES = [UnitType.VEHICLE, UnitType.VTOL, UnitType.SUPPORT_VEHICLE];
const GROUND = [...MECHS, ...VEHICLES];
const AERO = [
  UnitType.AEROSPACE,
  UnitType.CONVENTIONAL_FIGHTER,
  UnitType.SMALL_CRAFT,
];

/** AmmoType.F_BATTLEARMOR: battle armor loads this ammunition, others do not. */
const BATTLE_ARMOR_AMMO = idSet(`
    ba-advanced-srm-1 ba-advanced-srm-2 ba-advanced-srm-3 ba-advanced-srm-4
    ba-advanced-srm-5 ba-advanced-srm-6 ba-ammo-lrm-1 ba-ammo-lrm-2
    ba-ammo-lrm-3 ba-ammo-lrm-4 ba-ammo-lrm-5 ba-srm1 ba-srm2 ba-srm3 ba-srm4
    ba-srm5 ba-srm6 bacl-ammo-lrm-3-registry bacl-ammo-lrm-4-registry
    bacl-ammo-lrm-5-registry clan-torpedo-lrm5 compact-narc-ammo
    isbatubeartilleryammo-registry mrm-1 mrm-2 mrm-3 mrm-4 mrm-5
`);

/** Official battle armor carries it although it lacks the flag. */
const SHARED_WITH_BATTLE_ARMOR = 'taser-ammo-registry';

const AMMO_EXCLUSIONS = byId([
  // AmmoType.F_PROTOMEK.
  [
    [...GROUND, ...AERO],
    `
    clan-heavy-machine-gun-ammo-proto clan-machine-gun-ammo-proto
    clan-streak-lrm-1 clan-streak-lrm-11 clan-streak-lrm-12 clan-streak-lrm-13
    clan-streak-lrm-14 clan-streak-lrm-16 clan-streak-lrm-17
    clan-streak-lrm-18 clan-streak-lrm-19 clan-streak-lrm-2 clan-streak-lrm-3
    clan-streak-lrm-4 clan-streak-lrm-6 clan-streak-lrm-7 clan-streak-lrm-8
    clan-streak-lrm-9
    `,
  ],
  // AmmoType.canAeroUse, AmmoType.java:2374: no special munitions.
  [
    AERO,
    `
    ammo-lrm-10-primitive-semi-guided ammo-lrm-10-semi-guided
    ammo-lrm-15-primitive-semi-guided ammo-lrm-15-semi-guided
    ammo-lrm-20-primitive-semi-guided ammo-lrm-20-semi-guided
    ammo-lrm-5-primitive-semi-guided ammo-lrm-5-semi-guided
    ammo-mml-3-lrm-semi-guided ammo-mml-3-srm-ax ammo-mml-5-lrm-semi-guided
    ammo-mml-5-srm-ax ammo-mml-7-lrm-semi-guided ammo-mml-7-srm-ax
    ammo-mml-9-lrm-semi-guided ammo-mml-9-srm-ax ammo-srm-2-ax
    ammo-srm-2-primitive-ax ammo-srm-4-ax ammo-srm-4-primitive-ax
    ammo-srm-6-ax ammo-srm-6-primitive-ax ammo-thunderbolt-10-semi-guided
    ammo-thunderbolt-15-semi-guided ammo-thunderbolt-20-semi-guided
    ammo-thunderbolt-5-semi-guided clan-ammo-iatm-12-iiw clan-ammo-iatm-12-imp
    clan-ammo-iatm-3-iiw clan-ammo-iatm-3-imp clan-ammo-iatm-6-iiw
    clan-ammo-iatm-6-imp clan-ammo-iatm-9-iiw clan-ammo-iatm-9-imp
    clan-lb-10-x-ac clan-lb-2-x-ac clan-lb-20-x-ac clan-lb-5-x-ac
    clarrowivhomingammo-registry enhancedlrm10-semi-guided
    enhancedlrm15-semi-guided enhancedlrm20-semi-guided
    enhancedlrm5-semi-guided inarc-ecm-pods inarc-explosive-pods
    inarc-haywire-pods inarc-nemesis-pods is-ammo-lrm-10-narc-capable-registry
    is-ammo-mml-7-lrm-narc-capable-registry
    is-ammo-mml-7-srm-narc-capable-registry
    is-ammo-srm-2-narc-capable-registry is-ammo-srm-4-narc-capable-registry
    is-ammo-srm-6-narc-capable-registry is-lb-5-x-ac-ammo-registry
    isarrowivclusterammo-registry lb-10-x-ammo
    lb-2-x-cluster-ammo-thb lb-20-x-ammo lb-20-x-cluster-ammo-thb
    lb-5-x-cluster-ammo-thb narc-explosivepods
    ac-2-ap-ammo ac-2-precision-ammo ac-5-ap-ammo lb-2-x-ammo lb-5-x-ammo
    lrm-fragmentation-ammo lrm-swarm-ammo lrm-thunder-ammo
    srm-fragmentation-ammo srm-inferno-ammo srm-tandem-charge-ammo
    `,
  ],
  // As above, but an official support aircraft, a Conventional Fighter here,
  // carries it (Zugvogel Omni Support Aircraft A).
  [
    [UnitType.AEROSPACE, UnitType.SMALL_CRAFT],
    `
    is-lb-2-x-ac-ammo-registry
    `,
  ],
  // As above, but official small craft carry it.
  [
    [UnitType.AEROSPACE, UnitType.CONVENTIONAL_FIGHTER],
    `
    isarrowivhomingammo-registry
    `,
  ],
  // AeroUtil:156-159.
  [
    [UnitType.SMALL_CRAFT],
    `
    coolant-pod-registry
    `,
  ],
]);

const ITEM_EXCLUSIONS = byId([
  // ProtoMech rack sizes, capital weapons and vehicle-only items.
  [
    [...GROUND, ...AERO, UnitType.BATTLE_ARMOR],
    `
    alamomissile-registry capital-missile-launcher-ar10-launcher-registry
    capital-missile-launcher-barracuda-registry
    capital-missile-launcher-killer-whale-registry
    capital-missile-launcher-kraken-registry
    capital-missile-launcher-white-shark-registry fire-extinguisher-registry
    lrtorpedo1 lrtorpedo11 lrtorpedo12 lrtorpedo13 lrtorpedo14 lrtorpedo16
    lrtorpedo17 lrtorpedo18 lrtorpedo19 lrtorpedo2 lrtorpedo3 lrtorpedo4
    lrtorpedo6 lrtorpedo7 lrtorpedo8 lrtorpedo9
    naval-autocannon-nac-10-registry naval-autocannon-nac-20-registry
    naval-autocannon-nac-25-registry naval-autocannon-nac-30-registry
    naval-autocannon-nac-35-registry naval-autocannon-nac-40-registry
    screen-launcher-registry srmt1os srt1 srt3 srt3os srt5 srt5os
    streaklrm11os streaklrm12-os streaklrm13os streaklrm14os streaklrm16os
    streaklrm17os streaklrm18os streaklrm19os streaklrm1os streaklrm2os
    streaklrm3os streaklrm4os streaklrm6os streaklrm7os streaklrm8os
    streaklrm9os sub-capital-cannon-heavy-registry
    sub-capital-cannon-light-registry sub-capital-cannon-medium-registry
    tele-operated-missile-barracuda-t-registry
    tele-operated-missile-killer-whale-t-registry
    tele-operated-missile-kraken-t-registry
    tele-operated-missile-white-shark-t-registry
    `,
  ],
  // Launchers below the smallest rack, battle armor electronics, capital lasers.
  [
    [...GROUND, ...AERO],
    `
    active-probe-light battlearmorc3 bc3i cllrm2os-registry cllrm3os-registry
    cllrm4os-registry clsrm1os-registry clsrm3os-registry clsrm5os-registry
    improved-sensors mrm-1-os-registry mrm-1-registry mrm-2-os-registry
    mrm-2-registry mrm-3-os-registry mrm-3-registry mrm-4-os-registry
    mrm-4-registry mrm-5-os-registry mrm-5-registry
    sub-capital-laser-1-registry sub-capital-laser-2-registry
    sub-capital-laser-3-registry
    `,
  ],
  [
    [...VEHICLES, ...AERO, UnitType.BATTLE_ARMOR],
    `
    clan-masc industrial-tsm stealth-armor tsm
    `,
  ],
  // TestTank.legalForMotiveType: not on a VTOL.
  [
    [UnitType.VTOL],
    `
    nail-rivet-gun
    `,
  ],
  [
    [UnitType.VTOL, ...AERO, UnitType.BATTLE_ARMOR],
    `
    supercharger
    `,
  ],
  // Capital weapons and bombs (AeroUtil:80-98).
  [
    AERO,
    `
    bombrlp-registry mass-driver-heavy-registry mass-driver-light-registry
    mass-driver-medium-registry naval-gauss-heavy naval-gauss-light
    naval-gauss-medium naval-laser-35-registry naval-laser-45-registry
    naval-laser-55-registry naval-ppc-heavy-registry naval-ppc-light-registry
    naval-ppc-medium-registry sub-capital-missile-launcher-manta-ray-registry
    sub-capital-missile-launcher-piranha-registry
    sub-capital-missile-launcher-stingray-registry
    sub-capital-missile-launcher-swordfish-registry
    `,
  ],
  // Fighters carry no other artillery and no remote sensors (AeroUtil:84-114).
  [
    [UnitType.AEROSPACE, UnitType.CONVENTIONAL_FIGHTER],
    `
    cruisemissile120 cruisemissile50 cruisemissile70 cruisemissile90
    isc3remotesensorlauncher-registry islongtom-registry
    isprimitivelongtom-registry prototypearrowiv-registry
    `,
  ],
  [
    [...AERO, UnitType.BATTLE_ARMOR],
    `
    c3-boosted-slave c3-slave c3boostedsystemslaveunit c3emergencymaster c3i
    c3iunit c3slaveunit masc reactive-armor
    `,
  ],
  [
    [UnitType.SMALL_CRAFT, UnitType.BATTLE_ARMOR],
    `
    clan-targeting-computer targeting-computer
    `,
  ],
  [
    [UnitType.BATTLE_ARMOR],
    `
    active-probe active-probe-beagle active-probe-beagle-prototype ams
    beagle-active-probe bloodhound-active-probe clan-active-probe clan-ams
    clan-ecm clan-laser-ams clan-light-active-probe communications-equipment
    ecmsuite electronic-warfare-ew-equipment guardian-ecm guardianecmsuite
    guardianecmsuiteprototype laser-ams light-active-probe
    nova-combined-electronic-warfare-system-cews thbangelecmsuite
    thbbloodhoundactiveprobe watchdog-cews
    watchdog-composite-electronic-warfare-system-cews
    `,
  ],
]);

function idSet(ids: string): ReadonlySet<string> {
  return new Set(ids.trim().split(/\s+/));
}

function byId(
  exclusions: readonly Exclusion[],
): ReadonlyMap<string, readonly UnitType[]> {
  return new Map(
    exclusions.flatMap(([families, ids]) =>
      Array.from(idSet(ids), (id) => [id, families] as const),
    ),
  );
}

function loadsAmmo(id: string, unitType: UnitType): boolean {
  if (BATTLE_ARMOR_AMMO.has(id)) return unitType === UnitType.BATTLE_ARMOR;
  if (unitType === UnitType.BATTLE_ARMOR)
    return id === SHARED_WITH_BATTLE_ARMOR;
  return !AMMO_EXCLUSIONS.get(id)?.includes(unitType);
}

/**
 * Can a unit of this family mount the item, going by its family alone? What the
 * one unit's engine, frame or year rules out is checked elsewhere.
 */
export function fitsFamily(item: IEquipmentItem, unitType: UnitType): boolean {
  if (
    item.allowedUnitTypes !== undefined &&
    !item.allowedUnitTypes.includes(unitType)
  )
    return false;
  if (unitType === UnitType.PROTOMECH && !isProtoMechCatalogEquipment(item))
    return false;
  return item.category === EquipmentCategory.AMMUNITION
    ? loadsAmmo(item.id, unitType)
    : !ITEM_EXCLUSIONS.get(item.id)?.includes(unitType);
}
