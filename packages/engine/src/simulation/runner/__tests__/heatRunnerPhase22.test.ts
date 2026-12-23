/**
 * Phase 2.2 — the simulation runner shares the session's heat owners.
 *
 * `runHeatPhase` must apply the same pinned rules as `resolveHeatPhase`
 * (see packages/engine/src/utils/gameplay/__tests__/Phase2HeatPhase.test.ts). Rolls are
 * scripted d6 values; each case sits on its boundary and has a control.
 *
 * Rules cite pinned MegaMek 48fcb2f64 (goalPins.megamek in
 * config/reference-policy/derivation.json).
 */

import {
  GameEventType,
  type IAmmoSlotState,
  type IGameEvent,
  type IHeatPayload,
  type IShutdownCheckPayload,
  type IUnitGameState,
  GameSide,
} from '@/types/gameplay';
import { createHex } from '@/utils/gameplay/hexGrid';

import type { SeededRandom } from '../../core/SeededRandom';

import { runHeatPhase } from '../phases/postCombat';
import { DEFAULT_COMPONENT_DAMAGE } from '../SimulationRunnerConstants';
import { createUnit, makeMinimalState } from './heatEvents.test-helpers';

const UNIT_ID = 'runner-heat-unit';

/** Scripted d6 stream that records how many d6 values were drawn. */
function scriptedD6(rolls: readonly number[]): {
  readonly random: SeededRandom;
  readonly drawn: () => number;
} {
  const values = [...rolls];
  let drawn = 0;
  const random = {
    next: () => {
      drawn += 1;
      const roll = values.shift() ?? 1;
      return (roll - 1) / 6 + 0.001;
    },
    nextInt: () => 2,
  } as unknown as SeededRandom;
  return { random, drawn: () => drawn };
}

function runOne(
  overrides: Partial<IUnitGameState>,
  rolls: readonly number[],
  maxTechHeatScale = false,
) {
  const events: IGameEvent[] = [];
  const { random, drawn } = scriptedD6(rolls);
  const state = runHeatPhase({
    state: makeMinimalState({
      [UNIT_ID]: createUnit(
        UNIT_ID,
        GameSide.Player,
        { q: 0, r: 0 },
        {
          heatSinks: 0,
          ...overrides,
        },
      ),
    }),
    events,
    gameId: 'runner-heat-game',
    random,
    maxTechHeatScale,
  });
  const ofType = <T>(type: GameEventType) =>
    events
      .filter((event) => event.type === type)
      .map((event) => event.payload as T);
  return { state, events, drawn, ofType };
}

it('uses the runner’s live leg slots for shallow cooling (Mek.java:2431-2447)', () => {
  const position = { q: 0, r: 0 };
  const unit = createUnit(UNIT_ID, GameSide.Player, position, {
    heat: 22,
    heatSinks: 10,
    heatSinkType: 'single',
  });
  const sink = {
    componentType: 'heat_sink',
    componentName: 'Heat Sink',
    slotIndex: 4,
    destroyed: false,
  } as const;
  const state = runHeatPhase({
    state: makeMinimalState({ [UNIT_ID]: unit }),
    events: [],
    gameId: 'shallow',
    random: scriptedD6([]).random,
    grid: {
      config: { radius: 1 },
      hexes: new Map([['0,0', { ...createHex(position), terrain: 'water:1' }]]),
    },
    manifestsByUnit: new Map([
      [
        UNIT_ID,
        { left_leg: [sink], right_leg: [{ ...sink, destroyed: true }] },
      ],
    ]),
  });
  expect(state.units[UNIT_ID].heat).toBe(11);
});

describe('Phase 2.2 runner heat: engine-critical heat', () => {
  const oneEngineHit = {
    ...DEFAULT_COMPONENT_DAMAGE,
    engineHits: 1,
  };

  // Mek.java:2247 — engine-critical heat only while !isShutDown().
  it('a shut-down unit with one engine hit generates no heat', () => {
    const { ofType } = runOne(
      { heat: 20, shutdown: true, componentDamage: oneEngineHit },
      [1, 1],
    );
    expect(ofType<IHeatPayload>(GameEventType.HeatGenerated)).toEqual([
      expect.objectContaining({ amount: 0, newTotal: 20 }),
    ]);
  });

  // Mek.java:2242-2254 — +5 per engine critical while running (control).
  it('a running unit with one engine hit generates 5 heat', () => {
    const { ofType } = runOne(
      { heat: 0, componentDamage: oneEngineHit },
      [6, 6],
    );
    expect(ofType<IHeatPayload>(GameEventType.HeatGenerated)).toEqual([
      expect.objectContaining({ amount: 5, source: 'engine_hit', newTotal: 5 }),
    ]);
  });
});

