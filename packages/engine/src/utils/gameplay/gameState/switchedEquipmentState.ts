import type {
  IGameState,
  IUnitGameState,
  PpcCapacitorCharge,
} from '@/types/gameplay/GameSessionStateTypes';
/**
 * PPC capacitors and the Blue Shield Particle Field Damper: what a unit's
 * switched gear is doing, and what that means for hits, heat and criticals.
 */
import type {
  IBlueShieldCheckedPayload,
  IEquipmentSwitchedPayload,
} from '@/types/gameplay/GameSessionStatusEvents';

import {
  ammoDumpOrderBin,
  CREW_SWAP_ORDER_ID,
  RADICAL_HEAT_SINKS_ORDER_ID,
  shieldOrder,
  vibrobladeOrderArm,
} from '@/types/gameplay/GameSessionStatusEvents';
import { itemAt } from '@/utils/indexed';

import type { ICriticalSlotEntry } from '../criticalHitResolution/types';

import { isAmmoFeedOrder, withAmmoFeed } from '../ammoFeedOrder';
import { ARM_FLIP_ORDER_ID, withArmsFlipped } from '../armFlip';
import { stalkedBy } from '../bloodStalker';
import { coolantPodOrder, withCoolantPodMode } from '../coolantPods';
import { nextTurnCrewSwap } from '../crewSeats';
import { isMountOrder, mountFacingsAfter } from '../directionalTorsoMounts';
import {
  ghostTargetOrder,
  ghostTargetSwitch,
  withGhostTargetOrder,
  withGhostTargetSwitch,
} from '../ghostTargetState';
import {
  vibrobladeIn,
  withVibrobladeSwitched,
} from '../physicalAttacks/carriedWeapons';
import { applySearchlightOrder, isSearchlightOrder } from '../searchlights';
import { nextTurnAmmoDump, withAmmoDumpOrdered } from './ammoDump';
import { nextTurnRadicalHeatSinks } from './radicalHeatSinks';

type Gear = Pick<
  IUnitGameState,
  | 'capacitorWeaponIds'
  | 'criticalSlotManifest'
  | 'destroyedLocations'
  | 'blueShieldOn'
  | 'blueShieldBurnedOut'
  | 'ppcCapacitors'
  | 'shutdown'
  | 'weaponLocationById'
>;

export const VIBROBLADE_ARMS = ['right_arm', 'left_arm'] as const;

/** The arm's vibroblade while it and the arm are whole. */
export function workingVibroblade(
  unit: Gear,
  location: string,
): ReturnType<typeof vibrobladeIn> {
  return unit.destroyedLocations?.some((lost) => lost === location)
    ? undefined
    : vibrobladeIn(unit.criticalSlotManifest, location);
}

/** 3, 5 or 7 heat a turn for each switched on blade (HeatResolver.java:429-442). */
export function vibrobladeHeat(unit: Gear): number {
  return VIBROBLADE_ARMS.reduce((total, location) => {
    const blade = workingVibroblade(unit, location);
    return total + (blade?.active ? blade.heat : 0);
  }, 0);
}

/** PPCWeapon.java damage and heat of a charge (PPCHandler.java:105-107). */
const CAPACITOR_DAMAGE = 5;
export const CAPACITOR_HEAT = 5;

const isNamed = (entry: ICriticalSlotEntry, name: string): boolean =>
  entry.componentName
    .toLowerCase()
    .replace(/[^a-z]/g, '')
    .includes(name);

export function isPpcWeapon(weaponName: string): boolean {
  return /ppc/i.test(weaponName) && !/capacitor/i.test(weaponName);
}

export interface IPpcCapacitorMount {
  readonly weaponId: string;
  readonly location: string;
  readonly slotIndex: number;
  /** Neither the capacitor nor its location is lost. */
  readonly working: boolean;
}

/**
 * Each capacitor slot with the PPC it feeds: the PPCs and the capacitors of a
 * location pair up in slot order (MekFileParser.java:472-487). A vehicle or a
 * fighter has no slots, so no critical finds its capacitor.
 */
