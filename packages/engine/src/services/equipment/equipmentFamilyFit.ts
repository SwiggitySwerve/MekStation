/**
 * Which families an equipment picker keeps an item from: the only owner of that
 * answer beside the catalog's `allowedUnitTypes`.
 *
 * A record without a list is "not described": scripts/equipment-catalog/
 * allowed-unit-types-source.json names each one and why. The pickers read a
 * missing list as "fits every unit", so this table holds the families for which
 * MegaMekLab 62bf193 answers no: MekUtil.isMekEquipment and isMekWeapon,
 * TankUtil.isTankEquipment, AeroUtil.isAeroEquipment,
 * BattleArmorUtil.isBAEquipment, ProtoMekUtil.isProtoMekEquipment and, for
 * ammunition, UnitUtil.canUseAmmo (UnitUtil.java:1791-1801), over the flags of
 * MegaMek 48fcb2f64. It also names items whose list is too wide, because a
 * flag alone does not say capital weapon, battle armor rack or motive type.
 *
 * Only the pickers read it. Weight and legality checks read
 * `allowedUnitTypes`, so a stored design keeps every item it has. An item that
 * an official unit of the family carries is kept from that family only where
 * the editor cannot hold it yet; the last four groups say so.
 */

import { type IEquipmentItem, EquipmentCategory } from '@/types/equipment';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { isProtoMechCatalogEquipment } from '@/utils/construction/protomech/equipmentLegality';
import { ROUNDS_WITHOUT_RULE } from '@/utils/equipment/roundsWithoutRule';

type Exclusion = readonly [families: readonly UnitType[], ids: string];

const MECHS = [UnitType.BATTLEMECH, UnitType.OMNIMECH, UnitType.INDUSTRIALMECH];
const VEHICLES = [UnitType.VEHICLE, UnitType.VTOL, UnitType.SUPPORT_VEHICLE];
const GROUND = [...MECHS, ...VEHICLES];
const AERO = [
  UnitType.AEROSPACE,
  UnitType.CONVENTIONAL_FIGHTER,
  UnitType.SMALL_CRAFT,
];

