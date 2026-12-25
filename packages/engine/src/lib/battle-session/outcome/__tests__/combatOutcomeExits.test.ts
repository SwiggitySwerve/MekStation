/**
 * C2: unit exits and pilot death in the combat outcome.
 *
 * Rules follow pinned MegaMek 48fcb2f64 / MekHQ e7adc2c:
 * - ejection leaves a salvageable wreck (TWGameManager.java:30273-30286,
 *   Game.java:1334-1344); retreat is never enemy salvage
 *   (ResolveScenarioTracker.java:568-608);
 * - a pilot is dead at 6 hits (ResolveScenarioTracker.java:2615-2645,
 *   Crew.java:1201-1215, 1252-1258); unconsciousness is not a status.
 *
 * Which exited units become salvage is tested in play, in
 * `salvageEngine.combatOutcomeExits.test.ts`.
 */

import { describe, expect, it } from '@jest/globals';

import type { IUnitDestroyedPayload } from '@/types/gameplay/GameSessionInterfaces';

import {
  PilotFinalStatus,
  type ICombatOutcome,
  type IUnitCombatDelta,
} from '@/types/combat/CombatOutcome';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';
import {
  createPilotHitEvent,
  createUnitDestroyedEvent,
  createUnitRetreatedEvent,
} from '@/utils/gameplay/gameEvents';
import { createGameSession, startGame } from '@/utils/gameplay/gameSession';
import { endGame } from '@/utils/gameplay/gameSessionCore';

import { deriveCombatOutcome } from '../combatOutcome';
import { isSalvageFor, readDeltaExitReason } from '../deltaExitReason';
import {
  config,
  ENEMY,
  STAYER,
  eject,
  retreat,
  outcomeAfter,
  type Step,
  PLAYER,
  at,
  units,
} from './combatOutcomeExits.test-helpers';
const destroy =
  (
    unitId: string,
    cause: IUnitDestroyedPayload['cause'] = 'ct_destroyed',
  ): Step =>
  (s) =>
    createUnitDestroyedEvent(...at(s), unitId, cause);
const pilotHit =
  (
    unitId: string,
    totalWounds: number,
    consciousnessCheckPassed: boolean,
  ): Step =>
  (s) =>
    createPilotHitEvent(
      ...at(s),
      unitId,
      1,
      totalWounds,
      'head_hit',
      true,
      consciousnessCheckPassed,
    );

function deltaOf(outcome: ICombatOutcome, unitId: string): IUnitCombatDelta {
  const delta = outcome.unitDeltas.find((d) => d.unitId === unitId);
  if (!delta) throw new Error(`no delta for ${unitId}`);
  return delta;
}

it('marks who never reached the battle, whom nobody can take', () => {
  let session = startGame(
    createGameSession(
      config,
      units.map((unit) =>
        unit.id === STAYER ? { ...unit, arrivesOnTurn: 5 } : unit,
      ),
    ),
    GameSide.Player,
  );
  session = endGame(session, GameSide.Player, 'destruction');
  const outcome = deriveCombatOutcome(session);
  const [own, enemy, stayer] = outcome.unitDeltas;
  expect(own).not.toHaveProperty('neverArrived');
  expect(isSalvageFor(GameSide.Player, outcome, enemy)).toBe(true);
  expect(stayer.neverArrived).toBe(true);
  expect(stayer).toMatchObject({ destroyed: false, finalStatus: 'intact' });
  expect(isSalvageFor(GameSide.Player, outcome, stayer)).toBe(false);
});

describe('deriveCombatOutcome: exitReason', () => {
  it('records an ejection; the unit is not scored destroyed and the pilot lives', () => {
    const delta = deltaOf(outcomeAfter(eject(PLAYER)), PLAYER);
    expect(delta.exitReason).toBe('ejected');
    expect(delta.destroyed).toBe(false);
    expect(delta.pilotState.killed).toBe(false);
    expect(delta.pilotState.finalStatus).toBe(PilotFinalStatus.Active);
  });

  it('records a retreat', () => {
    expect(deltaOf(outcomeAfter(retreat(ENEMY)), ENEMY).exitReason).toBe(
      'retreated',
    );
  });

  it('omits the field for a unit that stayed, keeping old outcome bytes', () => {
    const outcome = outcomeAfter(retreat(ENEMY));
    expect(deltaOf(outcome, STAYER)).not.toHaveProperty('exitReason');
    expect(deltaOf(outcome, PLAYER)).not.toHaveProperty('exitReason');
  });
});

