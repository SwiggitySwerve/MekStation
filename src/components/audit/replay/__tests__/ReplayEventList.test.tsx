import { fireEvent, render, screen, within } from '@testing-library/react';

import { replayEventLine } from '@/components/gameplay/battleLog/replayEventLines';
import { replayLog } from '@/components/gameplay/battleLog/replayLogRows';
import { BattleViewer } from '@/components/gameplay/battleSidesContext';
import {
  GameEventType,
  GamePhase,
  GameSide,
  type IGameEvent,
} from '@/types/gameplay';

import { ReplayEventList, ReplayEventText } from '../ReplayEventList';

let sequence = 0;
const event = (
  turn: number,
  type: GameEventType,
  payload: unknown = {},
): IGameEvent =>
  ({
    id: `e${++sequence}`,
    gameId: 'g',
    sequence: sequence * 3,
    timestamp: '2026-12-22T00:00:00.000Z',
    turn,
    phase: GamePhase.WeaponAttack,
    type,
    payload,
  }) as IGameEvent;
const T = GameEventType;
const heat = (turn: number, unitId: string, amount: number, newTotal: number) =>
  event(turn, amount > 0 ? T.HeatGenerated : T.HeatDissipated, {
    unitId,
    amount,
    newTotal,
  });
const shot = {
  attackerId: 'p1',
  targetId: 'o1',
  weaponId: 'm',
  toHitNumber: 7,
};
const damage = {
  unitId: 'o1',
  damage: 20,
  location: 'right_torso',
  armorRemaining: 12,
  structureRemaining: 21,
  locationDestroyed: false,
};

const critical = {
  unitId: 'o1',
  location: 'left_arm',
  componentName: 'Medium Laser',
  destroyed: true,
};

const events: readonly IGameEvent[] = [
  /* 0 */ event(0, T.GameCreated, {
    units: [
      { id: 'p1', name: 'Atlas AS7-D', side: GameSide.Player },
      { id: 'o1', name: 'Wasp WSP-1A', side: GameSide.Opponent },
      { id: 'o2', name: 'Wasp WSP-1A', side: GameSide.Opponent },
    ],
  }),
  /* 1 */ event(1, T.GameStarted),
  /* 2 */ event(1, T.InitiativeRolled, { playerRoll: 9, opponentRoll: 4 }),
  /* 3 */ event(1, T.InitiativeOrderSet, { firstMover: GameSide.Opponent }),
  /* 4 */ event(1, T.PhaseChanged, { toPhase: GamePhase.Movement }),
  /* 5 */ event(1, T.MovementDeclared, {
    unitId: 'o2',
    movementType: 'run',
    mpUsed: 5,
  }),
  /* 6 */ event(1, T.MovementLocked, { unitId: 'o2' }),
  /* 7 */ event(1, T.AttackDeclared, {
    ...shot,
    weapons: ['m'],
    weaponAttacks: [{ weaponId: 'm', weaponName: 'AC/20' }],
  }),
  /* 8 */ event(1, T.AttackResolved, {
    ...shot,
    hit: true,
    roll: 8,
    damage: 20,
    location: 'right_torso',
  }),
  /* 9 */ event(1, T.DamageApplied, damage),
  /* 10 */ event(1, T.AttackResolved, { ...shot, hit: false, roll: 3 }),
  /* 11 */ event(1, T.DamageApplied, {
    ...damage,
    damage: 4,
    location: 'left_arm',
    armorRemaining: 0,
    structureRemaining: 3,
  }),
  /* 12 */ event(1, T.CriticalHitResolved, critical),
  /* 13 */ event(1, T.ComponentDestroyed, critical),
  /* 14 */ heat(1, 'p1', 2, 2),
  /* 15 */ heat(1, 'p1', 7, 9),
  /* 16 */ heat(1, 'p1', -20, 0),
  /* 17 */ heat(1, 'o1', 3, 3),
  /* 18 */ event(2, T.PhaseChanged, { toPhase: GamePhase.Initiative }),
  /* 19 */ event(2, T.GameEnded, { winner: 'draw', reason: 'turn_limit' }),
];
const scrollIntoView = jest.fn();

beforeEach(() => {
  scrollIntoView.mockClear();
  Element.prototype.scrollIntoView = scrollIntoView;
});

const list = (currentIndex: number, onSelect = jest.fn()) => (
  <ReplayEventList
    events={events}
    currentIndex={currentIndex}
    onSelect={onSelect}
  />
);
const text = (row: HTMLElement) => row.textContent?.replace(/\s+/g, ' ').trim();
const current = () =>
  screen
    .getAllByRole('button')
    .filter((row) => row.getAttribute('aria-current') === 'true')
    .map(text);

