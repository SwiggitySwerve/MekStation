import { render } from '@testing-library/react';

import {
  GameEventType,
  GamePhase,
  GameSide,
  type IGameEvent,
  PSRTrigger,
} from '@/types/gameplay';
import { SHAKE_OFF_SWARM_REASON } from '@/utils/gameplay/battlearmor/swarmShakeOff';

import { BattleLogRow } from '../BattleLogRow';
import { replayLog } from '../replayLogRows';

const T = GameEventType;
const event = (
  id: number,
  type: GameEventType,
  payload: unknown,
  phase = GamePhase.Movement,
) =>
  ({
    id: `e${id}`,
    gameId: 'g',
    sequence: id,
    timestamp: '',
    turn: 1,
    phase,
    type,
    payload,
  }) as IGameEvent;
const opening = event(0, T.GameCreated, {
  units: [{ id: 'p1', name: 'Atlas AS7-D', side: GameSide.Player }],
});
const walk = event(1, T.MovementDeclared, {
  unitId: 'p1',
  movementType: 'walk',
  mpUsed: 4,
});
const check = (id: number, fields: object) =>
  event(id, T.PSRResolved, {
    unitId: 'p1',
    reason: 'Entering water',
    reasonCode: PSRTrigger.EnteringWater,
    roll: 4,
    targetNumber: 6,
    passed: false,
    ...fields,
  });
const stopped = (id: number, fields: object = {}) =>
  event(id, T.MovementInterrupted, {
    unitId: 'p1',
    cause: 'fall',
    hexesMoved: 2,
    ...fields,
  });
const fell = (id: number) =>
  event(id, T.UnitFell, {
    unitId: 'p1',
    fallDamage: 8,
    newFacing: 2,
    pilotDamage: 1,
  });
const damage = (id: number, location: string, amount: number, extra = {}) =>
  event(id, T.DamageApplied, {
    unitId: 'p1',
    location,
    damage: amount,
    armorRemaining: 4,
    structureRemaining: 5,
    locationDestroyed: false,
    ...extra,
  });
const turned = (id: number) =>
  event(id, T.FacingChanged, { unitId: 'p1', secondaryFacing: 2 });
const wound = (id: number, extra = {}) =>
  event(id, T.PilotHit, {
    unitId: 'p1',
    wounds: 1,
    totalWounds: 1,
    source: 'fall',
    ...extra,
  });

const rows = (events: readonly IGameEvent[]) =>
  replayLog(events)
    .flatMap((turn) => turn.rows)
    .slice(1);

/** What a reader sees: icons by name, and the words no icon replaced. */
function seen(container: HTMLElement): string {
  const copy = container.cloneNode(true) as HTMLElement;
  copy.querySelectorAll('.sr-only').forEach((node) => node.remove());
  copy
    .querySelectorAll('[data-icon-name]')
    .forEach((node) =>
      node.replaceWith(`<${node.getAttribute('data-icon-name')}>`),
    );
  return copy.textContent!.replace(/\s+/g, ' ').trim();
}
const drawn = (events: readonly IGameEvent[]) =>
  rows(events).map((row) => seen(render(<BattleLogRow row={row} />).container));

/** Every event belongs to exactly one row. */
function expectCovered(events: readonly IGameEvent[]): void {
  const all = replayLog(events).flatMap((turn) => turn.rows);
  events.forEach((_, index) =>
    expect(
      all.filter((row) => row.first <= index && index <= row.last),
    ).toHaveLength(1),
  );
}

const plainFall = [
  opening,
  walk,
  event(2, T.PSRTriggered, { unitId: 'p1' }),
  check(3, {}),
  check(4, { roll: 0, targetNumber: 0 }),
  stopped(5, { mpSpent: 2 }),
  fell(6),
  turned(7),
  damage(8, 'left_torso', 5),
  damage(9, 'left_torso', 3),
  wound(10, { consciousnessCheckPassed: false }),
];

it('tells a fall in two rows after the walk, with the MP really spent', () => {
  expect(drawn(plainFall)).toEqual([
    '<chevron-right> Atlas 2 MP',
    '<pilot> Atlas <roll>4<to-hit>6+ <close>',
    '<fall> Atlas 2 hexes 8 LT · <wound> 1/6 <unconscious>',
  ]);
  expectCovered(plainFall);
  expect(rows(plainFall)[0].sentence).toMatch(/\b2 MP\b/);
  const fall = rows(plainFall)[2];
  // A press shows the battle after the whole fall.
  expect(fall.index).toBe(10);
  expect(fall.sentence).toContain('Fell while moving');
  expect(fall.sentence).toContain('Left Torso');
});

