/**
 * One rule for who gets a kill, and damage counted once, whichever screen
 * asks. The summary reads `combatStatistics`; the saved report is derived from
 * the same projections.
 */
import {
  GameEventType,
  GamePhase,
  GameSide,
  type IGameEvent,
  type IGameSession,
} from '@/types/gameplay';
import {
  projectDamageCredits,
  projectKillCredits,
  projectUnitPerformance,
} from '@/utils/gameplay/combatStatistics';
import { createGameSession } from '@/utils/gameplay/gameSession';
import { appendEvent } from '@/utils/gameplay/gameSessionCore';
import {
  derivePostBattleReport,
  reportUsesCurrentCounting,
} from '@/utils/gameplay/postBattleReport';

const unit = (id: string, side: GameSide) => ({
  ...{ id, name: id, side, unitRef: id, pilotRef: id },
  ...{ gunnery: 4, piloting: 5 },
});

type Step = readonly [
  type: GameEventType,
  payload: Record<string, unknown>,
  at?: { readonly turn?: number; readonly phase?: GamePhase },
];

/** `a` and `b` shoot for Player at `t`. */
function battle(...steps: readonly Step[]): IGameSession {
  const opening = createGameSession(
    {
      mapRadius: 8,
      turnLimit: 10,
      optionalRules: [],
      victoryConditions: ['destruction'],
    },
    [
      unit('a', GameSide.Player),
      unit('b', GameSide.Player),
      unit('t', GameSide.Opponent),
    ],
  );
  return steps.reduce(
    (session, [type, payload, at]) =>
      appendEvent(session, {
        id: `e-${session.events.length}`,
        gameId: session.id,
        sequence: session.events.length,
        timestamp: '2026-12-23T00:00:00.000Z',
        type,
        turn: at?.turn ?? 2,
        phase: at?.phase ?? GamePhase.WeaponAttack,
        payload,
      } as IGameEvent),
    opening,
  );
}

const shot = (attackerId: string, hit = true): Step => [
  GameEventType.AttackResolved,
  { attackerId, targetId: 't', weaponId: 'ppc', hit },
];
const kick = (attackerId: string, hit = true): Step => [
  GameEventType.PhysicalAttackResolved,
  { attackerId, targetId: 't', attackType: 'kick', roll: 9, hit },
  { phase: GamePhase.PhysicalAttack },
];
const damage = (
  amount: number,
  location = 'center_torso',
  extra: Record<string, unknown> = {},
): Step => [
  GameEventType.DamageApplied,
  {
    unitId: 't',
    location,
    damage: amount,
    armorRemaining: 0,
    structureRemaining: 3,
    locationDestroyed: false,
    ...extra,
  },
];
const on = (type: GameEventType, extra: Record<string, unknown> = {}): Step => [
  type,
  { unitId: 't', location: 'left_torso', ...extra },
];
const destroyed = (
  cause = 'damage',
  at?: Step[2],
  extra: Record<string, unknown> = {},
): Step => [GameEventType.UnitDestroyed, { unitId: 't', cause, ...extra }, at];

/** The killer of `t` in the summary and in the report; they must agree. */
function killer(session: IGameSession): string | null {
  const [credit] = projectKillCredits(session.events);
  const summary = ['a', 'b', 't'].filter(
    (id) => projectUnitPerformance(session.events, id).kills > 0,
  );
  const report = derivePostBattleReport(session)
    .units.filter((row) => row.kills > 0)
    .map((row) => row.unitId);
  expect(report).toEqual(summary);
  expect(summary).toEqual(credit.killerId ? [credit.killerId] : []);
  return credit.killerId ?? null;
}

