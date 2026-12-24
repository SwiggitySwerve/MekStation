import type { CombatLocation, IUnitGameState } from '@/types/gameplay';
import type { ICombatLog } from '@/types/gameplay/GameSessionStateTypes';
import type { WeaponFireMode } from '@/types/gameplay/IndirectFireInterfaces';

import { GamePhase } from '@/types/gameplay';
/**
 * Weapons lost as they fire: a laser's RISC pulse module and a Hyper-Velocity
 * autocannon blow up on an attack roll of 2, and a Clan prototype Ultra firing
 * twice is destroyed on a 3 or less (MegaMek 48fcb2f64a1b).
 */
import { entryAt } from '@/utils/indexed';

import type { ICriticalSlotEntry } from './criticalHitResolution/types';
import type { D6Roller } from './diceTypes';

import { recordWeaponJam } from './autocannonJam';
import { isClanPrototypeUltra } from './autocannonModes';
import { resolveCriticalHits } from './criticalHitResolution';
import { appendCritInducedAmmoExplosionEvents } from './gameSessionAttackResolution.ammoExplosions';
import { emitCriticalEvents } from './gameSessionAttackResolutionHelpers';
import { workingRiscPulseModule } from './riscPulseModule';
import { rerollAttackCheck } from './spaModifiers/edgeTriggers';
import { criticalSlotsNow, isHyperVelocityAutocannon } from './weaponExplosion';

interface IShotRoll {
  readonly unitId: string;
  readonly weaponId: string;
  readonly weaponName: string;
  readonly mode: WeaponFireMode | undefined;
  readonly attackRoll: number;
}

/** What goes off: the module, or the first whole slot of the gun. */
function explodingSlot(
  unit: IUnitGameState,
  shot: IShotRoll,
): { location: string; entry: ICriticalSlotEntry } | undefined {
  // PrototypeCLUltraWeaponHandler.java:77-84.
  const prototype =
    shot.mode === 'Burst2' &&
    shot.attackRoll <= 3 &&
    isClanPrototypeUltra(shot.weaponId);
  if (shot.attackRoll !== 2 && !prototype) return undefined;
  // PulseLaserWeaponHandler.java:72-79.
  if (shot.mode === 'Pulse') return workingRiscPulseModule(unit, shot.weaponId);
  // HVACWeaponHandler.java:102-125, whatever rounds are left.
  if (!prototype && !isHyperVelocityAutocannon(shot.weaponName))
    return undefined;
  const [mount] = Object.entries(unit.criticalSlotManifest ?? {}).flatMap(
    ([location, slots]) =>
      slots
        .filter((slot) => slot.weaponId === shot.weaponId && !slot.destroyed)
        .map((entry) => ({ location, entry })),
  );
  return mount;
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
  const blast = criticalsOnTwo(unit, shot);
  if (!blast) return session;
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
  const { events } = blast;
  return appendCritInducedAmmoExplosionEvents({
    session: emitCriticalEvents(
      session,
      events,
      session.currentState.turn,
      shot.unitId,
      { phase: GamePhase.WeaponAttack },
    ),
    criticalEvents: events,
    targetId: shot.unitId,
    d6Roller,
    phase: GamePhase.WeaponAttack,
  });
}

/**
 * The critical hit the blast is on the unit's own slots, or undefined when
 * nothing goes off. The player's battle and the simulator both apply it.
 */
export function criticalsOnTwo(
  unit: IUnitGameState,
  shot: IShotRoll,
): ReturnType<typeof resolveCriticalHits> | undefined {
  const slot = explodingSlot(unit, shot);
  if (!unit.componentDamage || !slot) return undefined;
  return resolveCriticalHits(
    shot.unitId,
    slot.location as CombatLocation,
    {
      ...unit.criticalSlotManifest,
      ...criticalSlotsNow(unit, { [slot.location]: [slot.entry] }),
    },
    unit.componentDamage,
    () => 1,
    1,
  );
}
