/**
 * Pinned MegaMek native equipment identity & `AmmoType.MunitionMutator` rules
 * for failed-equipment validation.
 *
 * Encodes exact upstream `EquipmentType` lookup names and `MunitionMutator`
 * base-list assignments where MekStation's static equipment catalogs omit an
 * internal name or generated munition variant. Never performs broad suffix or
 * symbol stripping: every rule validates exact pinned families, tech bases,
 * and rack sizes so close-miss edits are rejected identically to Java.
 *
 * Pinned MegaMek citations (48fcb2f64a1b3f2d575707ce5653dad64927b587):
 * - equipment/EquipmentTypeLookup.java:67,73,87,152,156,363,369
 * - equipment/MiscType.java:1886-1888,1979-1988,2192-2201,2223-2234,5516-5521,
 *   6874-6880,9106-9113,9330-9337,9438-9445,9605-9610,12436-12475
 * - equipment/AmmoType.java:436-448,498-509,591-618,672-682,1012-1040,1255-1545,
 *   1699-1710,2594-2657,2786-2831,2934-2970,3029-3139,3263-3344,3420-3672,
 *   4117-4173,6138-6179,7957-14155,16463-16545
 */

import type { EquipmentCatalogEntry } from '@/utils/construction/equipmentBV/types';

import { entryAt, itemAt } from '@/utils/indexed';

import type { IResolvedSourceEquipment } from './failedEquipmentLookup';

/**
 * Exact pinned `MiscType` internal/lookup names that already have a canonical
 * catalog entry in `public/data/equipment/` under a different display spelling
 * (matching existing construction/gameplay owners in `retainedIndustrialWeight.ts`,
 * `retainedEquipmentWeight.ts`, `protoMechBVEquipment.ts`, `slotEffectPredicates.ts`).
 */
const NATIVE_MISC_CATALOG_ID_MAP: Readonly<Record<string, string>> = {
  // MiscType.java:9106-9113 (catalog id: mek-null-signature-system)
  'mek null signature system': 'mek-null-signature-system',
  // MiscType.java:9330-9337 (catalog id: mek-void-signature-system)
  'mek void signature system': 'mek-void-signature-system',
  // MiscType.java:6874-6880, EquipmentTypeLookup.java:363 (retainedIndustrialWeight.ts:24)
  mechsprayer: 'sprayer-mech',
  'sprayer [mech]': 'sprayer-mech',
  // MiscType.java:5516-5521, EquipmentTypeLookup.java:152 (retainedIndustrialWeight.ts:25)
  'ejection seat (industrial mech)': 'ejection-seat-industrialmech',
  // MiscType.java:2192-2201, EquipmentTypeLookup.java:73 (retainedEquipmentWeight.ts:50)
  mechanicaljumpbooster: 'mech-mechanical-jump-boosters',
  'jump booster': 'mech-mechanical-jump-boosters',
  // MiscType.java:9605-9610, EquipmentTypeLookup.java:156 (slotEffectPredicates.ts:60)
  issupercooledmyomer: 'risc-super-cooled-myomer',
  // MiscType.java:9438-9445, EquipmentTypeLookup.java:87 (protoMechBVEquipment.ts:72)
  protoquadmeleesystem: 'protomech-quad-melee-system',
};

/**
 * Exact pinned `MiscType` internal/lookup names absent from MekStation's static
 * equipment JSONs (`retainedIndustrialWeight.ts:61,109,147`, `retainedCombatWeight.ts:86`).
 */