export function ppcCapacitorMounts(unit: Gear): readonly IPpcCapacitorMount[] {
  if (unit.capacitorWeaponIds)
    return unit.capacitorWeaponIds.map((weaponId) => ({
      weaponId,
      location: unit.weaponLocationById?.[weaponId] ?? '',
      slotIndex: -1,
      working: true,
    }));
  return Object.entries(unit.criticalSlotManifest ?? {}).flatMap(
    ([location, entries]) => {
      const ppcs = Array.from(
        new Set(
          entries.flatMap((entry) =>
            entry.componentType === 'weapon' &&
            entry.weaponId &&
            isPpcWeapon(entry.componentName)
              ? [entry.weaponId]
              : [],
          ),
        ),
      );
      return entries
        .filter((entry) => isNamed(entry, 'ppccapacitor'))
        .slice(0, ppcs.length)
        .map((entry, index) => ({
          weaponId: itemAt(ppcs, index),
          location,
          slotIndex: entry.slotIndex,
          working:
            !entry.destroyed &&
            !unit.destroyedLocations?.some((lost) => lost === location),
        }));
    },
  );
}

/** A charge that adds damage, and explodes when hit (Mounted.java:1190). */
export function holdsCharge(charge: PpcCapacitorCharge | undefined): boolean {
  return charge === 'charged' || charge === 'discharging';
}

/** What a PPC's row shows of its capacitor, if it has a charge or takes one. */
export function capacitorRow(
  unit: Pick<IUnitGameState, 'ppcCapacitors'> | undefined,
  weaponId: string,
): { readonly capacitor?: 'charging' | 'charged' } {
  const charge = unit?.ppcCapacitors?.[weaponId];
  if (charge === 'charging') return { capacitor: 'charging' };
  return holdsCharge(charge) ? { capacitor: 'charged' } : {};
}

/** 5 heat a turn for each capacitor charging, held or fired (HeatResolver.java:448). */
export function ppcCapacitorHeat(unit: Gear): number {
  const mounts = ppcCapacitorMounts(unit);
  return (
    CAPACITOR_HEAT *
    Object.keys(unit.ppcCapacitors ?? {}).filter((weaponId) =>
      mounts.some((mount) => mount.weaponId === weaponId && mount.working),
    ).length
  );
}

/**
 * Whether no critical hit or lost location has broken the damper, which
 * spreads over several locations (Entity.java:16109).
 */
export function blueShieldIntact(unit: Gear): boolean {
  return !Object.entries(unit.criticalSlotManifest ?? {}).some(
    ([location, entries]) =>
      entries.some(
        (entry) =>
          isNamed(entry, 'blueshield') &&
          (entry.destroyed ||
            unit.destroyedLocations?.some((lost) => lost === location)),
      ),
  );
}

export function blueShieldActive(unit: Gear): boolean {
  return (
    unit.blueShieldOn === true &&
    unit.blueShieldBurnedOut !== true &&
    unit.shutdown !== true &&
    blueShieldIntact(unit)
  );
}

/** Half of a PPC hit against an active Blue Shield, never less than 1. */
export function damageThroughBlueShield(
  damage: number,
  weaponName: string,
  shielded: boolean,
): number {
  return shielded && isPpcWeapon(weaponName)
    ? Math.max(1, Math.floor(damage / 2))
    : damage;
}

/**
 * What a PPC hit does: 5 more from a charge, then half against an active Blue
 * Shield, never less than 1 (PPCHandler.java:105-133).
 */
export function ppcHitDamage(
  damage: number,
  weaponName: string,
  charged: boolean,
  target?: Gear,
): number {
  if (!isPpcWeapon(weaponName)) return damage;
  const full = damage + (charged ? CAPACITOR_DAMAGE : 0);
  return damageThroughBlueShield(
    full,
    weaponName,
    target !== undefined && blueShieldActive(target),
  );
}

function withoutCharge(entry: ICriticalSlotEntry): ICriticalSlotEntry {
  if (!entry.chargedCapacitor) return entry;
  const { chargedCapacitor: _, explosionDamage: __, ...rest } = entry;
  return rest;
}

