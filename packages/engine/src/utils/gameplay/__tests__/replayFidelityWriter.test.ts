import '@/lib/p2p/localBattleHost';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

import type { IGameEvent } from '@/types/gameplay';

import { createDemoSession } from '@/__fixtures__/gameplay/demoSession';
import { createMinimalGrid } from '@/engine/GameEngine.helpers';
import {
  InteractiveSession,
  recoverInteractiveSession,
} from '@/engine/InteractiveSession';
import {
  hydrateRecoverableSessionFromMatchLog,
  hydrateSessionFromMatchLog,
} from '@/engine/InteractiveSession.persistence';
import { buildMirrorSessionGated } from '@/lib/multiplayer/mirrorMatchSession';
import { rebuildSessionFromEvents } from '@/lib/multiplayer/server/MatchRecovery';
import { foldMatchSession } from '@/lib/multiplayer/server/MatchSessionProjector';
import { recoverServerInteractiveSession } from '@/lib/multiplayer/server/matchUnitBootstrap';
import { buildHostSession } from '@/lib/multiplayer/server/ServerMatchHostBootstrap';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import {
  LIVE_TURN_RELEASE,
  RECORDED_BATTLE_RELEASE,
  REPLAY_FIDELITY_RULES,
  REPLAY_FIDELITY_RELEASES,
  readReplayFidelityVersion,
  assertReplayFidelityRuleRelease,
  isReplayFidelityRuleEnabled,
} from '@/types/gameplay/ReplayFidelityVersion';
/** @spec openspec/specs/replay-library/spec.md */
import { historicalBattleOpening } from '@/utils/gameplay/__tests__/historicalBattle';
import { createGameCreatedEvent } from '@/utils/gameplay/gameEvents/lifecycle';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSessionCore';

import {
  R11A_RELEASE,
  C1C_2B_WITNESS,
} from './replayFidelityVersion.rules.fixture';

describe('producer-rules version contract', () => {
  it('stamps MP bootstrap and the runtime demo', () => {
    const { session } = buildHostSession({
      mapRadius: 3,
      turnLimit: 1,
      random: new SeededRandom(42),
      grid: createMinimalGrid(3),
      playerUnits: [],
      opponentUnits: [],
      gameUnits: [],
      diceSeed: 42,
    });
    expect(session.getSession().events[0].payload).toHaveProperty(
      'replayFidelityVersion',
      3,
    );
    expect(createDemoSession().events[0].payload).toHaveProperty(
      'replayFidelityVersion',
      3,
    );
  });

  it('stamps both factory overloads with the shared writer 3', () => {
    const config = {
      mapRadius: 3,
      turnLimit: 1,
      victoryConditions: [],
      optionalRules: [],
    };
    expect(RECORDED_BATTLE_RELEASE.writer).toBe(3);
    for (const event of [
      createGameCreatedEvent('stamp-test', config, []),
      createGameCreatedEvent({ gameId: 'stamp-test', config, units: [] }),
    ])
      expect(event.payload).toHaveProperty('replayFidelityVersion', 3);
  });

  it('keeps the historical recording raw bytes and absent stamp unchanged on import/export', () => {
    const bytes = readFileSync(
      'e2e/scenario-packs/encounter/combat-midbattle.matchlog.json',
    );
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(
      '4366ce6cb897f79ea9f75e9b88a48f21db16864e56c58cbe790d7fa72c6833a9',
    );
    const stored = JSON.parse(bytes.toString('utf8')) as {
      matchId: string;
      events: IGameEvent[];
    };
    const before = JSON.stringify(stored.events);
    const session = hydrateGameSessionFromEvents(stored.matchId, stored.events);
    expect(readReplayFidelityVersion(session.events[0].payload)).toBe(1);
    expect(
      Object.hasOwn(session.events[0].payload, 'replayFidelityVersion'),
    ).toBe(false);
    expect(JSON.stringify(session.events)).toBe(before);
    expect(
      readFileSync(
        'e2e/scenario-packs/encounter/combat-midbattle.matchlog.json',
      ),
    ).toEqual(bytes);
  });

  it('keeps release 2 rule-free and appends release 3 alongside the historical witness', () => {
    expect(REPLAY_FIDELITY_RULES).toBe(LIVE_TURN_RELEASE.rules);
    expect(REPLAY_FIDELITY_RELEASES).toEqual([
      { writer: 1, rules: {} },
      R11A_RELEASE,
      RECORDED_BATTLE_RELEASE,
      LIVE_TURN_RELEASE,
    ]);
    const next = {
      writer: C1C_2B_WITNESS.writer,
      rules: { counter: C1C_2B_WITNESS.rule },
    };
    expect(() =>
      assertReplayFidelityRuleRelease(R11A_RELEASE, next),
    ).not.toThrow();
    expect(() =>
      assertReplayFidelityRuleRelease(R11A_RELEASE, { ...next, writer: 4 }),
    ).toThrow();
    expect(() =>
      assertReplayFidelityRuleRelease(R11A_RELEASE, {
        ...next,
        rules: { counter: { ...next.rules.counter, introducedIn: 2 } },
      }),
    ).toThrow();
    const counter = (version: number) =>
      isReplayFidelityRuleEnabled(version, next.rules.counter)
        ? C1C_2B_WITNESS.after
        : C1C_2B_WITNESS.before;
    expect(counter(2)).toBe(7);
    expect(counter(3)).toBe(8);
    expect(counter(4)).toBe(8);
    expect(() =>
      assertReplayFidelityRuleRelease(next, {
        writer: 4,
        rules: { counter: { introducedIn: 3, definition: 'changed old rule' } },
      }),
    ).toThrow();
    expect(() =>
      assertReplayFidelityRuleRelease(next, { writer: 4, rules: {} }),
    ).toThrow();
    expect(() =>
      assertReplayFidelityRuleRelease(next, {
        writer: 4,
        rules: { counter: { ...next.rules.counter, introducedIn: 4 } },
      }),
    ).toThrow();
    expect(() =>
      isReplayFidelityRuleEnabled(2, {
        ...C1C_2B_WITNESS.rule,
        introducedIn: 2,
      }),
    ).toThrow();
    expect(() =>
      isReplayFidelityRuleEnabled(3, {
        ...C1C_2B_WITNESS.rule,
        introducedIn: 2,
      }),
    ).toThrow();
  });
});