it('says that a unit fell because it lost a leg', () => {
  const lost = [
    opening,
    event(1, T.PSRTriggered, { unitId: 'p1' }),
    check(2, {
      reason: 'Leg destroyed',
      reasonCode: PSRTrigger.LegDestroyed,
      automaticFailure: true,
      targetNumber: undefined,
      roll: 0,
    }),
    // The roll for 20 damage goes with the fall.
    check(3, { roll: 0, targetNumber: 0 }),
    fell(4),
  ];
  expect(drawn(lost)).toEqual([
    '<pilot> Atlas leg <destroyed> <close>',
    '<fall> Atlas 8 <impact> · <wound> +1',
  ]);
  expectCovered(lost);
});

it('tells a run that fell within the walk MP as the walk it was', () => {
  const run = event(1, T.MovementDeclared, {
    unitId: 'p1',
    movementType: 'run',
    mpUsed: 6,
  });
  const told = (kind: object) =>
    rows([opening, run, stopped(2, { mpSpent: 2, ...kind })])[0].sentence;
  expect(told({ movementType: 'walk' })).toContain('Walked');
  expect(told({})).toContain('Ran');
});

it('gives an order after a fall only its own MP', () => {
  const again = (id: number, mpUsed: number) =>
    event(id, T.MovementDeclared, {
      unitId: 'p1',
      movementType: 'walk',
      mpUsed,
      afterFall: true,
    });
  const events = [
    opening,
    walk,
    stopped(2, { mpSpent: 2 }),
    // The record counts the whole turn: 2 before the fall, 3 after it.
    again(3, 5),
    stopped(4, { mpSpent: 4 }),
    again(5, 6),
  ];
  expect(
    rows(events)
      .map(({ result }) => result)
      .filter((result) => result?.endsWith('MP')),
  ).toEqual(['2 MP', '2 MP', '2 MP']);
});

it('keeps the declared MP when the stopped move records none', () => {
  expect(rows([opening, walk, stopped(2)])[0].result).toBe('4 MP');
});

it('keeps a lost location, a breach and a critical hit in the fall row', () => {
  const events = [
    opening,
    fell(1),
    damage(2, 'left_arm', 5, {
      armorRemaining: 0,
      structureRemaining: 0,
      locationDestroyed: true,
    }),
    event(3, T.LocationDestroyed, { unitId: 'p1', location: 'left_arm' }),
    damage(4, 'right_torso', 3, { armorRemaining: 0 }),
    event(5, T.CriticalHit, { unitId: 'p1' }),
    event(6, T.CriticalHitResolved, {
      unitId: 'p1',
      componentName: 'Gyro',
      location: 'right_torso',
      destroyed: true,
    }),
    wound(7),
    event(8, T.AmmoExplosion, {
      unitId: 'p1',
      location: 'left_torso',
      damage: 40,
    }),
  ];
  expect(drawn(events)).toEqual([
    expect.stringMatching(
      /^<fall> Atlas Gyro .+ 5 LA <destroyed>, 3 RT <breach> · <wound> 1\/6$/,
    ),
    '<ammo-explosion> Atlas 40 LT',
  ]);
  expectCovered(events);
});

it('keeps the wound a later row will not tell', () => {
  // An old recording: the fall alone carries its damage and wound.
  expect(drawn([opening, fell(1)])).toEqual([
    '<fall> Atlas 8 <impact> · <wound> +1',
  ]);
});

it('tells a slide in one row with what it did to the slider', () => {
  const events = [
    opening,
    stopped(1, { cause: 'skid', hexesMoved: 5 }),
    damage(2, 'center_torso', 5),
    damage(3, 'center_torso', 5),
  ];
  expect(drawn(events)).toEqual(['<skid> Atlas 5 hexes 10 CT']);
  expectCovered(events);
});

