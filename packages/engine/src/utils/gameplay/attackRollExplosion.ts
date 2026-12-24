import type {
  CombatLocation,
  IGameSession,
  IUnitGameState,
} from '@/types/gameplay';
import type { WeaponFireMode } from '@/types/gameplay/IndirectFireInterfaces';

import { GamePhase } from '@/types/gameplay';
/**
 * Weapons that blow up as they fire, on an attack roll of 2: a laser's RISC
 * pulse module and a Hyper-Velocity autocannon (MegaMek 48fcb2f64a1b).
 */
import { entryAt } from '@/utils/indexed';

import type { ICriticalSlotEntry } from './criticalHitResolution/types';
import type { D6Roller } from './diceTypes';

import { resolveCriticalHits } from './criticalHitResolution';
import { appendCritInducedAmmoExplosionEvents } from './gameSessionAttackResolution.ammoExplosions';
import { emitCriticalEvents } from './gameSessionAttackResolutionHelpers';
import { workingRiscPulseModule } from './riscPulseModule';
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
  if (shot.attackRoll !== 2) return undefined;
  // PulseLaserWeaponHandler.java:72-79.
  if (shot.mode === 'Pulse') return workingRiscPulseModule(unit, shot.weaponId);
  // HVACWeaponHandler.java:102-125, whatever rounds are left.
  if (!isHyperVelocityAutocannon(shot.weaponName)) return undefined;
  const [mount] = Object.entries(unit.criticalSlotManifest ?? {}).flatMap(
    ([location, slots]) =>
      slots
        .filter((slot) => slot.weaponId === shot.weaponId && !slot.destroyed)
        .map((entry) => ({ location, entry })),
  );
  return mount;
}

/**
 * The criticals of what goes off on this attack roll, undefined when nothing
 * does. The blast is the one a critical hit causes, so it is resolved as that
 * critical hit. An autocannon that goes off fires nothing.
 */
export function attackRollBlast(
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

/** The session after the blast; the same session when nothing goes off. */
export function explodeOnTwo(
  session: IGameSession,
  shot: IShotRoll,
  d6Roller: D6Roller,
): IGameSession {
  const blast = attackRollBlast(
    entryAt(session.currentState.units, shot.unitId),
    shot,
  );
  if (!blast) return session;
  return appendCritInducedAmmoExplosionEvents({
    session: emitCriticalEvents(
      session,
      blast.events,
      session.currentState.turn,
      shot.unitId,
      { phase: GamePhase.WeaponAttack },
    ),
    criticalEvents: blast.events,
    targetId: shot.unitId,
    d6Roller,
    phase: GamePhase.WeaponAttack,
  });
}
