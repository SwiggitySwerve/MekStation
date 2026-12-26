import { act, fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';

import { useAnimationQueue } from '@/stores/useAnimationQueue';
import {
  GamePhase,
  GameStatus,
  type IToHitModifier,
  type IUnitToken,
} from '@/types/gameplay';
import {
  createAttackDeclaredEvent,
  createAttackResolvedEvent,
  createTerrainChangedEvent,
  createUnitDestroyedEvent,
} from '@/utils/gameplay/gameEvents';

import {
  BattleSurface,
  type IBattleSurface,
} from '../../compactBattle/BattleSurface';
import { ReviewedShotMarker } from '../../effects/ReviewedShotMarker';
import { VolleyReview, visibleVolley } from '../TurnReadout';

const cover: IToHitModifier[] = [
  { name: 'Gunnery Skill', value: 4, source: 'base' },
  { name: 'Range (medium)', value: 2, source: 'range' },
  { name: 'Attacker Movement', value: 1, source: 'attacker_movement' },
  { name: 'Partial Cover', value: 1, source: 'terrain' },
];
const state = {
  sequencedTurns: true as const,
  turn: 2,
  phase: GamePhase.PhysicalAttack,
  status: GameStatus.Active,
};
const declare = (sequence: number, weapon: string) =>
  createAttackDeclaredEvent(
    'g',
    sequence,
    2,
    'atlas',
    'mad',
    [weapon],
    8,
    cover,
    [{ weaponId: weapon, weaponName: `Laser ${weapon}`, heat: 3, damage: 5 }],
  );
const events = [
  declare(1, 'a'),
  declare(2, 'b'),
  createAttackResolvedEvent('g', 3, 2, 'atlas', 'mad', 'a', 7, 8, false),
  createAttackResolvedEvent('g', 4, 2, 'atlas', 'mad', 'b', 8, 8, false),
  createTerrainChangedEvent('g', 5, 2, GamePhase.WeaponAttack, {
    hex: { q: 1, r: 1 },
    previousTerrain: JSON.stringify([
      { type: 'building', level: 1, constructionFactor: 40 },
    ]),
    terrain: JSON.stringify([
      { type: 'building', level: 1, constructionFactor: 35 },
    ]),
    reason: 'damageable_cover_hit',
    sourceUnitId: 'atlas',
  }),
];

it('distinguishes repeated rolls by event and mount without revealing a hidden attacker’s mount', () => {
  const sameRoll = ['a', 'b'].map((weapon, index) =>
    createAttackResolvedEvent(
      'g',
      index + 7,
      2,
      'atlas',
      'mad',
      weapon,
      4,
      6,
      false,
    ),
  );
  const names = { atlas: 'Atlas', mad: 'Marauder' };
  const { rerender } = render(
    <VolleyReview
      state={state}
      events={sameRoll}
      names={names}
      weaponNames={{ a: 'Medium Laser', b: 'Medium Laser' }}
    />,
  );
  const position = () => screen.getByTestId('shooting-review-position');
  expect(position()).toHaveAttribute('data-shot-sequence', '7');
  expect(position()).toHaveAttribute('data-weapon-id', 'a');
  fireEvent.click(screen.getByRole('button', { name: 'Next Shot' }));
  expect(position()).toHaveAttribute('data-shot-sequence', '8');
  expect(position()).toHaveAttribute('data-weapon-id', 'b');
  rerender(
    <VolleyReview
      state={state}
      names={names}
      events={[
        createAttackResolvedEvent('g', 7, 2, '', 'mad', 'a', 4, 6, false),
      ]}
    />,
  );
  expect(position()).not.toHaveAttribute('data-weapon-id');
});

it('shows a near miss, then the building that absorbed the next shot', () => {
  render(
    <VolleyReview
      state={state}
      events={events}
      names={{ atlas: 'Atlas', mad: 'Marauder' }}
    />,
  );
  const panel = screen.getByRole('region', { name: 'Shooting Results' });
  const outcome = () => within(panel).getByTestId('shot-outcome');
  expect(outcome()).toHaveTextContent(
    'Near miss · Partial cover +1 raised 7+ to 8+',
  );
  expect(outcome()).toHaveAttribute('data-shot-outcome', 'near-miss');
  const next = screen.getByRole('button', { name: 'Next Shot' });
  next.focus();
  fireEvent.click(next);
  expect(panel).toHaveTextContent('struck cover shielding Marauder');
  expect(outcome()).toHaveTextContent('Stopped by cover · Building 40 → 35');
  expect(screen.getByRole('button', { name: 'Previous Shot' })).toHaveFocus();
});

it('says a hit once, and adds a line only for the cover it went through', () => {
  const hit = (weapon: string) =>
    createAttackResolvedEvent('g', 9, 2, 'atlas', 'mad', weapon, 9, 8, true);
  const names = { atlas: 'Atlas', mad: 'Marauder' };
  const { rerender } = render(
    <VolleyReview state={state} events={[hit('a')]} names={names} />,
  );
  const panel = screen.getByRole('region', { name: 'Shooting Results' });
  const outcome = () => within(panel).getByTestId('shot-outcome');
  expect(panel.textContent!.match(/hit/gi)).toHaveLength(1);
  expect(outcome()).toHaveAttribute('data-shot-outcome', 'hit');
  expect(outcome()).toHaveTextContent('hit Marauder');
  rerender(
    <VolleyReview
      state={state}
      events={[declare(1, 'a'), hit('a')]}
      names={names}
    />,
  );
  expect(panel.textContent!.match(/hit/gi)).toHaveLength(1);
  expect(outcome()).toHaveAttribute('data-shot-outcome', 'hit');
  expect(outcome()).toHaveTextContent(/^Through partial cover \+1$/);
});

it('anchors the selected result at the visible target or the recorded cover, with no origin for a hidden attacker', () => {
  const [miss, stopped] = visibleVolley(state, events);
  const target = {
    unitId: 'mad',
    position: { q: 2, r: 1 },
    fogStatus: 'visible',
  } as IUnitToken;
  const show = (row: typeof miss, token = target) => (
    <svg>
      <ReviewedShotMarker result={row} tokens={[token]} mapId="g" />
    </svg>
  );
  const { rerender } = render(show(miss));
  const mark = () => screen.getByTestId('reviewed-shot-marker');
  expect(mark()).toHaveAttribute('data-outcome', 'near-miss');
  expect(mark()).toHaveAttribute('data-hex', '2,1');
  expect(mark()).toHaveTextContent('7 / 8+');
  expect(mark()).toHaveAttribute('pointer-events', 'none');
  expect(mark()).toHaveAttribute('aria-hidden', 'true');
  rerender(show(stopped));
  expect(mark()).toHaveAttribute('data-outcome', 'cover-absorbed');
  expect(mark()).toHaveAttribute('data-hex', '1,1');
  const redacted = visibleVolley(state, [
    {
      ...events[2],
      payload: {
        targetId: 'mad',
        hit: false,
        roll: 7,
        toHitNumber: 8,
        from: { q: 5, r: 7 },
      },
    },
  ])[0];
  rerender(show(redacted));
  expect(mark()).toHaveAttribute('data-hex', '2,1');
  expect(mark().querySelector('line')).toBeNull();
  for (const fogStatus of ['lastKnown', 'hidden'] as const) {
    rerender(show(stopped, { ...target, fogStatus }));
    expect(screen.queryByTestId('reviewed-shot-marker')).toBeNull();
  }
});
it('leaves the playing attack effect unobstructed', () => {
  const [miss] = visibleVolley(state, events);
  const queue = useAnimationQueue.getState();
  queue.enqueue({
    id: 'effect',
    mapId: 'g',
    kind: 'effect',
    eventSequence: miss.sequence,
  });
  try {
    render(
      <svg>
        <ReviewedShotMarker
          result={miss}
          tokens={[{ unitId: 'mad', position: { q: 2, r: 1 } } as IUnitToken]}
          mapId="g"
        />
      </svg>,
    );
    expect(screen.queryByTestId('reviewed-shot-marker')).toBeNull();
  } finally {
    act(() => queue.complete('effect'));
  }
});
it('uses the compact board’s shared shot and adjacent pager without a results window', () => {
  const shots = visibleVolley(state, events);
  const select = jest.fn();
  const surface = {
    desktop: false,
    panel: 'log',
    volley: { shots, current: shots[0], select },
  } as unknown as IBattleSurface;
  render(
    <BattleSurface.Provider value={surface}>
      <VolleyReview
        state={state}
        events={events}
        names={{ atlas: 'Atlas', mad: 'Marauder' }}
      />
    </BattleSurface.Provider>,
  );
  const review = screen.getByRole('region', { name: 'Shooting Results' });
  expect(review).toHaveAttribute('data-layout', 'edge');
  expect(within(review).getByTestId('shot-outcome')).toHaveTextContent(
    'Near miss',
  );
  expect(
    within(review).getByTestId('shooting-review-position'),
  ).toHaveTextContent('1 of 2');
  expect(screen.queryByRole('dialog')).toBeNull();
  const next = within(review).getByRole('button', { name: 'Next Shot' });
  expect(next.parentElement).toBe(
    within(review).getByRole('button', { name: 'Previous Shot' }).parentElement,
  );
  fireEvent.click(next);
  expect(select).toHaveBeenCalledWith(shots[1].sequence);
});

// @spec docs/features/playing-a-battle.md#the-battle-screen
it('keeps the finished shot count with both arrows and separates the loss from the roll', () => {
  const shots = [
    createAttackResolvedEvent('g', 1, 2, 'mad', 'atlas', 'ppc', 4, 7, false),
    createAttackResolvedEvent(
      'g',
      2,
      2,
      'atlas',
      'mad',
      'ac',
      10,
      6,
      true,
      'head',
      20,
    ),
    createUnitDestroyedEvent(
      'g',
      3,
      2,
      GamePhase.WeaponAttack,
      'mad',
      'damage',
    ),
  ];
  render(
    <BattleSurface.Provider value={{ panel: 'log' } as IBattleSurface}>
      <VolleyReview
        state={{ ...state, status: GameStatus.Completed }}
        events={shots}
        names={{ atlas: 'Atlas AS7-D', mad: 'Marauder MAD-3R' }}
        weaponNames={{ ppc: 'PPC', ac: 'AC/20' }}
        compact
      />
    </BattleSurface.Provider>,
  );
  const review = screen.getByRole('region', { name: 'Shooting Results' });
  const pager = within(review).getByRole('group', { name: 'Shot navigation' });
  const previous = within(pager).getByRole('button', { name: 'Previous Shot' });
  const next = within(pager).getByRole('button', { name: 'Next Shot' });
  expect(pager).toHaveTextContent('1 of 2');
  expect(previous).toBeDisabled();
  expect(review).toHaveTextContent(
    'Marauder MAD-3R PPC missed Atlas AS7-D (rolled 4, needed 7+)',
  );
  expect(review).toHaveTextContent('Short by 3');
  next.focus();
  fireEvent.click(next);
  expect(pager).toHaveTextContent('2 of 2');
  expect(next).toBeDisabled();
  expect(previous).toHaveFocus();
  expect(review).toHaveTextContent(
    'Atlas AS7-D AC/20 hit Marauder MAD-3R (rolled 10, needed 6+): 20 damage to Head',
  );
  expect(within(review).getByText('Target destroyed')).toBeVisible();
});