const NATIVE_UNCATALOGED_MISC_MAP: Readonly<Record<string, string>> = {
  // MiscType.java:1768,1979-1988, EquipmentTypeLookup.java:67
  isprototypejumpjet: 'is-prototype-jump-jet',
  'primitive prototype jump jet': 'is-prototype-jump-jet',
  // MiscType.java:12436-12454, EquipmentTypeLookup.java:369 (retainedIndustrialWeight.ts:147)
  'lam fuel tank': 'lam-fuel-tank',
  // MiscType.java:12456-12475 (retainedIndustrialWeight.ts:61,109)
  'ram plate': 'ram-plate',
  // MiscType.java:1886-1888,2223-2234 (retainedCombatWeight.ts:86)
  chaindrapecape: 'chain-drape-cape',
  'chaindrape cape': 'chain-drape-cape',
  'chain drape cape': 'chain-drape-cape',
  'chain drape (cape)': 'chain-drape-cape',
  chaindrapeapron: 'chain-drape-apron',
  'chaindrape apron': 'chain-drape-apron',
  'chain drape apron': 'chain-drape-apron',
  'chain drape (apron)': 'chain-drape-apron',
  chaindrapeponcho: 'chain-drape-poncho',
  'chaindrape poncho': 'chain-drape-poncho',
  'chain drape poncho': 'chain-drape-poncho',
  'chain drape (poncho)': 'chain-drape-poncho',
};

/**
 * Exact pinned `AmmoType` non-missile base lookup names absent from static JSONs
 * (`battleValueAmmo.ts:448`, `retainedIndustrialWeight.ts:143-146`,
 * `retainedCombatWeight.ts:48`).
 */
const NATIVE_UNCATALOGED_AMMO_MAP: Readonly<Record<string, string>> = {
  // AmmoType.java:6138-6179 (battleValueAmmo.ts:448, retainedIndustrialWeight.ts:143-144)
  'isfluidgun ammo': 'is-fluid-gun-ammo',
  'clfluidgun ammo': 'clan-fluid-gun-ammo',
  'fluid gun ammo': 'fluid-gun-ammo',
  // AmmoType.java:13310-13365 (retainedIndustrialWeight.ts:145-146)
  'is ammo nail/rivet - full': 'is-ammo-nail-rivet-full',
  'isnailrivetgun ammo (300)': 'is-ammo-nail-rivet-full',
  'cl ammo nail/rivet - full': 'clan-ammo-nail-rivet-full',
  'clnailrivetgun ammo (300)': 'clan-ammo-nail-rivet-full',
  'nail/rivet gun ammo': 'is-ammo-nail-rivet-full',
  'is ammo nail/rivet - half': 'is-ammo-nail-rivet-half',
  'cl ammo nail/rivet - half': 'clan-ammo-nail-rivet-half',
  'nail/rivet gun ammo (half-ton)': 'is-ammo-nail-rivet-half',
};

// AmmoType.java:3263-3287,11920-12110 (retainedCombatWeight.ts:48): SC Mortar racks {1,2,4,8}.
const SC_MORTAR_PATTERN =
  /^(?:(is|clan) ammo sc mortar-(1|2|4|8)|(is|cl)(?:armorpiercing|sc)mortarammo(1|2|4|8))$/;

// AmmoType.java:11148-11749: Clan LRTorpedo racks 1..20 (5,10,15,20 map to shared ammo-lrtorpedo-*).
const CLAN_LRT_BASE_PATTERN =
  /^(?:clan ammo (?:protomech )?lrtorpedo-(\d+)|cllrtorpedo(\d+) ammo|clan lrtorpedo (\d+) ammo|cllrt(5|10|15|20) ammo)$/;

// AmmoType.java:11754-11915: Clan SRTorpedo racks 1..6 (2,4,6 map to shared ammo-srtorpedo-*).
const CLAN_SRT_BASE_PATTERN =
  /^(?:clan ammo srtorpedo-([1-6])|clsrtorpedo([1-6]) ammo|clan srtorpedo ([1-6]) ammo|clsrt([1-6]) ammo)$/;

