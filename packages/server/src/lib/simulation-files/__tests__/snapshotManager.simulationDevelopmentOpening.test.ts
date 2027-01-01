/**
 * A snapshot of a simulation run gives back the recorded opening, and a tampered
 * one is refused. The runner's own cases are in the engine's
 * `simulationDevelopmentOpening.test.ts`.
 */
import * as fs from 'fs';
import { tmpdir } from 'os';
import * as path from 'path';

import { SnapshotManager } from '@/lib/simulation-files/SnapshotManager';
import {
  config,
  run,
  opening,
} from '@/simulation/__tests__/simulationDevelopmentOpening.test-helpers';
import { STANDALONE_HOUSE_RULES } from '@/types/gameplay/HouseRules';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSession';
import { deriveState } from '@/utils/gameplay/gameState';

describe('simulation snapshot recorded opening', () => {
  let dir: string;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(tmpdir(), 'mekstation-sim-dev-opening-'));
  });
  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('restores the exact recorded opening, flags, seed and state from a producer-3 snapshot', () => {
    const { result, endState } = run(8);
    const manager = new SnapshotManager(dir);
    const file = manager.saveFailedScenario(result, config(8));
    const loaded = manager.loadSnapshot(file);
    const gameId = result.events[0].gameId;
    expect(loaded.id).toBe(gameId);
    expect(loaded.config).toEqual(opening(result.events).config);
    expect(loaded.currentState).toEqual(deriveState(gameId, result.events));
    expect(loaded.currentState.rangedRules).toEqual(endState?.rangedRules);
    expect(JSON.stringify(loaded.events)).toBe(JSON.stringify(result.events));
    expect(loaded).toEqual(
      hydrateGameSessionFromEvents(
        gameId,
        JSON.parse(JSON.stringify(result.events)),
      ),
    );
  });

  type Payload = Record<string, unknown> & {
    config: Record<string, unknown>;
  };
  it.each([
    ['the recorded seed', (payload: Payload) => delete payload.config.seed],
    ['the rules block', (payload: Payload) => delete payload.config.houseRules],
    [
      'a flag change to a battle choice',
      (payload: Payload) => {
        payload.config.optionalRules = ['hull_down_cover=stack'];
      },
    ],
    // The legacy reader would show this as an empty review snapshot.
    [
      'the rules block and the roster',
      (payload: Payload) => {
        delete payload.config.houseRules;
        delete payload.units;
      },
    ],
  ])(
    'refuses a producer-3 snapshot missing or changing %s',
    (_label, tamper) => {
      const { result } = run(8);
      const manager = new SnapshotManager(dir);
      const file = manager.saveFailedScenario(result, config(8));
      const saved = JSON.parse(fs.readFileSync(file, 'utf-8'));
      tamper(saved.events[0].payload);
      fs.writeFileSync(file, JSON.stringify(saved));
      expect(() => manager.loadSnapshot(file)).toThrow();
    },
  );

  it('refuses a producer-2 snapshot that claims recorded rules', () => {
    const { result } = run(8);
    const manager = new SnapshotManager(dir);
    const file = manager.saveFailedScenario(result, config(8));
    const saved = JSON.parse(fs.readFileSync(file, 'utf-8'));
    saved.events[0].payload.replayFidelityVersion = 2;
    saved.events[0].payload.config.houseRules = STANDALONE_HOUSE_RULES;
    // Without a roster the legacy reader would return an empty review.
    delete saved.events[0].payload.units;
    fs.writeFileSync(file, JSON.stringify(saved));
    expect(() => manager.loadSnapshot(file)).toThrow(
      'houseRules, mapHalfWidth, campaignCondition, crewFatigue, arrivesOnTurn, playedBy, startHex, aboard, tunnels and turnSequence require a recorded battle opening',
    );
  });
});
