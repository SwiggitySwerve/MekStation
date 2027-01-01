import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

import type { IGameEvent } from '@/types/gameplay';

import {
  BATTLEFIELD_RELEASE,
  LIVE_TURN_RELEASE,
  RECORDED_BATTLE_RELEASE,
  REPLAY_FIDELITY_RULES,
  REPLAY_FIDELITY_RELEASES,
  readReplayFidelityVersion,
  assertReplayFidelityRuleRelease,
  isReplayFidelityRuleEnabled,
} from '@/types/gameplay/ReplayFidelityVersion';
import { createGameCreatedEvent } from '@/utils/gameplay/gameEvents/lifecycle';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSessionCore';

import {
  R11A_RELEASE,
  C1C_2B_WITNESS,
} from './replayFidelityVersion.rules.fixture';

describe('producer-rules version contract', () => {
  it('stamps both factory overloads with the shared writer 3', () => {
    const config = {
      mapRadius: 3,
      turnLimit: 1,
      victoryConditions: [],
      optionalRules: [],
    };
    expect(RECORDED_BATTLE_RELEASE.writer).toBe(3);
    for (const event of [
      createGameCreatedEvent({ gameId: 'stamp-test', config, units: [] }),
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
    expect(REPLAY_FIDELITY_RULES).toBe(BATTLEFIELD_RELEASE.rules);
    expect(REPLAY_FIDELITY_RELEASES).toEqual([
      { writer: 1, rules: {} },
      R11A_RELEASE,
      RECORDED_BATTLE_RELEASE,
      LIVE_TURN_RELEASE,
      BATTLEFIELD_RELEASE,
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