// AmmoType.java:1255-1545,3585-3615,4117-4173,16463-16500: Arrow IV MunitionMutator names.
const SHARED_ARROW_IV_MUTATORS = new Set<string>([
  'air-defense arrow (ada)',
  'cluster',
  'homing',
  'illumination',
  'inferno-iv',
  'laser inhibiting',
  'smoke',
  'thunder (fascam)',
  'thunder (vibrabomb-iv)',
  'fuel-air',
]);
// AmmoType.java:3596: Davy Crockett-M is applied to arrowAmmos/protoArrowAmmos (IS), not clanArrowAmmos.
const IS_ONLY_ARROW_IV_MUTATORS = new Set<string>(['davy crockett-m']);

type MissileBaseFamily =
  | 'is-srm'
  | 'is-lrm'
  | 'is-enhanced-lrm'
  | 'is-extended-lrm'
  | 'is-tbolt'
  | 'is-torpedo'
  | 'clan-srm'
  | 'clan-lrm'
  | 'clan-torpedo';

type CapabilityMutatorKey =
  | 'artemis-capable'
  | 'narc-capable'
  | '(clan) artemis-capable'
  | '(clan) artemis v-capable'
  | '(clan) narc-capable';

/**
 * Exact `AmmoType.createMunitions` assignments (`AmmoType.java:3420-3672`):
 * maps each capability mutator suffix to the exact base ammo families that
 * receive it in pinned MegaMek.
 */
const ALLOWED_FAMILIES_BY_CAPABILITY_MUTATOR: Readonly<
  Record<CapabilityMutatorKey, ReadonlySet<MissileBaseFamily>>
> = {
  // AmmoType.java:436,1699,3420,3487,3547,3661,3669
  'artemis-capable': new Set<MissileBaseFamily>([
    'is-srm',
    'is-lrm',
    'is-enhanced-lrm',
    'is-extended-lrm',
    'is-torpedo',
    'clan-torpedo',
  ]),
  // AmmoType.java:498,3425,3492,3536,3541
  'narc-capable': new Set<MissileBaseFamily>([
    'is-srm',
    'is-lrm',
    'is-enhanced-lrm',
    'is-tbolt',
  ]),
  // AmmoType.java:591,1012,3450,3522
  '(clan) artemis-capable': new Set<MissileBaseFamily>([
    'clan-srm',
    'clan-lrm',
  ]),
  // AmmoType.java:606,1027,3451,3523,3668
  '(clan) artemis v-capable': new Set<MissileBaseFamily>([
    'clan-srm',
    'clan-lrm',
    'clan-torpedo',
  ]),
  // AmmoType.java:672,3456,3528
  '(clan) narc-capable': new Set<MissileBaseFamily>(['clan-srm', 'clan-lrm']),
};

const CAPABILITY_SUFFIX_PATTERN =
  /^(.+?)(?:\s+-\s+|\s+)(\(clan\)\s+(?:artemis(?:\s+v)?|narc)-capable|(?:artemis|narc)-capable)$/;

function isValidRackInRange(value: string, min: number, max: number): boolean {
  const n = Number(value);
  return Number.isInteger(n) && n >= min && n <= max;
}

/**
 * Classify a base ammo lookup name into its exact pinned `AmmoType.java`
 * `ArrayList<AmmoType>` mutator target family (`AmmoType.java:2594-3344`).
 */
