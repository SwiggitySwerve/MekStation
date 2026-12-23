/**
 * @spec openspec/changes/version-battle-turn-sequence/specs/replay-library/spec.md
 */
import { GameEventType, GamePhase, GameStatus } from '@/types/gameplay';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSessionCore';
import { replayToSequence } from '@/utils/gameplay/gameSessionReplay';

import { createDemoBattle, createDemoRecording } from '../demoBattle';
import { persistNewInteractiveSessionEvents } from '../InteractiveSession.sessionEvents';

jest.mock('@/services/units/CanonicalUnitService', () => ({
  getCanonicalUnitService: () => ({
    getById: async (id: string) => {
      const data = [
        require('../../../../../public/data/units/battlemechs/2-star-league/standard/Atlas AS7-D.json'),
        require('../../../../../public/data/units/battlemechs/2-star-league/standard/Hunchback HBK-4G.json'),
      ].find((unit) => unit.id === id);
      return data ? { ...data, variant: data.model } : null;
    },
  }),
}));
jest.mock('../InteractiveSession.sessionEvents', () => ({
  ...jest.requireActual('../InteractiveSession.sessionEvents'),
  persistNewInteractiveSessionEvents: jest.fn(),
}));

it('starts a playable version 4 demo with two real stock loadouts and no phantom turns', async () => {
  const host = await createDemoBattle();
  const session = host.getSession();
  expect(session.id).toBe('demo');
  expect(session.currentState).toMatchObject({
    phase: GamePhase.Initiative,
    turn: 1,
    sequencedTurns: true,
    status: GameStatus.Active,
  });
  expect(session.events[0].payload).toMatchObject({
    replayFidelityVersion: 4,
    turnSequence: 'alternating',
  });
  expect(session.units.map((u) => u.unitRef)).toEqual([
    'atlas-as7-d',
    'hunchback-hbk-4g',
  ]);
  for (const unit of session.units) {
    expect(host.getUnitWeapons(unit.id).length).toBeGreaterThan(1);
    expect(host.getMovementCapability(unit.id)?.walkMP).toBeGreaterThan(0);
  }
  expect(replayToSequence(session, session.events.at(-1)!.sequence)).toEqual(
    session.currentState,
  );
  host.advancePhase();
  expect(persistNewInteractiveSessionEvents).not.toHaveBeenCalled();
});

it('plays a complete seeded example with real movement and fire and recovers every event boundary', async () => {
  const events = await createDemoRecording();
  expect(events[0].payload).toMatchObject({
    replayFidelityVersion: 4,
    turnSequence: 'alternating',
  });
  expect(events.at(-1)?.type).toBe(GameEventType.GameEnded);
  const types = events.map((e) => e.type);
  expect(types).toEqual(
    expect.arrayContaining([
      GameEventType.InitiativeOrderSet,
      GameEventType.MovementDeclared,
      GameEventType.AttackDeclared,
      GameEventType.AttackResolved,
    ]),
  );
  const session = hydrateGameSessionFromEvents(
    'demo',
    JSON.parse(JSON.stringify(events)),
  );
  expect(session.currentState.status).toBe(GameStatus.Completed);
  for (const [i, event] of events.entries()) {
    expect(event.gameId).toBe('demo');
    expect(event.sequence).toBe(i);
    const loaded = hydrateGameSessionFromEvents(
      'demo',
      session.events.slice(0, i + 1),
    );
    expect(loaded.currentState).toEqual(
      replayToSequence(session, event.sequence),
    );
  }
  const decisions = (log: typeof events) =>
    log
      .filter((e) =>
        [
          GameEventType.InitiativeOrderSet,
          GameEventType.MovementDeclared,
          GameEventType.AttackResolved,
        ].includes(e.type),
      )
      .map((e) => [e.turn, e.type, e.actorId, e.payload]);
  expect(decisions(await createDemoRecording())).toEqual(decisions(events));
  expect(persistNewInteractiveSessionEvents).not.toHaveBeenCalled();
});
