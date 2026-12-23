/** Which launcher each Artemis or Apollo fire control system guides. */
import {
  isArtemisCompatibleMissileWeapon,
  isMRM,
} from '@/utils/gameplay/specialWeaponMechanics/missileMechanics';

import type { IWeapon } from '../ai/types';

import { bindCriticalSlotWeaponsForLocation } from './criticalSlotWeaponIdentity';
import { normalizeEquipmentLocation } from './UnitHydrationText';

export type ArtemisFcsKind =
  | 'artemis_iv'
  | 'prototype_artemis_iv'
  | 'artemis_v'
  | 'apollo';

const GUIDANCE_FLAG = {
  artemis_iv: 'hasArtemisIV',
  prototype_artemis_iv: 'hasPrototypeArtemisIV',
  artemis_v: 'hasArtemisV',
  apollo: 'hasApollo',
} as const satisfies Record<ArtemisFcsKind, keyof IWeapon>;

/** Artemis V fills two slots, the others one (MiscType.java:6575,6619,6706). */
const ARTEMIS_V_SLOTS = 2;

/** A fire control system and the launcher it guides. */
export interface IArtemisLink {
  readonly kind: ArtemisFcsKind;
  readonly weapon: IWeapon;
  /** The critical slots the system fills, when they are known. */
  readonly slotIndexes: readonly number[];
}

export function artemisFcsKindFromNormalizedId(
  normalized: string,
): ArtemisFcsKind | undefined {
  if (normalized.includes('ammo') || normalized.includes('capable')) {
    return undefined;
  }
  if (/prototypeartemisiv|artemisivproto|protoartemisiv/.test(normalized)) {
    return 'prototype_artemis_iv';
  }
  if (normalized.includes('apollo')) return 'apollo';
  if (normalized.includes('artemisv')) return 'artemis_v';
  return normalized.includes('artemisiv') ? 'artemis_iv' : undefined;
}

function fcsKind(name: string): ArtemisFcsKind | undefined {
  return artemisFcsKindFromNormalizedId(
    name.toLowerCase().replace(/[^a-z0-9]/g, ''),
  );
}

/**
 * Each system takes the first launcher in its location that has none yet
 * (MegaMek 48fcb2f64 MekFileParser.java:424-446); an Apollo takes an MRM
 * launcher. The launcher is guided whatever it is loaded with; an Artemis shot
 * counts only with Artemis-capable ammunition (missileHitModifier).
 */
function linkSystems(
  systems: readonly Omit<IArtemisLink, 'weapon'>[],
  launchers: readonly IWeapon[],
): readonly IArtemisLink[] {
  const type = (weapon: IWeapon) => weapon.ammoWeaponType ?? weapon.id;
  const mrms = launchers.filter((weapon) => isMRM(type(weapon)));
  const others = launchers.filter((weapon) =>
    isArtemisCompatibleMissileWeapon(type(weapon)),
  );
  return systems.flatMap((system) => {
    const weapon = (system.kind === 'apollo' ? mrms : others).shift();
    return weapon ? [{ ...system, weapon }] : [];
  });
}

/** The links in one location of a 'Mech, launchers in slot order. */
export function artemisLinksInSlots(
  slots: readonly (string | null)[],
  location: string,
  weapons: readonly IWeapon[],
): readonly IArtemisLink[] {
  const systems: { kind: ArtemisFcsKind; slotIndexes: number[] }[] = [];
  slots.forEach((slot, index) => {
    const kind = slot ? fcsKind(slot) : undefined;
    if (!kind) return;
    const last = systems.at(-1);
    if (
      kind === 'artemis_v' &&
      last?.kind === kind &&
      last.slotIndexes.length < ARTEMIS_V_SLOTS &&
      last.slotIndexes.includes(index - 1)
    )
      last.slotIndexes.push(index);
    else systems.push({ kind, slotIndexes: [index] });
  });
  if (systems.length === 0) return [];
  const inSlotOrder = Array.from(
    bindCriticalSlotWeaponsForLocation(slots, location, weapons).values(),
  )
    .sort((a, b) => a.slotIndex - b.slotIndex)
    .flatMap(({ weapon }) => (weapon ? [weapon] : []));
  const mounted = weapons.filter(
    (weapon) =>
      weapon.location !== undefined &&
      normalizeEquipmentLocation(weapon.location) ===
        normalizeEquipmentLocation(location),
  );
  return linkSystems(
    systems,
    Array.from(new Set([...inSlotOrder, ...mounted])),
  );
}

/** The links of a unit whose systems are listed with its weapons. */
export function artemisLinksInEquipment(
  equipment: readonly { readonly id?: string; readonly location?: string }[],
  weapons: readonly IWeapon[],
): readonly IArtemisLink[] {
  const byLocation = new Map<string, { kind: ArtemisFcsKind }[]>();
  for (const { id, location } of equipment) {
    const kind = id && fcsKind(id);
    if (!kind || !location) continue;
    byLocation.set(location, [...(byLocation.get(location) ?? []), { kind }]);
  }
  return Array.from(byLocation).flatMap(([location, systems]) =>
    linkSystems(
      systems.map((system) => ({ ...system, slotIndexes: [] })),
      weapons.filter((weapon) => weapon.location === location),
    ),
  );
}

export function withArtemisGuidance(
  weapons: readonly IWeapon[],
  links: readonly IArtemisLink[],
): readonly IWeapon[] {
  if (links.length === 0) return weapons;
  const kinds = new Map(links.map(({ kind, weapon }) => [weapon.id, kind]));
  return weapons.map((weapon) => {
    const kind = kinds.get(weapon.id);
    return kind ? { ...weapon, [GUIDANCE_FLAG[kind]]: true } : weapon;
  });
}