function classifyMissileBaseFamily(
  lowerBase: string,
): MissileBaseFamily | undefined {
  // IS srmAmmos: IS SRM 2/4/6, SRM 2p/4p/6p, MML 3/5/7/9 SRM (AmmoType.java:2620-2642,2812-2831)
  if (
    /^(?:is ammo srm-(?:2|4|6)(?: primitive)?|issrm(?:2|4|6)p? ammo|is srm (?:2|4|6)(?: primitive)? ammo)$/.test(
      lowerBase,
    ) ||
    /^(?:is ammo mml-(?:3|5|7|9) srm|ismml(?:3|5|7|9) srm ammo|is mml-(?:3|5|7|9) srm ammo)$/.test(
      lowerBase,
    )
  ) {
    return 'is-srm';
  }
  // IS lrmAmmos: IS LRM 5/10/15/20, LRM 5p..20p, MML 3/5/7/9 LRM (AmmoType.java:2594-2618,2809-2829)
  if (
    /^(?:is ammo lrm-(?:5|10|15|20)(?: primitive)?|islrm(?:5|10|15|20)p? ammo|is lrm (?:5|10|15|20)(?: primitive)? ammo)$/.test(
      lowerBase,
    ) ||
    /^(?:is ammo mml-(?:3|5|7|9) lrm|ismml(?:3|5|7|9) lrm ammo|is mml-(?:3|5|7|9) lrm ammo)$/.test(
      lowerBase,
    )
  ) {
    return 'is-lrm';
  }
  // IS enhancedLRMAmmos: ISEnhancedLRM{5,10,15,20} Ammo (AmmoType.java:2646-2657,8103-8200)
  if (/^isenhancedlrm(?:5|10|15|20) ammo$/.test(lowerBase)) {
    return 'is-enhanced-lrm';
  }
  // IS extendedLRMAmmos: Extended LRM 5/10/15/20 (AmmoType.java:3127-3138,8332-8465)
  if (
    /^(?:is ammo extended lrm-(?:5|10|15|20)|isextended ?lrm(?:5|10|15|20) ammo|is extended lrm (?:5|10|15|20) ammo|elrm[- ](?:5|10|15|20) ammo(?: \(thb\))?)$/.test(
      lowerBase,
    )
  ) {
    return 'is-extended-lrm';
  }
  // IS tboltFiveAmmos + tboltAmmos: Thunderbolt 5/10/15/20 (AmmoType.java:3112-3125,13400-13500)
  if (
    /^(?:is ammo thunderbolt-(?:5|10|15|20)|is(?:thunderbolt|tbolt)(?:5|10|15|20) ammo|is thunderbolt (?:5|10|15|20) ammo)$/.test(
      lowerBase,
    )
  ) {
    return 'is-tbolt';
  }
  // IS srtAmmos (2/4/6), lrtAmmos (5/10/15/20), enhancedLrtAmmos (5/10/15/20) (AmmoType.java:3309-3344)
  if (
    /^(?:is ammo srtorpedo-(?:2|4|6)|issrt(?:orpedo)?(?:2|4|6) ammo|is srtorpedo (?:2|4|6) ammo)$/.test(
      lowerBase,
    ) ||
    /^(?:is ammo lrtorpedo-(?:5|10|15|20)|islrt(?:orpedo)?(?:5|10|15|20) ammo|is (?:lrtorpedo|lrv) (?:5|10|15|20) ammo|isenhancedlrt(?:5|10|15|20) ammo)$/.test(
      lowerBase,
    )
  ) {
    return 'is-torpedo';
  }
  // Clan clanSrmAmmos (1..6) + clanImprovedSRMsAmmo (2/4/6) (AmmoType.java:2799-2807,3032-3049)
  if (
    /^(?:clan ammo srm-([1-6])|clsrm([1-6]) ammo|clan srm ([1-6]) ammo)$/.test(
      lowerBase,
    ) ||
    /^(?:clanimpammosrm(?:2|4|6)|climpsrm(?:2|4|6) ammo)$/.test(lowerBase)
  ) {
    return 'clan-srm';
  }
  // Clan clanLrmAmmos (1..20) + clanImprovedLRMsAmmo (5/10/15/20) (AmmoType.java:2786-2797,3050-3109)
  const clanLrmMatch = lowerBase.match(
    /^(?:clan ammo lrm-(\d+)|cllrm(\d+) ammo|clan lrm (\d+) ammo)$/,
  );
  if (clanLrmMatch) {
    const rack = clanLrmMatch[1] ?? clanLrmMatch[2] ?? clanLrmMatch[3] ?? '';
    if (isValidRackInRange(rack, 1, 20)) return 'clan-lrm';
  }
  if (
    /^(?:clanimprovedlrm(?:5|10|15|20)ammo|climplrm(?:5|10|15|20)ammo)$/.test(
      lowerBase,
    )
  ) {
    return 'clan-lrm';
  }
  // Clan clanSrtAmmos (2/4/6 only) + clanLrtAmmos (5/10/15/20 only) (AmmoType.java:2934-2970)
  if (
    /^(?:clan ammo srtorpedo-(?:2|4|6)|clsrt(?:orpedo)?(?:2|4|6) ammo|clan srtorpedo (?:2|4|6) ammo)$/.test(
      lowerBase,
    ) ||
    /^(?:clan ammo lrtorpedo-(?:5|10|15|20)|cllrt(?:orpedo)?(?:5|10|15|20) ammo|clan lrtorpedo (?:5|10|15|20) ammo)$/.test(
      lowerBase,
    )
  ) {
    return 'clan-torpedo';
  }
  return undefined;
}