describe('deriveCombatOutcome: pilot death needs 6 hits', () => {
  it('a destroyed unit with a knocked-out pilot is Unconscious, not KIA', () => {
    const delta = deltaOf(
      outcomeAfter(pilotHit(PLAYER, 3, false), destroy(PLAYER)),
      PLAYER,
    );
    expect(delta.destroyed).toBe(true);
    expect(delta.pilotState.killed).toBe(false);
    expect(delta.pilotState.finalStatus).toBe(PilotFinalStatus.Unconscious);
  });

  it('six wounds is KIA', () => {
    const delta = deltaOf(outcomeAfter(pilotHit(PLAYER, 6, false)), PLAYER);
    expect(delta.pilotState.killed).toBe(true);
    expect(delta.pilotState.finalStatus).toBe(PilotFinalStatus.KIA);
  });

  it.each(['head_destroyed', 'pilot_death'] as const)(
    'a %s destruction is KIA',
    (cause) => {
      const delta = deltaOf(outcomeAfter(destroy(PLAYER, cause)), PLAYER);
      expect(delta.pilotState.killed).toBe(true);
      expect(delta.pilotState.finalStatus).toBe(PilotFinalStatus.KIA);
    },
  );

  it('a destroyed unit with a conscious pilot keeps the pilot', () => {
    const delta = deltaOf(outcomeAfter(destroy(PLAYER)), PLAYER);
    expect(delta.pilotState.killed).toBe(false);
    expect(delta.pilotState.finalStatus).toBe(PilotFinalStatus.Active);
  });
});

describe('readDeltaExitReason: field, then report.log, then null', () => {
  const withoutField = (outcome: ICombatOutcome): ICombatOutcome => ({
    ...outcome,
    unitDeltas: outcome.unitDeltas.map(
      ({ exitReason: _drop, ...rest }) => rest,
    ),
  });

  it('reads the field when present', () => {
    const outcome = outcomeAfter(retreat(ENEMY));
    const forged = {
      ...outcome,
      report: { ...outcome.report, log: [] },
    };
    expect(readDeltaExitReason(forged, deltaOf(forged, ENEMY))).toBe(
      'retreated',
    );
  });

  it('falls back to the first exit event in report.log for an older outcome', () => {
    const legacy = withoutField(outcomeAfter(eject(PLAYER), retreat(ENEMY)));
    expect(readDeltaExitReason(legacy, deltaOf(legacy, PLAYER))).toBe(
      'ejected',
    );
    expect(readDeltaExitReason(legacy, deltaOf(legacy, ENEMY))).toBe(
      'retreated',
    );
  });

  it('a destruction logged before the exit event wins', () => {
    const outcome = withoutField(outcomeAfter(destroy(ENEMY)));
    const log = [
      ...outcome.report.log,
      createUnitRetreatedEvent(
        outcome.matchId,
        outcome.report.log.length,
        1,
        outcome.report.log[0].phase,
        ENEMY,
        'north',
      ),
    ];
    const legacy = { ...outcome, report: { ...outcome.report, log } };
    expect(readDeltaExitReason(legacy, deltaOf(legacy, ENEMY))).toBeNull();
  });

  it('is null when neither the field nor the log records an exit', () => {
    const legacy = withoutField(outcomeAfter());
    expect(readDeltaExitReason(legacy, deltaOf(legacy, STAYER))).toBeNull();
    const noLog = { ...legacy, report: { ...legacy.report, log: [] } };
    expect(readDeltaExitReason(noLog, deltaOf(noLog, STAYER))).toBeNull();
  });
});
