import type { VehicleLocation } from '@/types/construction/UnitLocation';
import type {
  CombatLocation,
  IGameCreatedPayload,
  IUnitGameState,
} from '@/types/gameplay';
import type { ICombatLog } from '@/types/gameplay/GameSessionStateTypes';
import type { WeaponFireMode } from '@/types/gameplay/IndirectFireInterfaces';

import { GamePhase } from '@/types/gameplay';
/**
 * Weapons lost as they fire: a laser's RISC pulse module and a Hyper-Velocity
 * autocannon blow up on an attack roll of 2, a weapon with an Ammo Feed Problem
 * may, and a Clan prototype Ultra is destroyed by the jam that spoils its shot
 * (MegaMek 48fcb2f64a1b).
 */
import { entryAt } from '@/utils/indexed';

import type { ICriticalSlotEntry } from './criticalHitResolution/types';
import type { D6Roller } from './diceTypes';

import {
  jamSpoilsShot,
  recordWeaponJam,
  type WeaponJam,
} from './autocannonJam';
import { resolveCriticalHits } from './criticalHitResolution';
import { appendCritInducedAmmoExplosionEvents } from './gameSessionAttackResolution.ammoExplosions';
import { emitCriticalEvents } from './gameSessionAttackResolutionHelpers';
import { appendEvent } from './gameSessionEvents';
import {
  emitLocationDamage,
  mapVehicleDestructionCause,
} from './gameSessionVehicleAttackResolution';
import { explodeVehicleGun } from './gameSessionVehicleCriticalResolution';
import { buildNativeDamageBatch } from './nativeAttackHitEvents';
import { WEAPON_QUIRK_IDS } from './quirkModifiers/catalog';
import { getWeaponQuirks } from './quirkModifiers/weaponQuirks';
import { workingRiscPulseModule } from './riscPulseModule';
import { rerollAttackCheck } from './spaModifiers/edgeTriggers';
import {
  criticalSlotsNow,
  explosionDamageNow,
  isHyperVelocityAutocannon,
} from './weaponExplosion';

interface IShotRoll {
  readonly unitId: string;
  readonly weaponId: string;
  readonly weaponName: string;
  readonly mode: WeaponFireMode | undefined;
  readonly attackRoll: number;
  /** The jam the roll caused (`jamOnAttackRoll`), which counts shots fired. */
  readonly jam?: WeaponJam;
}

/** The first whole slot of the gun. */
function wholeSlot(
  unit: IUnitGameState,
  weaponId: string,
): { location: string; entry: ICriticalSlotEntry } | undefined {
  const [mount] = Object.entries(unit.criticalSlotManifest ?? {}).flatMap(
    ([location, slots]) =>
      slots
        .filter((slot) => slot.weaponId === weaponId && !slot.destroyed)
        .map((entry) => ({ location, entry })),
  );
  return mount;
}

/** What goes off: the module, or the first whole slot of the gun. */
function explodingSlot(
  unit: IUnitGameState,
  shot: IShotRoll,
): { location: string; entry: ICriticalSlotEntry } | undefined {
  // A prototype Ultra lost as it jams
  // (PrototypeCLUltraWeaponHandler.java:77-84).
  const prototype = jamSpoilsShot(shot.jam);
  if (shot.attackRoll !== 2 && !prototype) return undefined;
  // PulseLaserWeaponHandler.java:72-79.
  if (shot.mode === 'Pulse') return workingRiscPulseModule(unit, shot.weaponId);
  // HVACWeaponHandler.java:102-125, whatever rounds are left.
  if (!prototype && !isHyperVelocityAutocannon(shot.weaponName))
    return undefined;
  return wholeSlot(unit, shot.weaponId);
}

/**
 * The session after the blast, which is the one a critical hit causes, so it
 * is resolved as that critical hit; the same session when nothing goes off. An
 * autocannon that goes off fires nothing.
 */
export function explodeOnTwo<Log extends ICombatLog>(
  session: Log,
  shot: IShotRoll,
  d6Roller: D6Roller,
): Log {
  const unit = entryAt(session.currentState.units, shot.unitId);
  const slot = explodingSlot(unit, shot);
  if (!unit.componentDamage || !slot) return session;
  // Edge may roll the module's 2 again (PulseLaserWeaponHandler.java:72-82).
  const edge =
    shot.mode === 'Pulse' &&
    rerollAttackCheck(unit, 'edge_when_risc_fail', d6Roller);
  if (edge) {
    session = recordWeaponJam(session, shot.unitId, {
      weaponId: shot.weaponId,
      weaponName: shot.weaponName,
      jammed: false,
      ...edge,
    });
    if (edge.roll !== 2) return session;
  }
  return blowUp(session, shot.unitId, slot, d6Roller);
}