const AMMO_EXCLUSIONS = byId([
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
    ammo-thunderbolt-5-semi-guided enhancedlrm10-semi-guided
    enhancedlrm15-semi-guided enhancedlrm20-semi-guided
    enhancedlrm5-semi-guided ac-2-ap-ammo ac-2-precision-ammo ac-5-ap-ammo
    lb-2-x-ammo lb-5-x-ammo
    ammo-lrm-5-fragmentation ammo-lrm-10-fragmentation ammo-lrm-15-fragmentation
    ammo-lrm-20-fragmentation clan-ammo-lrm-5-fragmentation
    clan-ammo-lrm-10-fragmentation clan-ammo-lrm-15-fragmentation
    clan-ammo-lrm-20-fragmentation ammo-lrm-5-swarm ammo-lrm-10-swarm
    ammo-lrm-15-swarm ammo-lrm-20-swarm clan-ammo-lrm-5-swarm
    clan-ammo-lrm-10-swarm clan-ammo-lrm-15-swarm clan-ammo-lrm-20-swarm
    ammo-lrm-5-thunder ammo-lrm-10-thunder ammo-lrm-15-thunder
    ammo-lrm-20-thunder clan-ammo-lrm-5-thunder clan-ammo-lrm-10-thunder
    clan-ammo-lrm-15-thunder clan-ammo-lrm-20-thunder ammo-srm-2-inferno
    ammo-srm-4-inferno ammo-srm-6-inferno clan-ammo-srm-2-inferno
    clan-ammo-srm-4-inferno clan-ammo-srm-6-inferno ammo-srm-2-fragmentation
    ammo-srm-4-fragmentation ammo-srm-6-fragmentation
    clan-ammo-srm-2-fragmentation clan-ammo-srm-4-fragmentation
    clan-ammo-srm-6-fragmentation ammo-srm-2-tandem-charge
    ammo-srm-4-tandem-charge ammo-srm-6-tandem-charge
    clan-ammo-srm-2-tandem-charge clan-ammo-srm-4-tandem-charge
    clan-ammo-srm-6-tandem-charge
    clan-ammo-iatm-3-iiw clan-ammo-iatm-6-iiw
    clan-ammo-iatm-9-iiw clan-ammo-iatm-12-iiw clan-ammo-iatm-3-imp
    clan-ammo-iatm-6-imp clan-ammo-iatm-9-imp clan-ammo-iatm-12-imp
    narc-explosivepods inarc-ecm-pods inarc-explosive-pods
    inarc-haywire-pods inarc-nemesis-pods
    `,
  ],
  // MekUtil:1277 and AeroUtil:156-159 allow it; TankUtil and ProtoMekUtil have
  // no such rule.
  [
    [...VEHICLES, UnitType.PROTOMECH, UnitType.SMALL_CRAFT],
    `
    coolant-pod-registry
    `,
  ],
  // A second record of narc-ammo, and rounds that name no launcher size: they
  // hold one number of shots for every size, and the catalog has each size.
  [
    [...GROUND, ...AERO, UnitType.PROTOMECH, UnitType.BATTLE_ARMOR],
    `
    narc-pods atm-standard-ammo atm-er-ammo atm-he-ammo lrm-ammo mrm-ammo
    srm-ammo streak-srm-ammo lrm-fragmentation-ammo lrm-swarm-ammo
    lrm-thunder-ammo srm-fragmentation-ammo srm-inferno-ammo
    srm-tandem-charge-ammo
    `,
  ],
  // Its record has no weight per shot, so a suit with it cannot be weighed.
  [
    [UnitType.BATTLE_ARMOR],
    `
    clan-torpedo-lrm5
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
    cllrm2os-registry cllrm3os-registry cllrm4os-registry clsrm1os-registry
    clsrm3os-registry clsrm5os-registry mrm-1-os-registry mrm-1-registry
    mrm-2-os-registry mrm-2-registry mrm-3-os-registry mrm-3-registry
    mrm-4-os-registry mrm-4-registry mrm-5-os-registry mrm-5-registry
    sub-capital-laser-1-registry sub-capital-laser-2-registry
    sub-capital-laser-3-registry
    `,
  ],
  [
    [...VEHICLES, ...AERO, UnitType.BATTLE_ARMOR],
    `
    stealth-armor
    `,
  ],
  // TestTank.legalForMotiveType: not on a VTOL.
  [
    [UnitType.VTOL],
    `
    armoredmotivesystem backhoe bridge-layer-heavy bridge-layer-light
    bridge-layer-medium bulldozer chainsaw clarmoredmotivesystem-registry
    combine cvdunebuggychassis dual-saw heavy-duty-pile-driver
    lifeboat-maritime mash-equipment minesweeper mining-drill nail-rivet-gun
    rock-cutter spot-welder supercharger veedropchutecamo veedropchutereuse
    veedropchutestd veedropchutestealth vehiclejumpjet
    `,
  ],
  // Capital weapons and bombs (AeroUtil:80-98).
  [
    AERO,
    `
    bombrlp-registry mass-driver-heavy-registry mass-driver-light-registry
    mass-driver-medium-registry naval-gauss-heavy naval-gauss-light
    naval-gauss-medium naval-laser-35-registry naval-laser-45-registry
    naval-laser-55-registry naval-ppc-heavy-registry
    naval-ppc-light-registry naval-ppc-medium-registry
    sub-capital-missile-launcher-manta-ray-registry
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
    reactive-armor
    `,
  ],
  [
    [UnitType.BATTLE_ARMOR],
    `
    ams clan-ams clan-laser-ams laser-ams
    `,
  ],
  // MegaMek allows these. The 'Mech editor cannot yet spread one item over
  // several locations or set the size of a load, so it would mount them at a
  // wrong weight or slot count.
  [
    MECHS,
    `
    blue-shield-particle-field-damper cargo-container-10-tons dumper-front
    dumper-left dumper-rear dumper-right ladder liquid-storage
    `,
  ],
  // Nor can the battle armor editor set the size of a storage. The interface
  // unit's record has the name of the 'Mech cockpit modification.
  [
    [UnitType.BATTLE_ARMOR],
    `
    babattlemechniu mission-equipment-storage
    `,
  ],
  // The suit weight looks an added item up by its name, and another record has
  // the name of each of these.
  [
    [UnitType.BATTLE_ARMOR],
    `
    baisangelecmsuite-registry cl-ba-ecm-registry climprovedsensors-registry
    isbaremotesensordispenser-registry
    `,
  ],
  // MegaMek has no such weapons (no name of theirs in EquipmentType), so a
  // unit's file would lose them. A saved design keeps its own.
  [
    [...GROUND, ...AERO, UnitType.BATTLE_ARMOR],
    `
    improved-medium-laser improved-small-laser
    `,
  ],
  // Nor do these families have the weight rule of these items.
  [
    [...MECHS, ...VEHICLES],
    `
    eliteshieldedaerosrcs improvedshieldedaerosrcs
    improvedsmartroboticcontrolsystem lightsail shieldedaerosrcs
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

/** Battle armor ammunition always has a list, so a round without one is not. */
function loadsAmmo(item: IEquipmentItem, unitType: UnitType): boolean {
  if (unitType === UnitType.BATTLE_ARMOR && item.allowedUnitTypes === undefined)
    return false;
  return (
    !ROUNDS_WITHOUT_RULE.has(item.id) &&
    !AMMO_EXCLUSIONS.get(item.id)?.includes(unitType)
  );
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
    ? loadsAmmo(item, unitType)
    : !ITEM_EXCLUSIONS.get(item.id)?.includes(unitType);
}