describe('who gets the kill', () => {
  it('the unit named by the event, whoever hit last', () => {
    expect(
      killer(
        battle(
          shot('b'),
          damage(9),
          destroyed('damage', undefined, { killerUnitId: 'a' }),
        ),
      ),
    ).toBe('a');
  });

  it('the shooter whose hit destroyed the unit when no killer was named', () => {
    expect(killer(battle(shot('a'), damage(9), destroyed()))).toBe('a');
  });

  it('the shooter whose critical hit set off the ammunition', () => {
    expect(
      killer(
        battle(
          shot('a'),
          damage(9),
          on(GameEventType.CriticalHitResolved, { destroyed: false }),
          on(GameEventType.AmmoExplosion),
          on(GameEventType.AmmoConsumed),
          damage(40),
          on(GameEventType.PilotHit, { totalWounds: 2 }),
          destroyed('ammo_explosion'),
        ),
      ),
    ).toBe('a');
  });

  it('the same shooter when the pilot ejects as the ammunition goes up', () => {
    expect(
      killer(
        battle(
          shot('a'),
          damage(9),
          on(GameEventType.CriticalHitResolved, { destroyed: true }),
          on(GameEventType.AmmoExplosion),
          on(GameEventType.PilotHit, { source: 'ammo_explosion' }),
          on(GameEventType.UnitEjected, { reason: 'automatic' }),
          on(GameEventType.PilotHit, { source: 'ejection' }),
          damage(40),
          destroyed('ammo_explosion'),
        ),
      ),
    ).toBe('a');
  });

  it('the kicker, not whoever shot earlier', () => {
    expect(
      killer(
        battle(
          shot('b'),
          damage(9),
          kick('a'),
          damage(8),
          destroyed('damage', { phase: GamePhase.PhysicalAttack }),
        ),
      ),
    ).toBe('a');
  });

  it.each(['crash', 'sinking'])(
    'the shooter whose hit brought a VTOL down (%s)',
    (cause) => {
      expect(
        killer(
          battle(
            shot('a'),
            damage(4, 'rotor'),
            on(GameEventType.VTOLCrashCheck, { altitude: 3, fallDamage: 12 }),
            destroyed(cause),
          ),
        ),
      ).toBe('a');
    },
  );

  it.each<[string, readonly Step[]]>([
    [
      'a crash from a failed movement roll',
      [
        shot('a'),
        damage(4, 'rotor'),
        ...(['VTOLCrashCheck', 'DamageApplied', 'UnitDestroyed'] as const).map(
          (type): Step => [
            GameEventType[type],
            { unitId: 't', location: 'front', damage: 5, cause: 'crash' },
            { turn: 3, phase: GamePhase.Movement },
          ],
        ),
      ],
    ],
    ['a shot that missed', [shot('a', false), destroyed()]],
    ['a kick that missed', [kick('a', false), destroyed()]],
    [
      'a later fall',
      [
        shot('a'),
        damage(9),
        on(GameEventType.PSRTriggered),
        on(GameEventType.PSRResolved),
        on(GameEventType.UnitFell),
        damage(9),
        destroyed('pilot_death'),
      ],
    ],
    [
      'heat in the same turn',
      [
        shot('a'),
        damage(9),
        on(GameEventType.AmmoExplosion),
        destroyed('ammo_explosion', { phase: GamePhase.Heat }),
      ],
    ],
    [
      'a hit from an earlier turn',
      [shot('a'), damage(9), destroyed('damage', { turn: 3 })],
    ],
    [
      'a hit whose shooter was hidden from this viewer',
      [
        [GameEventType.AttackResolved, { targetId: 't', hit: true }],
        damage(9),
        destroyed(),
      ],
    ],
  ])('nobody after %s', (_label, steps) => {
    expect(killer(battle(...steps))).toBeNull();
  });

  it('once, when an old log destroys the same unit twice', () => {
    const session = battle(
      shot('a'),
      damage(9),
      destroyed(),
      shot('b'),
      damage(9),
      destroyed(),
    );
    expect(projectKillCredits(session.events)).toHaveLength(1);
    expect(killer(session)).toBe('a');
  });
});

