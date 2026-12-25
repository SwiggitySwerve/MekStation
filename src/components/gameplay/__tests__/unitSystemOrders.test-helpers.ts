/** A catalog unit about to fire that may be given an order for its systems. */
import type { InteractiveSession } from '@/engine/InteractiveSession';
import type { IUnitGameState } from '@/types/gameplay';

import { pilot, readCatalogUnit } from '@/engine/__tests__/catalogBattle';
import { recordEvent } from '@/engine/__tests__/recordEvent';
import { adaptUnitFromData } from '@/engine/adapters/CompendiumAdapter';
import { createLiveBattleEngine } from '@/engine/createLiveBattleEngine';
import { VehicleLocation } from '@/types/construction/UnitLocation';
import { GamePhase, GameSide } from '@/types/gameplay';
import { createCriticalHitResolvedEvent } from '@/utils/gameplay/gameEvents';
import { pendingInitiativeWinner } from '@/utils/gameplay/turnSequence';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
const ARCHER = 'battlemechs/4-clan-invasion/advanced/Archer ARC-7L';
const DEMOLISHER = 'vehicles/Demolisher Heavy Tank (Defensive)';

/** The unit under orders, on the player's side. */
export const ACTOR = 'actor';

function deployed(file: string, side: GameSide, id: string) {
  const unit = adaptUnitFromData(readCatalogUnit(file), { side });
  if (!unit) throw new Error(`Unit did not load: ${file}`);
  return { ...unit, id };
}

/** A new live battle, both sides holding until the actor may shoot. */
function battleOf(
  file: string,
  abilities?: readonly string[],
): InteractiveSession {
  const session = createLiveBattleEngine({ seed: 7 }).createInteractiveSession(
    [deployed(file, GameSide.Player, ACTOR)],
    [deployed(ATLAS, GameSide.Opponent, 'enemy')],
    [
      { ...pilot(ACTOR, GameSide.Player), ...(abilities && { abilities }) },
      pilot('enemy', GameSide.Opponent),
    ],
  );
  for (let step = 0; step < 12; step++) {
    const active = session.getActiveUnitId();
    const { phase } = session.getState();
    if (phase === GamePhase.WeaponAttack && active === ACTOR) return session;
    if (active) session.passActivation(active);
    else {
      const chooses = pendingInitiativeWinner(session.getSession()) !== null;
      session.advancePhase(chooses ? GameSide.Player : undefined);
    }
  }
  throw new Error('The unit never came to shoot');
}

export const stealthBattle = (): InteractiveSession => battleOf(ARCHER);
export const tankBattle = (): InteractiveSession => battleOf(DEMOLISHER);
/** A platoon or a 'Mech crew with suicide implants. */
export const implantBattle = (unit: 'platoon' | 'mek'): InteractiveSession =>
  battleOf(
    unit === 'mek' ? ATLAS : 'infantry/clan-foot-point-anti-mech-flamer',
    ['suicide_implants'],
  );

export function jamTurret(session: InteractiveSession): void {
  recordEvent(session, ({ id, currentState: { turn, phase } }, sequence) => {
    const hit = createCriticalHitResolvedEvent(
      id,
      sequence,
      turn,
      phase,
      ACTOR,
      VehicleLocation.TURRET,
      0,
      'turret',
      'Turret jammed',
      'turret_jammed',
      false,
    );
    return { ...hit, payload: { ...hit.payload, clearableTurretJam: true } };
  });
}

export const actor = (session: InteractiveSession): IUnitGameState =>
  session.getSession().currentState.units[ACTOR];

export function turretJammed(session: InteractiveSession): boolean {
  const { combatState } = actor(session);
  if (combatState?.kind !== 'vehicle') throw new Error('Not a vehicle');
  return combatState.state.turretLock.primaryJammed === true;
}
