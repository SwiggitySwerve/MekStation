/**
 * Phase 2.2 — session heat-phase cases not covered by Phase2HeatPhase.test.ts:
 * the inactive-crew shutdown queues no PSR, and the MaxTech heat scale
 * reaches the ammunition check.
 *
 * Rules cite pinned MegaMek 48fcb2f64 (goalPins.megamek in
 * config/reference-policy/derivation.json).
 */

import {
  GameEventType,
  GamePhase,
  GameSide,
  type IGameSession,
  type IGameUnit,
} from '@/types/gameplay';

import { buildDefaultCriticalSlotManifest } from '../criticalHitResolution';
import { type DiceRoller } from '../diceTypes';
import { createPilotHitEvent } from '../gameEvents';
import {
  advancePhase,
  createGameSession,
  resolveHeatPhase,
  startGame,
} from '../gameSession';
import { appendEvent } from '../gameSessionCore';

const UNIT_ID = 'p22-heat-unit';

function subject(overrides: Partial<IGameUnit> = {}): IGameUnit {
  return {
    id: UNIT_ID,
    name: 'Phase 2.2 Heat Mek',
    side: GameSide.Player,
    unitRef: 'p22-heat-mek',
    pilotRef: 'p22-heat-pilot',
    gunnery: 4,
    piloting: 5,
    heatSinks: 0,
    ...overrides,
  };
}

function heatPhaseSession(unit: IGameUnit): IGameSession {
  let session = createGameSession(
    {
      mapRadius: 10,
      turnLimit: 10,
      victoryConditions: ['destruction'],
      optionalRules: [],
    },
    [
      unit,
      {
        id: 'p22-heat-opponent',
        name: 'Opponent',
        side: GameSide.Opponent,
        unitRef: 'p22-heat-opponent',
        pilotRef: 'p22-heat-opponent-pilot',
        gunnery: 4,
        piloting: 5,
        heatSinks: 50,
      },
    ],
  );
  session = startGame(session, GameSide.Player);
  for (let step = 0; step < 4; step += 1) {
    session = advancePhase(session);
  }
  expect(session.currentState.phase).toBe(GamePhase.Heat);
  return session;
}

function withHeat(session: IGameSession, heat: number): IGameSession {
  return appendEvent(session, {
    id: `p22-heat-set-${session.events.length}`,
    gameId: session.id,
    sequence: session.events.length,
    timestamp: '2026-12-12T00:00:00.000Z',
    type: GameEventType.HeatGenerated,
    turn: session.currentState.turn,
    phase: GamePhase.Heat,
    actorId: UNIT_ID,
    payload: {
      unitId: UNIT_ID,
      amount: heat,
      source: 'external',
      newTotal: heat,
    },
  });
}

function rolls(totals: readonly number[]): DiceRoller {
  let index = 0;
  return () => {
    const total = totals[Math.min(index, totals.length - 1)];
    index += 1;
    const first = Math.min(6, Math.max(1, total - 1));
    return {
      dice: [first, total - first],
      total,
      isSnakeEyes: total === 2,
      isBoxcars: total === 12,
    };
  };
}

function unitEvents(
  before: IGameSession,
  after: IGameSession,
  type: GameEventType,
) {
  return after.events
    .slice(before.events.length)
    .filter((event) => event.actorId === UNIT_ID && event.type === type);
}

describe('Phase 2.2 session heat: inactive crew', () => {
  // HeatResolver.java:706-712 — the inactive-crew shutdown queues no PSR,
  // unlike the failed roll at :746 and the heat-30 shutdown at :700.
  it('an unconscious pilot at heat 18 shuts down without queueing a PSR', () => {
    let before = withHeat(heatPhaseSession(subject()), 18);
    before = appendEvent(
      before,
      createPilotHitEvent(
        before.id,
        before.events.length,
        before.currentState.turn,
        GamePhase.Heat,
        UNIT_ID,
        1,
        1,
        'head_hit',
        true,
        false,
      ),
    );
    const after = resolveHeatPhase(before, rolls([12]));
    expect(after.currentState.units[UNIT_ID].shutdown).toBe(true);
    expect(unitEvents(before, after, GameEventType.PSRTriggered)).toHaveLength(
      0,
    );
  });

  it('a conscious pilot failing at heat 18 still queues the PSR (control)', () => {
    const before = withHeat(heatPhaseSession(subject()), 18);
    const after = resolveHeatPhase(before, rolls([5]));
    expect(unitEvents(before, after, GameEventType.PSRTriggered)).toHaveLength(
      1,
    );
  });
});

describe('Phase 2.2 session heat: MaxTech critical damage', () => {
  // HeatResolver.java:937-960: the hit goes to the unit's own equipment.
  it('can hit the weapon the unit carries, and nothing already destroyed', () => {
    const slot = (slotIndex: number, name: string, destroyed: boolean) => ({
      slotIndex,
      componentType: 'weapon' as const,
      componentName: name,
      weaponId: name,
      destroyed,
    });
    const unit = subject({
      criticalSlotManifest: {
        ...buildDefaultCriticalSlotManifest(),
        left_torso: [slot(0, 'Lost Laser', true), slot(1, 'PPC', false)],
      },
    });
    const before = withHeat(heatPhaseSession(unit), 40);
    const after = resolveHeatPhase(before, rolls([2]), {
      maxTechHeatScale: true,
      maxTechCriticalLocationRoller: () => 3,
    });
    expect(
      unitEvents(before, after, GameEventType.CriticalHitResolved).map(
        ({ payload }) => payload,
      ),
    ).toEqual([expect.objectContaining({ componentName: 'PPC' })]);
  });
});

describe('Phase 2.2 session heat: MaxTech ammunition scale', () => {
  const withAmmo = subject({
    ammoConstruction: [
      {
        binId: 'p22-srm-bin',
        weaponType: 'SRM 6',
        location: 'left_torso',
        maxRounds: 15,
        damagePerRound: 2,
        isExplosive: true,
      },
    ],
  });

  // Heat 35: shutdown is automatic (no roll), so the first roll is the ammo
  // check. HeatResolver.java:805-806 — standard avoid 8, so 9 holds;
  // :807-811 — MaxTech adds +2 at 35, so 9 explodes and 10 holds.
  it.each([
    [false, 9, 0],
    [true, 9, 1],
    [true, 10, 0],
  ])(
    'maxTechHeatScale %s, ammo roll %i -> %i explosions',
    (maxTech, roll, count) => {
      const before = withHeat(heatPhaseSession(withAmmo), 35);
      const after = resolveHeatPhase(before, rolls([roll, 12]), {
        maxTechHeatScale: maxTech,
      });
      expect(
        unitEvents(before, after, GameEventType.AmmoExplosion),
      ).toHaveLength(count);
    },
  );
});