describe('a pilot who ejects', () => {
  const left = (reason: string, at?: Step[2]): Step => [
    GameEventType.UnitEjected,
    { unitId: 't', reason },
    at,
  ];

  it('leaves the kill to the hit that fired the seat, though the unit stands', () => {
    const session = battle(
      shot('a'),
      damage(9),
      on(GameEventType.AmmoExplosion),
      left('automatic'),
      damage(4),
      shot('b'),
    );
    expect(killer(session)).toBe('a');
    expect(projectKillCredits(session.events)).toMatchObject([
      { cause: 'ejection', victimId: 't' },
    ]);
    expect(projectUnitPerformance(session.events, 't').survived).toBe(false);
  });

  it('is one kill when the explosion then destroys the unit', () => {
    const session = battle(
      shot('a'),
      damage(9),
      on(GameEventType.AmmoExplosion),
      left('automatic'),
      damage(40),
      destroyed('ammo_explosion'),
    );
    expect(killer(session)).toBe('a');
    // The key moments look the killer up by the event of the destruction.
    expect(projectKillCredits(session.events)).toMatchObject([
      { cause: 'ammo_explosion', sequence: session.events.length - 1 },
    ]);
  });

  it('keeps the first killer when somebody else hits the wreck', () => {
    const session = battle(
      shot('a'),
      damage(9),
      left('automatic'),
      shot('b'),
      damage(9),
      destroyed(),
    );
    expect(killer(session)).toBe('a');
    expect(projectKillCredits(session.events)).toHaveLength(1);
  });

  it.each<[string, readonly Step[]]>([
    [
      'heat set off the ammunition',
      [
        shot('a'),
        damage(9),
        left('automatic', { phase: GamePhase.Heat }),
        destroyed('ammo_explosion', { phase: GamePhase.Heat }),
      ],
    ],
    [
      'it was an order in the next turn',
      [
        shot('a'),
        damage(9),
        left('player_declared', { turn: 3, phase: GamePhase.Movement }),
      ],
    ],
    [
      'it was an order right after a hit',
      [shot('a'), damage(9), left('player_declared')],
    ],
  ])('is a loss without a killer when %s', (_label, steps) => {
    const session = battle(...steps);
    expect(killer(session)).toBeNull();
    expect(projectKillCredits(session.events)).toHaveLength(1);
  });
});

describe('damage counted once', () => {
  it('does not count again what carried into the next location', () => {
    const session = battle(
      shot('a'),
      damage(20, 'left_torso', { locationDestroyed: true }),
      on(GameEventType.LocationDestroyed),
      on(GameEventType.TransferDamage, {
        toLocation: 'center_torso',
        damage: 12,
      }),
      damage(12),
    );
    expect(
      projectDamageCredits(session.events).map((credit) => credit.damage),
    ).toEqual([8, 12]);
    const report = derivePostBattleReport(session);
    const row = (id: string) => report.units.find((u) => u.unitId === id);
    expect(row('a')?.damageDealt).toBe(20);
    expect(row('t')?.damageReceived).toBe(20);
  });

  it('recognises a physical hit carrying over without a transfer event', () => {
    const { events } = battle(
      kick('a'),
      damage(20, 'left_leg', { locationDestroyed: true }),
      damage(12, 'left_torso'),
    );
    expect(projectUnitPerformance(events, 'a').damageDealt).toBe(20);
    expect(projectUnitPerformance(events, 't').damageReceived).toBe(20);
  });

  it('keeps two clusters that only happen to follow a lost location', () => {
    const { events } = battle(
      kick('a'),
      damage(5, 'left_leg', { locationDestroyed: true }),
      damage(5, 'left_torso'),
    );
    expect(projectUnitPerformance(events, 't').damageReceived).toBe(10);
  });
});

describe('a report saved under the earlier counting', () => {
  it('is recognised and not altered', () => {
    const session = battle(shot('a', false), destroyed('ammo_explosion'));
    const current = derivePostBattleReport(session);
    const older = {
      ...current,
      units: current.units.map((row) =>
        row.unitId === 'a' ? { ...row, kills: 1 } : row,
      ),
    };
    const before = JSON.stringify(older);
    expect(reportUsesCurrentCounting(current)).toBe(true);
    expect(reportUsesCurrentCounting(older)).toBe(false);
    expect(JSON.stringify(older)).toBe(before);
  });
});