/** The gun's slot destroyed as by a critical hit, with the blast that brings. */
function blowUp<Log extends ICombatLog>(
  session: Log,
  unitId: string,
  slot: { location: string; entry: ICriticalSlotEntry },
  d6Roller: D6Roller,
): Log {
  const unit = entryAt(session.currentState.units, unitId);
  if (!unit.componentDamage) return session;
  const { events } = resolveCriticalHits(
    unitId,
    slot.location as CombatLocation,
    {
      ...unit.criticalSlotManifest,
      ...criticalSlotsNow(unit, { [slot.location]: [slot.entry] }),
    },
    unit.componentDamage,
    () => 1,
    1,
  );
  return appendCritInducedAmmoExplosionEvents({
    session: emitCriticalEvents(
      session,
      events,
      session.currentState.turn,
      unitId,
      { phase: GamePhase.WeaponAttack },
    ),
    criticalEvents: events,
    targetId: unitId,
    d6Roller,
    phase: GamePhase.WeaponAttack,
  });
}

/** A shot drawn from a bin, as the weapon's feed sees it. */
interface IFedShot {
  readonly unitId: string;
  readonly weaponId: string;
  readonly weaponName: string;
  readonly attackRoll: number;
  readonly binId: string;
  /** Rounds left in that bin once this shot's are gone. */
  readonly roundsLeft: number;
}

/**
 * The vehicle's own blast: the gun is destroyed and its location takes the
 * round (TWGameManager.java:24495, AmmoWeaponHandler.java:224-242).
 */
function blowUpVehicleGun<Log extends ICombatLog>(
  session: Log,
  shot: IFedShot,
  damage: number,
  d6Roller: D6Roller,
): Log {
  const unit = entryAt(session.currentState.units, shot.unitId);
  const combat = unit.combatState;
  const created = session.events[0]?.payload as IGameCreatedPayload | undefined;
  const definition = created?.units?.find(({ id }) => id === shot.unitId);
  const [location] =
    Object.entries(
      definition?.vehicleInit?.criticalAvailability?.weaponsByLocation ?? {},
    ).find(([, guns]) => guns?.some(({ id }) => id === shot.weaponId)) ?? [];
  if (combat?.kind !== 'vehicle' || !location) return session;
  const ids = { attackerId: shot.unitId, targetId: shot.unitId };
  return buildNativeDamageBatch(
    {
      ...ids,
      gameId: session.id,
      turn: session.currentState.turn,
      phase: GamePhase.WeaponAttack,
      history: session.events,
    },
    (output) => {
      const vehicle = explodeVehicleGun(
        {
          output,
          targetDefinition: definition,
          targetId: shot.unitId,
          location: location as VehicleLocation,
          targetState: unit,
          d6Roller,
          emitDamage: (damaged) => emitLocationDamage(ids, [damaged], output),
        },
        combat.state,
        { id: shot.weaponId, name: shot.weaponName },
        damage,
      );
      return vehicle.destroyed
        ? mapVehicleDestructionCause(vehicle.destructionCause)
        : undefined;
    },
  ).reduce((log, event) => appendEvent(log, event), session);
}

/**
 * Ammo Feed Problem: a 'Mech's or vehicle's weapon fed with rounds, firing on an attack
 * roll of 2, rolls 2d6. On 10 or 11 it jams; on 12 a round also goes off in
 * it, doing a round's explosion damage while its bin holds more
 * (AmmoWeaponHandler.java:149-213, WeaponMounted.java:125-135). The shot is
 * lost either way; the same session is returned when nothing happens. Only
 * such a weapon on that roll draws dice. A platoon never rolls
 * (AmmoWeaponHandler.java:164). Squads, ProtoMechs and aircraft do not roll
 * here: their damage owners take armor first, and an explosion skips it
 * (TWDamageManager.java:3482).
 */
export function ammoFeedFault<Log extends ICombatLog>(
  session: Log,
  shot: IFedShot,
  d6Roller: D6Roller,
): Log {
  const unit = entryAt(session.currentState.units, shot.unitId);
  if (
    shot.attackRoll !== 2 ||
    (unit.combatState && unit.combatState.kind !== 'vehicle') ||
    !getWeaponQuirks(unit.weaponQuirks, shot.weaponId).includes(
      WEAPON_QUIRK_IDS.AMMO_FEED_PROBLEMS,
    )
  )
    return session;
  const roll = d6Roller() + d6Roller();
  if (roll < 10) return session;
  const jammed = recordWeaponJam(session, shot.unitId, {
    weaponId: shot.weaponId,
    weaponName: shot.weaponName,
    jammed: true,
    roll: shot.attackRoll,
  });
  if (roll < 12) return jammed;
  const damage =
    shot.roundsLeft > 0
      ? unit.ammoState?.[shot.binId]?.damagePerRound
      : undefined;
  if (unit.combatState)
    return blowUpVehicleGun(
      jammed,
      shot,
      damage ?? explosionDamageNow(shot.weaponId, shot.weaponName, unit),
      d6Roller,
    );
  const mount = wholeSlot(unit, shot.weaponId);
  if (!mount) return jammed;
  return blowUp(
    jammed,
    shot.unitId,
    { ...mount, entry: { ...mount.entry, explosionDamage: damage } },
    d6Roller,
  );
}