/**
 * Mark the critical slots that would explode now: a charged PPC and its
 * capacitor for 15 (TWRulesExplosions.java:163, Mounted.java:1381), a damper
 * that is switched on for 5 (EquipmentType.java:505, Mounted.java:1389).
 */
export function markSwitchedGear(unit: IUnitGameState): IUnitGameState {
  const manifest = unit.criticalSlotManifest;
  if (
    !manifest ||
    (unit.ppcCapacitors === undefined && unit.blueShieldOn === undefined)
  )
    return unit;
  const mounts = ppcCapacitorMounts(unit);
  const damperLive = unit.blueShieldOn === true && blueShieldIntact(unit);
  return {
    ...unit,
    criticalSlotManifest: Object.fromEntries(
      Object.entries(manifest).map(([location, entries]) => [
        location,
        entries.map((entry) => {
          if (isNamed(entry, 'blueshield')) {
            const { explosionDamage: _, ...rest } = entry;
            return damperLive
              ? {
                  ...rest,
                  explosionDamage: 5,
                  explosionRequiresSecondaryEffects: true,
                }
              : rest;
          }
          const mount = mounts.find((candidate) =>
            entry.componentType === 'weapon'
              ? candidate.weaponId === entry.weaponId
              : candidate.location === location &&
                candidate.slotIndex === entry.slotIndex,
          );
          return mount && holdsCharge(unit.ppcCapacitors?.[mount.weaponId])
            ? {
                ...entry,
                chargedCapacitor: mount.weaponId,
                explosionDamage: 15,
              }
            : withoutCharge(entry);
        }),
      ]),
    ),
  };
}

function withCharge(
  unit: IUnitGameState,
  weaponId: string,
  charge: PpcCapacitorCharge | undefined,
): IUnitGameState {
  const { [weaponId]: _, ...others } = unit.ppcCapacitors ?? {};
  return markSwitchedGear({
    ...unit,
    ppcCapacitors: charge ? { ...others, [weaponId]: charge } : others,
  });
}

const changeUnit = (
  state: IGameState,
  unitId: string,
  change: (unit: IUnitGameState) => IUnitGameState,
): IGameState => {
  const unit = state.units[unitId];
  return unit
    ? { ...state, units: { ...state.units, [unitId]: change(unit) } }
    : state;
};

/**
 * A capacitor starts charging at once, and a held charge is let go when the
 * turn ends; the damper switches when the turn ends (MiscType.java:8236,9719).
 */
export function applyEquipmentSwitched(
  state: IGameState,
  payload: IEquipmentSwitchedPayload,
): IGameState {
  const { unitId, weaponId, on } = payload;
  // A light-up changes other units than the one ordered.
  if (isSearchlightOrder(weaponId))
    return applySearchlightOrder(state, payload);
  return changeUnit(state, unitId, (unit) => {
    const dumpBin = ammoDumpOrderBin(weaponId);
    if (dumpBin !== undefined) return withAmmoDumpOrdered(unit, dumpBin, on);
    // A shield changes at once (MiscType.java:4235).
    const shield = shieldOrder(weaponId);
    if (shield) {
      const shieldModes = { ...unit.shieldModes, [shield.arm]: shield.mode };
      return { ...unit, shieldModes };
    }
    // Radical heat sinks switch at once, for this turn (MiscType.java:7141).
    if (weaponId === RADICAL_HEAT_SINKS_ORDER_ID)
      return { ...unit, radicalHeatSinksOn: on };
    // So do coolant pods (AmmoType.java:15428).
    const coolant = coolantPodOrder(weaponId);
    if (coolant) return withCoolantPodMode(unit, coolant);
    if (weaponId === CREW_SWAP_ORDER_ID)
      return { ...unit, crewSwap: on ? 'ordered' : undefined };
    // A vibroblade switches at once (MiscType.java:4347, Mounted.java:540).
    const arm = vibrobladeOrderArm(weaponId);
    if (arm) {
      return {
        ...unit,
        criticalSlotManifest: withVibrobladeSwitched(
          unit.criticalSlotManifest ?? {},
          arm,
          on,
        ),
      };
    }
    if (weaponId === undefined) {
      const present = unit.blueShieldOn === true;
      return {
        ...unit,
        pendingBlueShieldOn: on === present ? undefined : on,
      };
    }
    if (weaponId === ARM_FLIP_ORDER_ID) return withArmsFlipped(unit, on);
    const ghost = ghostTargetOrder(weaponId);
    if (ghost) return withGhostTargetOrder(unit, ghost);
    const gear = ghostTargetSwitch(weaponId);
    if (gear !== undefined) return withGhostTargetSwitch(unit, gear, on);
    const quarry = stalkedBy(weaponId);
    if (quarry !== undefined) return { ...unit, designatedTargetId: quarry };
    if (isAmmoFeedOrder(weaponId)) return withAmmoFeed(unit, weaponId);
    if (isMountOrder(weaponId))
      return { ...unit, mountFacings: mountFacingsAfter(unit, weaponId, on) };
    const charge = unit.ppcCapacitors?.[weaponId];
    if (on) return withCharge(unit, weaponId, charge ? 'charged' : 'charging');
    return withCharge(
      unit,
      weaponId,
      charge === 'charging' ? undefined : 'discharging',
    );
  });
}