it.each<[GameEventType, object, string]>([
  [T.MovementInterrupted, { cause: 'skid', hexesMoved: 5 }, '<skid> 5 hexes'],
  [
    T.MovementInterrupted,
    { cause: 'sideslip', hexesMoved: 1 },
    '<sideslip> 1 hex',
  ],
  [
    T.MovementInterrupted,
    { cause: 'bog-down', hexesMoved: 2 },
    '<bogged> 2 hexes',
  ],
  [
    T.MovementInterrupted,
    { cause: 'destroyed', hexesMoved: 1 },
    '<destroyed> 1 hex',
  ],
  [T.UnitStuck, {}, '<bogged>'],
  [
    T.TerrainChanged,
    { reason: 'weapons_fire', hex: { q: -3, r: 5 } },
    '<terrain> -3,5',
  ],
  [
    T.MovementDeclared,
    {
      movementType: 'walk',
      mpUsed: 3,
      flight: { velocity: 2, altitude: 5 },
    },
    '<aircraft> <speed> 2 <elevation> 5',
  ],
  [
    T.PSRResolved,
    {
      reasonCode: PSRTrigger.OutOfControl,
      reason: 'stall',
      roll: 4,
      targetNumber: 6,
      passed: false,
      altitudeLost: 3,
    },
    '<pilot> <roll>4<to-hit>6+ <close> <elevation> -3',
  ],
  [T.AircraftCrashed, { damage: 120 }, '<crash> <impact> 120'],
  [
    T.AircraftCrashed,
    { damage: 0, landing: { targetNumber: 6, roll: 8, passed: true } },
    '<landed> <roll>8<to-hit>6+',
  ],
  [T.AircraftCrashed, { damage: 0, lost: 'water' }, '<crash> <destroyed>'],
  [T.FacingChanged, { facing: 2 }, '<turn>'],
  [T.FacingChanged, { twist: 'left' }, '<rotate-left>'],
  [
    T.MovementDeclared,
    { movementType: 'walk', mpUsed: 3, backward: true },
    '<chevron-right> <backwards> 3 MP',
  ],
  [
    T.MovementDeclared,
    { movementType: 'run', mpUsed: 3, backwardHexes: [1] },
    '<chevrons-right> <partly-backwards> 3 MP',
  ],
  [T.MovementDeclared, { movementType: 'sprint', mpUsed: 8 }, '<sprint> 8 MP'],
  [T.MovementDeclared, { movementType: 'evade', mpUsed: 8 }, '<evade> 8 MP'],
  [T.UnitStood, { roll: 8, targetNumber: 6 }, '<stand-up> <roll>8<to-hit>6+'],
  [
    T.PSRResolved,
    {
      reason: SHAKE_OFF_SWARM_REASON,
      roll: 8,
      targetNumber: 6,
      passed: true,
    },
    '<shake-off> <roll>8<to-hit>6+ <check>',
  ],
  [T.MovementInterrupted, { cause: 'mine', hexesMoved: 4 }, '<mine> 4 hexes'],
  [T.MotiveDamaged, { severity: 'minor', mpPenalty: 0 }, '<motive>'],
  [T.MotiveDamaged, { severity: 'moderate', mpPenalty: 1 }, '<motive> -1 MP'],
  [T.MotiveDamaged, { severity: 'heavy', mpPenalty: 2 }, '<motive> -2 MP'],
  [T.MotiveDamaged, { severity: 'immobilized', mpPenalty: 0 }, '<immobilized>'],
  [
    T.SwarmAttached,
    { rollTotal: 8, targetNumber: 6 },
    '<swarm> <roll>8<to-hit>6+',
  ],
])('draws an icon for %s %j', (type, payload, expected) => {
  const [line] = drawn([opening, event(1, type, { unitId: 'p1', ...payload })]);
  expect(line.replace(' Atlas', '')).toBe(expected);
});

it('tells a swarm and its end in one row each', () => {
  const melee = (id: number, attackType: string) =>
    event(id, T.PhysicalAttackResolved, {
      attackerId: 'p1',
      targetId: 'e1',
      attackType,
      roll: 8,
      toHitNumber: 6,
      hit: true,
      damage: 0,
    });
  const swarm = { unitId: 'p1', targetUnitId: 'e1' };
  const events = [
    opening,
    melee(1, 'swarm'),
    event(2, T.SwarmAttached, { ...swarm, rollTotal: 8, targetNumber: 6 }),
    melee(3, 'stop-swarm'),
    event(4, T.SwarmDismounted, {
      ...swarm,
      cause: 'let_go',
      dismountDamage: 0,
    }),
  ];
  const lines = drawn(events);
  expect(lines).toHaveLength(2);
  expect(lines[0]).toBe('<swarm> Atlas → Unidentified unit');
  expect(rows(events)[0].roll).toBe('(rolled 8, needed 6+)');
  expect(lines[1]).toMatch(/^<swarm> Atlas → .+let go$/);
  expectCovered(events);
});

it('names the icon on hover and for a screen reader', () => {
  const [row] = rows([
    opening,
    stopped(1, { cause: 'sideslip', hexesMoved: 1 }),
  ]);
  const { container } = render(<BattleLogRow row={row} />);
  expect(container.querySelector('[title="Sideslipped"] svg')).not.toBeNull();
  expect(container.querySelector('.sr-only')).toHaveTextContent('Sideslipped');
});