function resolveArrowIvMutator(
  lower: string,
): IResolvedSourceEquipment | undefined {
  // AmmoType.java:4117-4173,16480-16499: internalName inserts mutator before "Ammo",
  // lookup names insert mutator + " " before "Ammo" or append " - " + mutator.
  let tech: 'is' | 'clan' | undefined;
  let mutator: string | undefined;

  const compactMatch = lower.match(/^(is|cl)arrowiv(.+?)ammo$/);
  if (compactMatch) {
    tech = compactMatch[1] === 'cl' ? 'clan' : 'is';
    mutator = itemAt(compactMatch, 2).trim();
  } else {
    const spacedMatch = lower.match(/^(is|clan) arrow iv (.+?) ammo$/);
    if (spacedMatch) {
      tech = spacedMatch[1] === 'clan' ? 'clan' : 'is';
      mutator = itemAt(spacedMatch, 2).trim();
    } else {
      const dashMatch = lower.match(
        /^(?:(is|cl)arrowiv ?ammo|(is|clan) (?:ammo arrow|arrow iv ammo)) - (.+)$/,
      );
      if (dashMatch) {
        const prefix = dashMatch[1] ?? dashMatch[2];
        tech = prefix === 'cl' || prefix === 'clan' ? 'clan' : 'is';
        mutator = itemAt(dashMatch, 3).trim();
      }
    }
  }

  if (!tech || !mutator) return undefined;
  const isValidMutator =
    SHARED_ARROW_IV_MUTATORS.has(mutator) ||
    (tech === 'is' && IS_ONLY_ARROW_IV_MUTATORS.has(mutator));
  if (!isValidMutator) return undefined;
  return { id: 'arrowivammo', kind: 'ammo' };
}

/**
 * Resolve exact pinned MegaMek native equipment identities not yet indexed by
 * MekStation's static JSON catalogs (`MiscType.java`, `AmmoType.java`).
 */