export function applyBlueShieldChecked(
  state: IGameState,
  { unitId, turnsUsed, burnedOut }: IBlueShieldCheckedPayload,
): IGameState {
  return changeUnit(state, unitId, (unit) => ({
    ...unit,
    blueShieldTurns: turnsUsed,
    ...(burnedOut ? { blueShieldBurnedOut: true } : {}),
  }));
}

/** A charged capacitor is spent by the shot it fed (PPCHandler.java:73-84). */
export function spendPpcCharge(
  state: IGameState,
  unitId: string,
  weaponId: string,
): IGameState {
  return holdsCharge(state.units[unitId]?.ppcCapacitors?.[weaponId])
    ? changeUnit(state, unitId, (unit) => withCharge(unit, weaponId, 'fired'))
    : state;
}

/** A critical hit on the capacitor or its PPC ends the charge. */
export function afterSwitchedGearCritical(
  unit: IUnitGameState,
  hit: { readonly location: string; readonly slotIndex: number },
  weaponId: string | undefined,
): IUnitGameState {
  const lost = Object.keys(unit.ppcCapacitors ?? {}).find(
    (id) =>
      id === weaponId ||
      ppcCapacitorMounts(unit).some(
        (mount) =>
          mount.weaponId === id &&
          mount.location === hit.location &&
          mount.slotIndex === hit.slotIndex,
      ),
  );
  if (!lost) return markSwitchedGear(unit);
  // A held charge is gone, but the turn's heat for it stays.
  return withCharge(
    unit,
    lost,
    unit.ppcCapacitors?.[lost] === 'charging' ? undefined : 'fired',
  );
}

/** The gear as the next turn starts. */
export function nextTurnSwitchedGear(
  unit: IUnitGameState,
): Partial<IUnitGameState> {
  return {
    // Arms come forward with the new turn (Entity.java:8123).
    ...(unit.armsFlipped ? { armsFlipped: undefined } : {}),
    ...nextTurnRadicalHeatSinks(unit),
    ...nextTurnAmmoDump(unit),
    ...nextTurnCrewSwap(unit),
    ...(unit.ppcCapacitors
      ? {
          ppcCapacitors: Object.fromEntries(
            Object.entries(unit.ppcCapacitors).flatMap(([id, charge]) =>
              charge === 'charging' || charge === 'charged'
                ? [[id, 'charged' as const]]
                : [],
            ),
          ),
        }
      : {}),
    ...(unit.pendingBlueShieldOn !== undefined
      ? {
          blueShieldOn: unit.pendingBlueShieldOn,
          pendingBlueShieldOn: undefined,
        }
      : {}),
  };
}