describe('Phase 2.2 runner heat: inactive crew shutdown', () => {
  // HeatResolver.java:706-712 — an inactive crew at 14-29 shuts down
  // without a roll and without a reactor-shutdown PSR. Pilot wounds 1 makes
  // the wake-up target 3, so the scripted 1 + 1 keeps the pilot down.
  it('an unconscious pilot at heat 18 shuts down with no roll and no PSR', () => {
    const { state, drawn, ofType } = runOne(
      { heat: 18, pilotConscious: false, pilotWounds: 1 },
      [1, 1, 6, 6],
    );
    expect(ofType<IShutdownCheckPayload>(GameEventType.ShutdownCheck)).toEqual([
      expect.objectContaining({
        targetNumber: Infinity,
        roll: 0,
        shutdownOccurred: true,
      }),
    ]);
    expect(ofType(GameEventType.PSRTriggered)).toHaveLength(0);
    expect(state.units[UNIT_ID].shutdown).toBe(true);
    expect(drawn()).toBe(2); // wake-up roll only
  });

  // HeatResolver.java:717-751 — a conscious pilot rolls; 6 avoids at heat 18.
  it('a conscious pilot at heat 18 rolls and avoids on 6 (control)', () => {
    const { state, ofType } = runOne({ heat: 18 }, [3, 3]);
    expect(ofType<IShutdownCheckPayload>(GameEventType.ShutdownCheck)).toEqual([
      expect.objectContaining({
        targetNumber: 6,
        roll: 6,
        shutdownOccurred: false,
      }),
    ]);
    expect(state.units[UNIT_ID].shutdown).toBe(false);
  });

  // HeatResolver.java:693-704 — heat 30 still queues the PSR (control).
  it('heat 30 shuts down automatically and still queues the PSR', () => {
    const { ofType } = runOne({ heat: 30 }, [6, 6]);
    expect(ofType(GameEventType.PSRTriggered)).toHaveLength(1);
  });
});

describe('Phase 2.2 runner heat: ammunition check scale', () => {
  const ammoState: Record<string, IAmmoSlotState> = {
    'srm-bin': {
      binId: 'srm-bin',
      weaponType: 'srm-6',
      location: 'left_torso',
      remainingRounds: 15,
      maxRounds: 15,
      damagePerRound: 2,
      isExplosive: true,
    },
  };

  // HeatResolver.java:805-806 — standard scale at 35 rolls against 8: 9 holds.
  it('standard scale at heat 35: a roll of 9 avoids the explosion', () => {
    const { ofType } = runOne({ heat: 35, ammoState }, [4, 5]);
    expect(ofType(GameEventType.AmmoExplosion)).toHaveLength(0);
  });

  // HeatResolver.java:807-811 — MaxTech adds +2 at 35, so 9 now explodes.
  it('MaxTech scale at heat 35: a roll of 9 explodes against 10', () => {
    const { ofType } = runOne({ heat: 35, ammoState }, [4, 5], true);
    expect(ofType(GameEventType.AmmoExplosion)).toHaveLength(1);
  });

  it('MaxTech scale at heat 35: a roll of 10 avoids (control)', () => {
    const { ofType } = runOne({ heat: 35, ammoState }, [5, 5], true);
    expect(ofType(GameEventType.AmmoExplosion)).toHaveLength(0);
  });
});

describe('a knocked-out pilot (TWGameManager.java:19171-19222)', () => {
  const out = { pilotWounds: 2, pilotConscious: false };
  const rolled = (run: ReturnType<typeof runOne>) =>
    run.ofType(GameEventType.PilotWakeUpRolled);

  it('comes to on the number for the wounds, after the heat', () => {
    const run = runOne(out, [2, 3]);
    expect(rolled(run)).toEqual([
      { unitId: UNIT_ID, targetNumber: 5, roll: 5, awake: true },
    ]);
    expect(run.state.units[UNIT_ID].pilotConscious).toBe(true);
  });

  it('stays out below it', () => {
    const run = runOne(out, [2, 2]);
    expect(rolled(run)).toEqual([
      { unitId: UNIT_ID, targetNumber: 5, roll: 4, awake: false },
    ]);
    expect(run.state.units[UNIT_ID].pilotConscious).toBe(false);
  });
});
