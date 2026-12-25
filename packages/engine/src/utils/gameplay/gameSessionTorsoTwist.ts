import {
  type Facing,
  GamePhase,
  GameStatus,
  type IFacingChangedPayload,
  type IGameEvent,
  type IGameSession,
  type IGameState,
  type IUnitGameState,
} from '@/types/gameplay';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { entryAt } from '@/utils/indexed';

import { armsHoldTorso } from './armFlip';
import { primaryTargetThisTurn } from './attackTargets';
import { getTorsoTwistFromSecondaryFacing } from './firingArc';
import { createFacingChangedEvent } from './gameEvents';
import { appendEvent } from './gameSessionEvents';
import { pivotVehicleTurret } from './gameSessionVehiclePivot';
import { isPrimaryTurretLocked } from './vehicleFiringArc';
import { torsoTwistRange } from './weaponMountFiringArc';

type TorsoTwistLegalityReason =
  | 'inactive-session'
  | 'wrong-phase'
  | 'unknown-unit'
  | 'unit-inactive'
  | 'non-battlemech'
  | 'prone'
  | 'bracing'
  | 'already-twisted'
  | 'already-fired'
  | 'no-twist-quirk'
  | 'arms-flipped'
  | 'quad-torso'
  | 'invalid-facing';

type TorsoTwistLegality =
  | { readonly ok: true; readonly secondaryFacing: Facing }
  | { readonly ok: false; readonly reason: TorsoTwistLegalityReason };

export function torsoTwist(
  session: IGameSession,
  unitId: string,
  secondaryFacing: Facing,
): IGameSession {
  // A tank takes the same order for its main turret (Tank.java:550-567).
  if (session.currentState.units[unitId]?.combatState?.kind === 'vehicle')
    return pivotVehicleTurret(session, unitId, secondaryFacing);
  const legality = validateTorsoTwist(session, unitId, secondaryFacing);
  if (!legality.ok) return session;

  return appendEvent(
    session,
    createFacingChangedEvent(
      session.id,
      session.events.length,
      session.currentState.turn,
      session.currentState.phase,
      unitId,
      torsoTwistPayload(
        entryAt(session.currentState.units, unitId).facing,
        legality.secondaryFacing,
      ),
    ),
  );
}

/** The session with the torso or main turret, then the front turret, turned. */
export function turnToFire(
  session: IGameSession,
  unitId: string,
  {
    secondaryFacing,
    frontTurretFacing,
  }: {
    readonly secondaryFacing?: number;
    readonly frontTurretFacing?: number;
  },
): IGameSession {
  const twisted =
    secondaryFacing === undefined
      ? session
      : torsoTwist(session, unitId, secondaryFacing as Facing);
  return frontTurretFacing === undefined
    ? twisted
    : pivotVehicleTurret(twisted, unitId, frontTurretFacing as Facing, 'front');
}

/** The recorded facts of one twist; local and peer-to-peer play share it. */
export function torsoTwistPayload(
  facing: Facing,
  secondaryFacing: Facing,
): Omit<IFacingChangedPayload, 'unitId'> {
  const twist = getTorsoTwistFromSecondaryFacing(facing, secondaryFacing);
  return { secondaryFacing, ...(twist ? { twist } : {}) };
}

export function validateTorsoTwist(
  session: IGameSession,
  unitId: string,
  secondaryFacing: Facing,
): TorsoTwistLegality {
  const { phase, status } = session.currentState;
  if (status !== GameStatus.Active)
    return { ok: false, reason: 'inactive-session' };
  if (phase !== GamePhase.WeaponAttack)
    return { ok: false, reason: 'wrong-phase' };

  const unit = session.currentState.units[unitId];
  if (!unit) return { ok: false, reason: 'unknown-unit' };
  if (
    unit.destroyed ||
    unit.hasRetreated ||
    unit.hasEjected ||
    !unit.pilotConscious ||
    unit.shutdown
  ) {
    return { ok: false, reason: 'unit-inactive' };
  }
  if (!isBattleMechLike(unit.unitType) && unit.combatState?.kind !== 'proto') {
    return { ok: false, reason: 'non-battlemech' };
  }
  if (unit.prone) return { ok: false, reason: 'prone' };
  if (unit.isBracing) return { ok: false, reason: 'bracing' };
  const range = torsoTwistRange(unit);
  if (range === 0) {
    return { ok: false, reason: unit.isQuad ? 'quad-torso' : 'no-twist-quirk' };
  }
  if (isAlreadyTwisted(unit)) {
    return { ok: false, reason: 'already-twisted' };
  }
  if (armsHoldTorso(session, unitId))
    return { ok: false, reason: 'arms-flipped' };

  // Shots declared at a hex were aimed from the torso as it stands.
  if (primaryTargetThisTurn(session, unitId) !== undefined)
    return { ok: false, reason: 'already-fired' };

  const normalized = normalizeFacing(secondaryFacing);
  if (hexsideDistance(unit.facing, normalized) > range) {
    return { ok: false, reason: 'invalid-facing' };
  }

  return { ok: true, secondaryFacing: normalized };
}

/**
 * A new turn turns every torso and turret forward, but not a locked turret
 * (Mek.java:1258, Tank.java:1124-1127, MegaMek 48fcb2f64). Each reset is an
 * event of its own, so a battle recorded without one rebuilds as it was.
 */
export function torsoResetEvents(
  { turn, units }: IGameState,
  gameId: string,
  nextSequence: number,
): readonly IGameEvent[] {
  return Object.values(units)
    .filter(
      (unit) =>
        !unit.destroyed &&
        !unit.hasRetreated &&
        !unit.hasEjected &&
        isAlreadyTwisted(unit) &&
        !(
          unit.combatState?.kind === 'vehicle' &&
          isPrimaryTurretLocked(unit.combatState.state)
        ),
    )
    .map(({ facing, id }, index) =>
      createFacingChangedEvent({
        gameId,
        sequence: nextSequence + index,
        turn,
        phase: GamePhase.Initiative,
        unitId: id,
        payload: { secondaryFacing: facing },
      }),
    );
}

export function normalizeFacing(facing: number): Facing {
  return (((Math.trunc(facing) % 6) + 6) % 6) as Facing;
}

function isBattleMechLike(unitType: string | undefined): boolean {
  return (
    unitType === undefined ||
    unitType === UnitType.BATTLEMECH ||
    unitType === UnitType.OMNIMECH ||
    unitType === UnitType.INDUSTRIALMECH
  );
}

export function isAlreadyTwisted(
  unit: Pick<IUnitGameState, 'facing' | 'secondaryFacing' | 'torsoTwist'>,
): boolean {
  if (unit.torsoTwist !== undefined) return true;
  return (
    unit.secondaryFacing !== undefined &&
    normalizeFacing(unit.secondaryFacing) !== normalizeFacing(unit.facing)
  );
}

function hexsideDistance(from: Facing, to: Facing): number {
  const diff = Math.abs(normalizeFacing(to) - normalizeFacing(from));
  return Math.min(diff, 6 - diff);
}
