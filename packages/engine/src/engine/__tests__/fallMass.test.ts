/**
 * A launch names its units by catalog reference, so the roster it starts from
 * carries no mass. The battle has to record the mass the catalog gives, or
 * every unit falls as if it weighed the same.
 */
import type { IUnitFellPayload } from '@/types/gameplay';

import { GameEventType, GameSide, PSRTrigger } from '@/types/gameplay';
import { turnUnit } from '@/utils/gameplay/__tests__/sequencedRoster';
import { createPSRTriggeredEvent } from '@/utils/gameplay/gameEvents';
import { appendEvent } from '@/utils/gameplay/gameSessionCore';
import { resolvePendingPSRs } from '@/utils/gameplay/gameSessionPSR';
import { createDiceRoll } from '@/utils/gameplay/hitLocation';

import type { IAdaptedUnit } from '../types';

import { GameEngine } from '../GameEngine';

function launchUnit(id: string) {
  const { tonnage: _mass, ...unit } = turnUnit(id);
  return unit;
}

function catalogUnit(id: string, tonnage: number): IAdaptedUnit {
  const { armorByLocation, structureByLocation } = turnUnit(id);
  return {
    id,
    side: id === 'p' ? GameSide.Player : GameSide.Opponent,
    tonnage,
    weapons: [],
    armor: armorByLocation ?? {},
    structure: structureByLocation ?? {},
    walkMP: 3,
    runMP: 5,
    jumpMP: 0,
  } as unknown as IAdaptedUnit;
}

it.each([
  [100, 10],
  [20, 2],
])('drops a %i-ton unit for %i damage in a launched battle', (tons, damage) => {
  const opened = new GameEngine({ seed: 3, sequencedTurns: true })
    .createInteractiveSession(
      [catalogUnit('p', tons)],
      [catalogUnit('o', 50)],
      [launchUnit('p'), launchUnit('o')],
    )
    .getSession();
  const owed = appendEvent(
    opened,
    createPSRTriggeredEvent({
      gameId: opened.id,
      sequence: opened.events.length,
      turn: opened.currentState.turn,
      phase: opened.currentState.phase,
      unitId: 'p',
      reason: '20+ damage this phase',
      additionalModifier: 0,
      triggerSource: PSRTrigger.PhaseDamage20Plus,
      reasonCode: PSRTrigger.PhaseDamage20Plus,
    }),
  );

  const fallen = resolvePendingPSRs(owed, () => createDiceRoll(1, 1));

  const fell = fallen.events.find(
    (event) => event.type === GameEventType.UnitFell,
  )?.payload as IUnitFellPayload | undefined;
  expect(fell?.fallDamage).toBe(damage);
});