describe('retained histories keep their producer stamp', () => {
  const stampOf = (events: readonly IGameEvent[]): unknown =>
    Object.hasOwn(events[0].payload, 'replayFidelityVersion')
      ? Reflect.get(events[0].payload, 'replayFidelityVersion')
      : 'absent';

  it.each([undefined, 1, 2] as const)(
    'keeps stamp %s on every import, recovery, adoption and mirror path',
    async (version) => {
      const source = { id: 'retained-match' };
      const retained = [
        historicalBattleOpening(
          source.id,
          {
            mapRadius: 3,
            turnLimit: 1,
            victoryConditions: [],
            optionalRules: [],
          },
          [],
          version ?? 'absent',
        ),
      ];
      const bytes = JSON.stringify(retained);
      const copy = () => JSON.parse(bytes) as IGameEvent[];
      const storage = { getEventsForMatch: async () => copy() };
      const hydrated = hydrateGameSessionFromEvents(source.id, copy());
      const mirror = buildMirrorSessionGated(copy());
      if (mirror.kind !== 'session') throw new Error(mirror.kind);
      const paths: Record<string, readonly IGameEvent[]> = {
        hydrate: hydrated.events,
        matchLog: (await hydrateSessionFromMatchLog(source.id, storage)).events,
        recoverable: (
          await hydrateRecoverableSessionFromMatchLog(source.id, storage)
        ).events,
        fromMatchLog: (
          await InteractiveSession.fromMatchLog(source.id, storage)
        ).events,
        coldRecovery: (
          await recoverInteractiveSession(source.id, storage)
        ).getSession().events,
        adopt: (
          await InteractiveSession.fromSessionAsync(hydrated)
        ).getSession().events,
        serverAdopt: (
          await recoverServerInteractiveSession(hydrated)
        ).getSession().events,
        mpRecovery: (
          await rebuildSessionFromEvents(source.id, copy())
        ).getSession().events,
        fold: foldMatchSession(source.id, copy()).events,
        mirror: mirror.session.events,
      };
      for (const [path, events] of Object.entries(paths)) {
        expect([path, stampOf(events)]).toEqual([path, version ?? 'absent']);
        expect([path, events]).toEqual([path, retained]);
      }
      expect(JSON.stringify(retained)).toBe(bytes);
    },
  );
});
