import type { IGameSession } from '@/types/gameplay';

import { entryAt, itemAt } from '@/utils/indexed';

import type { IResolveWeaponHitInput } from './gameSessionAttackResolution.hit';

import {
  computeDamageableCoverTerrainChange,
  resolveTargetDamageableCoverProvider,
} from './damageableCover';
import { createTerrainChangedEvent } from './gameEvents';
import { appendEvent } from './gameSessionCore';
import {
  losOptionsForEndpoints,
  resolveOccupiedLineOfSightContext,
} from './lineOfSight.occupied';
import { resolveGroundedDropshipCoverHit } from './nativeAttackHitEvents';
import { effectiveSessionGrid } from './sessionTerrain';
import { targetCoverOptionsForUnitState } from './terrainCover';
import { sessionCombatState } from './unitRosterTypes';

/** Called only after the recorded cover modifier absorbed a leg hit. */
export function appendAbsorbedCoverDamage(
  session: IGameSession,
  input: IResolveWeaponHitInput,
  damage: number,
  isIndirect: boolean,
): IGameSession {
  const grid = effectiveSessionGrid(session, input.grid);
  if (!grid) return session;
  const currentState = sessionCombatState(session);
  const { units, phase, turn } = currentState;
  const sight = resolveOccupiedLineOfSightContext({
    grid,
    units,
    optionalRules: session.config.optionalRules,
  });
  const provider = resolveTargetDamageableCoverProvider({
    grid: sight.grid,
    losOptions: losOptionsForEndpoints(
      sight,
      input.attackerId,
      input.targetState.id,
      units,
    ),
    attackerPosition: entryAt(units, input.attackerId).position,
    targetPosition: input.targetState.position,
    coverOptions: targetCoverOptionsForUnitState(input.targetState),
    isIndirect,
  });
  if (provider?.kind === 'grounded-dropship' && provider.unitId) {
    const events = resolveGroundedDropshipCoverHit({
      currentState,
      history: session.events,
      gameId: session.id,
      attackerId: input.attackerId,
      targetId: provider.unitId,
      damage,
      d6Roller:
        input.criticalD6Roller ??
        input.diceRoller.d6 ??
        (() => itemAt(input.diceRoller().dice, 0)),
    });
    return events.reduce(appendEvent, session);
  }
  const change = computeDamageableCoverTerrainChange({
    grid,
    provider,
    attackerId: input.attackerId,
    damage,
  });
  if (!change) return session;
  return appendEvent(
    session,
    createTerrainChangedEvent(
      session.id,
      session.events.length,
      turn,
      phase,
      change,
    ),
  );
}