export function resolvePinnedNativeEquipment(
  lower: string,
  equipmentCatalog: Map<string, EquipmentCatalogEntry>,
  ammoCatalog: Map<string, EquipmentCatalogEntry>,
  preferAmmo: boolean,
): IResolvedSourceEquipment | undefined {
  if (!preferAmmo) {
    const existingMiscId = Object.prototype.hasOwnProperty.call(
      NATIVE_MISC_CATALOG_ID_MAP,
      lower,
    )
      ? NATIVE_MISC_CATALOG_ID_MAP[lower]
      : undefined;
    if (existingMiscId && equipmentCatalog.has(existingMiscId)) {
      return { id: existingMiscId, kind: 'misc' };
    }
    if (
      Object.prototype.hasOwnProperty.call(NATIVE_UNCATALOGED_MISC_MAP, lower)
    ) {
      return { id: entryAt(NATIVE_UNCATALOGED_MISC_MAP, lower), kind: 'misc' };
    }
    return undefined;
  }

  if (
    Object.prototype.hasOwnProperty.call(NATIVE_UNCATALOGED_AMMO_MAP, lower)
  ) {
    return { id: entryAt(NATIVE_UNCATALOGED_AMMO_MAP, lower), kind: 'ammo' };
  }

  const scMortarMatch = lower.match(SC_MORTAR_PATTERN);
  if (scMortarMatch) {
    const prefix = scMortarMatch[1] ?? scMortarMatch[3];
    const rack = scMortarMatch[2] ?? scMortarMatch[4];
    const tech = prefix === 'clan' || prefix === 'cl' ? 'clan' : 'is';
    const registryId = `${tech}-ammo-sc-mortar-${rack}-registry`;
    return {
      id: ammoCatalog.has(registryId)
        ? registryId
        : `${tech}-ammo-sc-mortar-${rack}`,
      kind: 'ammo',
    };
  }

  const clanLrtMatch = lower.match(CLAN_LRT_BASE_PATTERN);
  if (clanLrtMatch) {
    const rack =
      clanLrtMatch[1] ??
      clanLrtMatch[2] ??
      clanLrtMatch[3] ??
      clanLrtMatch[4] ??
      '';
    if (isValidRackInRange(rack, 1, 20)) {
      const sharedId = `ammo-lrtorpedo-${rack}`;
      const protoId = `clan-ammo-protomech-lrtorpedo-${rack}`;
      return {
        id: ammoCatalog.has(sharedId)
          ? sharedId
          : ammoCatalog.has(protoId)
            ? protoId
            : protoId,
        kind: 'ammo',
      };
    }
  }

  const clanSrtMatch = lower.match(CLAN_SRT_BASE_PATTERN);
  if (clanSrtMatch) {
    const rack =
      clanSrtMatch[1] ??
      clanSrtMatch[2] ??
      clanSrtMatch[3] ??
      clanSrtMatch[4] ??
      '';
    const sharedId = `ammo-srtorpedo-${rack}`;
    const clanId = `clan-ammo-srtorpedo-${rack}`;
    return {
      id: ammoCatalog.has(sharedId) ? sharedId : clanId,
      kind: 'ammo',
    };
  }

  return resolveArrowIvMutator(lower);
}

/**
 * Resolve exact pinned `AmmoType.MunitionMutator` guidance capability variants
 * (`Artemis-capable`, `(Clan) Artemis-capable`, `(Clan) Artemis V-capable`,
 * `Narc-capable`, `(Clan) Narc-capable`), strictly checking that the base ammo
 * belongs to the pinned `AmmoType.java:3420-3672` list receiving that mutator
 * AND resolves via the caller's base lookup callback.
 */
export function resolvePinnedAmmoCapabilityMutator(
  lower: string,
  resolveBaseAmmo: (baseName: string) => IResolvedSourceEquipment | undefined,
): IResolvedSourceEquipment | undefined {
  const match = lower.match(CAPABILITY_SUFFIX_PATTERN);
  if (!match) return undefined;
  const baseName = itemAt(match, 1).trim();
  const mutator = match[2] as CapabilityMutatorKey;
  if (
    !Object.prototype.hasOwnProperty.call(
      ALLOWED_FAMILIES_BY_CAPABILITY_MUTATOR,
      mutator,
    )
  ) {
    return undefined;
  }
  const allowedFamilies = ALLOWED_FAMILIES_BY_CAPABILITY_MUTATOR[mutator];
  const baseFamily = classifyMissileBaseFamily(baseName);
  if (!baseFamily || !allowedFamilies.has(baseFamily)) {
    return undefined;
  }
  const resolvedBase = resolveBaseAmmo(baseName);
  return resolvedBase && resolvedBase.kind === 'ammo'
    ? resolvedBase
    : undefined;
}
