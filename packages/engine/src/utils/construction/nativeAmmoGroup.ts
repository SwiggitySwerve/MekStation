/**
 * MegaMek's ammunition type and rack size, read from the id or name of a
 * launcher or a round ("LRM:20"). Battle Value pools and launcher matching share
 * it. It imports no catalog, so the catalog's own code can use it.
 */

import { itemAt } from '@/utils/indexed';

const TUBE_ROUND = '(?:smoke|cluster|flechette|copperhead|fascam)';

const NATIVE_AMMO_GROUP_PATTERNS: readonly (readonly [RegExp, string])[] = [
  [/^(?:ac|autocannon)(\d+)primitive/, 'AC_PRIMITIVE:$1'],
  // The AC/10i has a type of its own (ISAC10i.java:82, AmmoType.java:15998).
  [/^(?:ac|autocannon)10i(?![a-z])/, 'ACi:10'],
  [/^lb(\d+)x(?:ac|cluster|slug)thb$/, 'AC_LBX_THB:$1'],
  [/^ultraac(\d+)thb$/, 'AC_ULTRA_THB:$1'],
  [/^(?:lb|lbxac)(\d+)(?:x)?/, 'AC_LBX:$1'],
  [/^(?:ultraac|uac)(\d+)/, 'AC_ULTRA:$1'],
  [/^(?:rotaryac|rac)(\d+)/, 'AC_ROTARY:$1'],
  [/^(?:lightautocannon|lightac|lac)(\d+)/, 'LAC:$1'],
  [/^streaksrm(\d+)/, 'SRM_STREAK:$1'],
  [/^streaklrm(\d+)/, 'LRM_STREAK:$1'],
  [/^(?:lrtorpedo|lrt)(\d+)/, 'LRM_TORPEDO:$1'],
  [/^(?:srtorpedo|srt)(\d+)/, 'SRM_TORPEDO:$1'],
  [/^(?:extended|er)lrm(\d+)/, 'EXLRM:$1'],
  [/^enhancedlrm(\d+)/, 'NLRM:$1'],
  [/^(?:improved|imp)lrm(\d+)/, 'LRM_IMP:$1'],
  [/^(?:improved|imp)srm(\d+)/, 'SRM_IMP:$1'],
  [
    /^(?:mechmortar|scmortar|sgmortar|semiguidedmortar|mortar)(\d+)/,
    'MEK_MORTAR:$1',
  ],
  [/^protomechac(\d+)/, 'PAC:$1'],
  [
    /^(?:hypervelocityautocannon|hypervelocityac|hvac)(\d+)/,
    'HYPER_VELOCITY:$1',
  ],
  [/^(?:hyperassaultgaussrifle|hag)(\d+)/, 'HAG:$1'],
  [/^thunderbolt(\d+)/, 'TBOLT_$1:1'],
  [/^cruisemissile(\d+)/, 'CRUISE_MISSILE:$1'],
  // A tube's special round has its munition in front of the gun's name.
  [new RegExp(`^${TUBE_ROUND}longtom`), 'LONG_TOM:25'],
  [new RegExp(`^${TUBE_ROUND}sniper`), 'SNIPER:20'],
  [new RegExp(`^${TUBE_ROUND}thumper`), 'THUMPER:15'],
  // The two prototype pieces take rounds of their own
  // (ISLongTomPrimitive.java:67, PrototypeArrowIV.java:64). Each group's own
  // name is listed too, ahead of the plain gun it starts like.
  [/^(?:primitive(?:prototype)?longtom|longtomprim)/, 'LONG_TOM_PRIM:25'],
  [/^(?:proto(?:type)?arrowiv|arrowivproto)/, 'ARROWIV_PROTO:20'],
  [/^longtomcannon/, 'LONG_TOM_CANNON:20'],
  [/^longtom/, 'LONG_TOM:25'],
  [/^snipercannon/, 'SNIPER_CANNON:10'],
  [/^sniper/, 'SNIPER:20'],
  [/^thumpercannon/, 'THUMPER_CANNON:5'],
  [/^thumper/, 'THUMPER:15'],
  [/^arrowiv/, 'ARROW_IV:20'],
  [/^(?:vehicleflamer|flamervehicle)/, 'VEHICLE_FLAMER:2'],
  [/^heavyflamer/, 'HEAVY_FLAMER:2'],
  [/^plasmarifle/, 'PLASMA:1'],
  [/^plasmacannon/, 'PLASMA:2'],
  [/^railgun/, 'RAIL_GUN:0'],
  [/^(?:apgauss)/, 'APGAUSS:0'],
  [/^magshot/, 'MAGSHOT:0'],
  [/^lightgauss/, 'GAUSS_LIGHT:0'],
  [/^improvedheavygauss/, 'IGAUSS_HEAVY:0'],
  [/^heavygauss/, 'GAUSS_HEAVY:0'],
  // A Prototype Gauss Rifle takes Gauss rounds (ISGaussRiflePrototype.java:75).
  [/^(?:prototype)?gauss/, 'GAUSS:0'],
  [/^(?:silverbulletgauss|sbgauss|sbgr)/, 'SBGAUSS:15'],
  [/^large(?:chem|chemical)laser/, 'CHEMICAL_LASER:1'],
  [/^medium(?:chem|chemical)laser/, 'CHEMICAL_LASER:5'],
  [/^(?:lightrifle|riflecannonlight)/, 'RIFLE:3'],
  [/^(?:mediumrifle|riflecannonmedium)/, 'RIFLE:6'],
  [/^(?:heavyrifle|riflecannonheavy)/, 'RIFLE:9'],
  [/^nailrivet/, 'NAIL_RIVET_GUN:1'],
  [/^(?:lightmachinegun|lightmg|lmg)(?:half|full|st|pt|proto)?$/, 'MG_LIGHT:1'],
  [/^(?:heavymachinegun|heavymg|hmg)(?:half|full|st|pt|proto)?$/, 'MG_HEAVY:3'],
  [/^(?:machinegun|mg)(?:half|full|st|pt|proto)?$/, 'MG:2'],
  [/^(?:improvednarc|inarc)/, 'INARC:1'],
  [/^narc/, 'NARC:1'],
  [/^(?:vehiculargrenadelauncher|vgl)/, 'VGL:1'],
  [/^(?:battlemechtaser|taser)/, 'TASER:1'],
  [/^c3(?:sensors|remotesensorlauncher)/, 'C3_REMOTE_SENSOR:1'],
];

export function nativeAmmoBVKey(
  ammoType: string,
  rackSize: number | string,
): string {
  return `${ammoType}:${rackSize}`;
}

export function ammoTypeAndRack(id: string): string | undefined {
  const token = itemAt(id.toLowerCase().split(':'), 0)
    .replace(/ammo|pods|[^a-z0-9]/g, '')
    .replace(/^(?:clan|is|cl(?!uster))/, '');
  for (const [pattern, replacement] of NATIVE_AMMO_GROUP_PATTERNS) {
    const match = token.match(pattern);
    if (match) return replacement.replace('$1', match[1] ?? '');
  }
  const rack = token.match(
    /^(lrm|srm|mml|mrm|atm|iatm|lac|ac|autocannon)(\d+)/,
  );
  return rack
    ? nativeAmmoBVKey(
        rack[1] === 'autocannon' ? 'AC' : itemAt(rack, 1).toUpperCase(),
        itemAt(rack, 2),
      )
    : undefined;
}