it('tells each turn in one short line per action', () => {
  render(list(0));
  expect(screen.getAllByRole('heading').map(text)).toEqual([
    'Deployment',
    'Turn 1',
    'Turn 2',
  ]);
  const turn = screen.getByRole('group', { name: 'Turn 1' });
  expect(within(turn).getAllByRole('button').map(text)).toEqual([
    'Initiative 9 vs 4 Opponent first',
    'Wasp 2 Ran 5 MP',
    'Atlas AC/20 →at Wasp 1 20 RT',
    'Atlas AC/20 →at Wasp 1 Miss',
    'Wasp 1 LA armor gone 4 LA',
    'Wasp 1 Medium Laser destroyed LA',
    'Atlas Heat +9 → 0',
    'Wasp 1 Heat +3 → 3',
  ]);
});

it('signs the winner and reason without empty punctuation in the last caption', () => {
  const ended = event(3, T.GameEnded, {
    winner: GameSide.Player,
    reason: 'destruction',
  });
  const { container } = render(
    <ReplayEventText line={replayEventLine([ended], 0, {})} />,
  );
  expect(
    Array.from(container.querySelectorAll('[data-icon-name]'), (icon) =>
      icon.getAttribute('data-icon-name'),
    ),
  ).toEqual(['game-over', 'trophy', 'destroyed']);
  // All three signs share a single box inside the clipped playback line.
  expect(
    container.querySelectorAll('.inline-flex [data-icon-name]').length,
  ).toBe(3);
  expect(container.querySelectorAll('.inline-flex').length).toBe(1);
  expect(container.textContent?.trim()).toBe(
    'Game ended Player wins destruction',
  );
});

it('uses the same viewer for the winning trophy in the caption and the log', () => {
  const ending = [
    event(3, T.GameEnded, {
      winner: GameSide.Opponent,
      reason: 'destruction',
    }),
  ];
  const view = (viewer: GameSide | null) => (
    <BattleViewer.Provider value={viewer}>
      <ReplayEventText line={replayEventLine(ending, 0, {})} />
      <ReplayEventList events={ending} currentIndex={0} onSelect={jest.fn()} />
    </BattleViewer.Provider>
  );
  const { container, rerender } = render(view(null));
  for (const viewer of [null, GameSide.Opponent, GameSide.Player]) {
    rerender(view(viewer));
    const tone = viewer === GameSide.Opponent ? 'allied' : 'opposing';
    const trophies = container.querySelectorAll('[data-icon-name="trophy"]');
    expect(trophies).toHaveLength(2);
    for (const icon of trophies) {
      expect(
        icon.parentElement?.classList.contains('text-tactical-' + tone),
      ).toBe(true);
      expect(icon.parentElement?.textContent).toBe('Opponent wins');
    }
  }
});

it('gives every recorded event exactly one row', () => {
  const rows = replayLog(events).flatMap((turn) => turn.rows);
  const covered = rows.flatMap(({ first, last }) =>
    Array.from({ length: last - first + 1 }, (_, i) => first + i),
  );
  expect(covered).toEqual(events.map((_, index) => index));
});

it('keeps the playhead on its row through the steps it covers', () => {
  const { rerender } = render(list(9));
  expect(current()).toEqual(['Atlas AC/20 →at Wasp 1 20 RT']);
  scrollIntoView.mockClear();
  rerender(list(15));
  expect(current()).toEqual(['Atlas Heat +9 → 0']);
  expect(scrollIntoView).toHaveBeenCalledTimes(1);
  expect(scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' });
  rerender(list(18));
  expect(current()).toEqual(['Game ended Draw round limit']);
});

it('opens the event a row describes, by list position across sequence gaps', () => {
  const onSelect = jest.fn();
  render(list(0, onSelect));
  fireEvent.click(
    screen.getByRole('button', { name: /Atlas AC\/20 .* 20 RT/ }),
  );
  expect(onSelect).toHaveBeenLastCalledWith(8);
  fireEvent.click(screen.getByRole('button', { name: /Atlas Heat/ }));
  expect(onSelect).toHaveBeenLastCalledWith(16);
});

it('keeps a row for a turn that recorded only bookkeeping, and for broken records', () => {
  const [turn] = replayLog([event(3, T.PhaseChanged, { toPhase: 'heat' })]);
  expect(turn.rows).toHaveLength(1);
  for (const type of Object.values(GameEventType)) {
    for (const payload of [null, {}]) {
      const [{ rows }] = replayLog([event(1, type, payload)]);
      expect(rows).toHaveLength(1);
      expect(`${rows[0].text} ${rows[0].result ?? ''}`).not.toMatch(
        /undefined|NaN|null|\[object/,
      );
    }
  }
});
