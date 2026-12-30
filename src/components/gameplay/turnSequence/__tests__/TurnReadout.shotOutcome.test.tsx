import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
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
it.each([
  ['host', 132, 152, 196, 125, 158, '0px'],
  ['guest', 225, 152, 289, 125, 158, '0px'],
  ['centre occupied on both sides', 284, 152, 348, 125, 158, ''],
  ['target on the left', 225, 125, 132, 152, 158, '0px'],
  ['roll on the left', 132, 125, 212, 125, 180, '0px'],
  ['roll and shooter on opposite sides', 390, 152, 212, 125, 180, ''],
  ['both edges occupied', 132, 152, 456, 152, 158, ''],
] as const)(
  'keeps the live shot off the two units when an edge is free (%s)',
  (_, attacker, attackerY, target, targetY, rollY, right) => {
    const size = jest
      .spyOn(Element.prototype, 'getBoundingClientRect')
      .mockImplementation(function (this: HTMLElement) {
        if (this.dataset.testid === 'unit-token-atlas')
          return new DOMRect(attacker - 30, attackerY, 60, 44);
        if (this.dataset.testid === 'unit-token-mad')
          return new DOMRect(target - 30, targetY, 60, 44);
        if (this.dataset.testid === 'reviewed-shot-marker')
          return new DOMRect(target - 39, rollY, 78, 20);
        if (this.dataset.layout === 'edge')
          return new DOMRect(this.style.right ? 256 : 8, 188, 304, 76);
        return new DOMRect(8, 8, 552, 304);
      });
    try {
      const renderShot = (status: GameStatus) => (
        <BattleSurface.Provider value={{ panel: 'log' } as IBattleSurface}>
          <div data-battle-root="compact">
            <svg>
              <g data-token-map-position="0,0" data-testid="unit-token-atlas" />
              <g data-token-map-position="1,0" data-testid="unit-token-mad" />
              <g data-testid="reviewed-shot-marker" />
            </svg>
            <div>
              <VolleyReview
                state={{ ...state, status }}
                events={events}
                names={{ atlas: 'Atlas', mad: 'Marauder' }}
              />
            </div>
          </div>
        </BattleSurface.Provider>
      );
      const { rerender } = render(renderShot(GameStatus.Active));
      const review = screen.getByRole('region', { name: 'Shooting Results' });
      expect(review.style.right).toBe(right);
      expect(review.style.left).toBe(right ? 'auto' : '');
      rerender(renderShot(GameStatus.Completed));
      expect(review.style.right).toBe('');
      expect(review.style.left).toBe('');
    } finally {
      size.mockRestore();
    }
  },
);

it('keeps the live miss and its roll visible when the full names unfold', () => {
  render(
    <BattleSurface.Provider value={{ panel: 'log' } as IBattleSurface}>
      <VolleyReview
        state={state}
        events={[
          createAttackResolvedEvent(
            'g',
            1,
            2,
            'atlas',
            'tank',
            'ml',
            2,
            4,
            false,
          ),
        ]}
        names={{ atlas: 'Atlas AS7-D', tank: 'Demolisher II Heavy Tank' }}
        weaponNames={{ ml: 'Medium Laser' }}
      />
    </BattleSurface.Provider>,
  );
  const review = screen.getByRole('region', { name: 'Shooting Results' });
  expect(review.textContent!.match(/miss/gi)).toHaveLength(1);
  const result = within(review).getByTestId('shot-outcome');
  expect(result).toHaveTextContent(/^Short by 2$/);
  expect(result).toHaveAttribute('data-shot-outcome', 'miss');
  const count = within(review).getByTestId('shooting-review-position');
  expect(count).not.toHaveClass('sr-only');
  expect(count).toBeVisible();
  expect(count).toHaveTextContent('1 of 1');
  expect(count.closest('[aria-live="polite"]')).toContainElement(result);
  expect(review).toHaveAttribute('data-map-label-inset');
  const toggle = within(review).getByRole('button');
  expect(within(toggle).getByTestId('shot-reading')).toHaveTextContent(
    /^M Laser → Demolisher II 2 \/ 4\+$/,
  );
  expect(toggle).toHaveAccessibleName(
    /1 of 1.*Short by 2.*M Laser → Demolisher II.*rolled 2, needed 4\+/,
  );
  expect(toggle).toHaveAccessibleDescription(
    /Medium Laser missed Demolisher II Heavy Tank.*rolled 2.*needed 4\+.*From Atlas AS7-D/,
  );
  const report = within(review).getByTestId('shot-description');
  expect(toggle).toHaveAttribute('aria-controls', report.id);
  expect(report).not.toBeVisible();
  fireEvent.click(toggle);
  expect(within(toggle).getByTestId('shot-reading')).toBeVisible();
  expect(within(report).getByText('Atlas AS7-D')).toBeVisible();
  expect(within(report).getByText('Demolisher II Heavy Tank')).toBeVisible();
  expect(within(report).getByText('Medium Laser')).toBeVisible();
});

it('shows only the delivered roll and impact when a live shot has no attacker', () => {
  render(
    <BattleSurface.Provider value={{ panel: 'log' } as IBattleSurface}>
      <VolleyReview
        state={state}
        events={[
          {
            ...events[2],
            actorId: undefined,
            payload: {
              targetId: 'mad',
              weaponId: 'a',
              hit: true,
              roll: 7,
              damage: 5,
              location: 'right_leg',
            },
          },
        ]}
        names={{ atlas: 'Atlas', mad: 'Marauder MAD-3R' }}
        weaponNames={{ a: 'Hidden weapon' }}
      />
    </BattleSurface.Provider>,
  );
  const toggle = screen.getByTestId('shot-summary');
  expect(toggle).toHaveAccessibleName(
    /5 damage.*Unidentified shot → Marauder RL.*rolled 7/,
  );
  expect(toggle).toHaveAccessibleDescription(
    /Unidentified shot hit Marauder MAD-3R.*rolled 7.*Right Leg/,
  );
  expect(screen.getByTestId('shooting-review-position')).not.toHaveAttribute(
    'data-weapon-id',
  );
  fireEvent.click(toggle);
  expect(
    within(screen.getByTestId('shot-description')).getByText('Right Leg'),
  ).toBeVisible();
  expect(screen.getByRole('region')).not.toHaveTextContent(
    /Hidden weapon|Atlas|Attacker|needed/i,
  );
});

it('keeps details open as the compact board advances its shared shot by keyboard', async () => {
  const user = userEvent.setup();
  const shots = visibleVolley(state, events);
  const select = jest.fn();
  const surface = (current: (typeof shots)[number]) =>
    ({
      desktop: false,
      panel: 'log',
      volley: { shots, current, select },
    }) as unknown as IBattleSurface;
  const board = (index: number) => (
    <BattleSurface.Provider value={surface(shots[index])}>
      <VolleyReview
        state={state}
        events={events}
        names={{ atlas: 'Atlas', mad: 'Marauder' }}
      />
    </BattleSurface.Provider>
  );
  const { rerender } = render(board(0));
  const review = screen.getByRole('region', { name: 'Shooting Results' });
  expect(review).toHaveAttribute('data-layout', 'edge');
  expect(within(review).getByTestId('shot-outcome')).toHaveTextContent(
    'Near miss',
  );
  const toggle = within(review).getByTestId('shot-summary');
  expect(toggle).toHaveAccessibleDescription(
    /Partial cover \+1 raised 7\+ to 8\+/,
  );
  expect(
    within(review).getByTestId('shooting-review-position'),
  ).toHaveTextContent('1 of 2');
  expect(screen.queryByRole('dialog')).toBeNull();
  const next = within(review).getByRole('button', { name: 'Next Shot' });
  expect(next.parentElement).toContainElement(
    within(review).getByTestId('shooting-review-position'),
  );
  expect(next.parentElement).toBe(
    within(review).getByRole('button', { name: 'Previous Shot' }).parentElement,
  );
  toggle.focus();
  await user.keyboard('{Enter}');
  expect(toggle).toHaveAttribute('aria-expanded', 'true');
  expect(within(review).getByTestId('shot-description')).toBeVisible();
  await user.tab();
  expect(next).toHaveFocus();
  await user.keyboard('{Enter}');
  expect(select).toHaveBeenCalledWith(shots[1].sequence);
  rerender(board(1));
  expect(
    within(review).getByRole('button', { name: 'Previous Shot' }),
  ).toHaveFocus();
  expect(toggle).toHaveAccessibleName(/2 of 2.*Stopped by cover/);
  expect(toggle).toHaveAttribute('aria-expanded', 'true');
  expect(within(toggle).getByTitle('Stopped by cover')).toBeVisible();
  expect(within(review).getByTestId('shot-description')).toHaveTextContent(
    'Stopped by cover',
  );
  expect(within(review).getByText('Building 40 → 35')).toBeVisible();
});

it('opens a finished shot from its one-line weapon, chassis, location and roll', () => {
  const hit = {
    gameId: 'g',
    sequence: 1,
    turn: 2,
    attackerId: 'blr',
    targetId: 'whm',
    weaponId: 'ppc',
    roll: 5,
    toHitNumber: 4,
    hit: true,
    location: 'right_leg',
    damage: 10,
  };
  render(
    <BattleSurface.Provider value={{ panel: 'log' } as IBattleSurface}>
      <VolleyReview
        state={{ ...state, status: GameStatus.Completed }}
        events={[
          createAttackResolvedEvent({
            ...hit,
            attackerArc: 'front',
            targetHeat: 2,
          }),
          createAttackResolvedEvent({ ...hit, sequence: 2 }),
        ]}
        names={{ whm: 'Warhammer WHM-6R', blr: 'BattleMaster BLR-1G' }}
        weaponNames={{ ppc: 'PPC' }}
      />
    </BattleSurface.Provider>,
  );
  const pager = screen.getByRole('group', { name: 'Shot navigation' });
  const toggle = within(pager).getByTitle('Show Shot Details');
  expect(toggle).toHaveAccessibleName(/1 of 2.*10 damage.*PPC → Warhammer RL/);
  expect(toggle).toHaveAttribute('aria-expanded', 'false');
  const reading = within(toggle).getByTestId('shot-reading');
  expect(reading).toHaveTextContent(/^PPC → Warhammer RL 5 \/ 4\+$/);
  expect(toggle).toHaveAccessibleName(/rolled 5, needed 4\+/);
  expect(pager).toHaveTextContent('10 damage');
  expect(pager.querySelector('[data-icon-name="impact"]')).toBeVisible();
  const report = screen.getByTestId('shot-description');
  expect(report).not.toBeVisible();
  expect(toggle).toHaveAttribute('aria-controls', report.id);
  expect(toggle).toHaveAccessibleDescription(
    /PPC hit Warhammer WHM-6R.*Right Leg.*BattleMaster BLR-1G/,
  );
  expect(toggle).not.toHaveAccessibleDescription(/10 damage/);
  fireEvent.click(toggle);
  expect(toggle).toHaveAttribute('aria-expanded', 'true');
  expect(reading).toBeVisible();
  expect(toggle).toHaveTextContent('1 of 2 10 damage');
  expect(pager).toContainElement(report);
  expect(report).toBeVisible();
  expect(within(report).getByText('Warhammer WHM-6R')).toBeVisible();
  expect(within(report).getByText('Right Leg, +2 heat')).toBeVisible();
  expect(within(report).getByText('Front')).toBeVisible();
  expect(report).not.toHaveTextContent(/Weapon|PPC/);
  expect(toggle).toHaveAccessibleDescription(/PPC hit Warhammer WHM-6R/);
  expect(within(report).getByText('BattleMaster BLR-1G')).toBeVisible();
  expect(report).not.toHaveTextContent('damage');
  const rim = report.previousElementSibling;
  expect(rim).toHaveAttribute('data-wheel-rim');
  expect(rim).not.toHaveAttribute('data-scrolling');
  Object.defineProperties(report, {
    clientHeight: { value: 32 },
    scrollHeight: { value: 64 },
  });
  fireEvent.scroll(report, { target: { scrollTop: 32 } });
  expect(rim).toHaveAttribute('data-scrolling');
  expect(rim).toHaveAttribute('data-scrolled');
  fireEvent.click(within(pager).getByRole('button', { name: 'Next Shot' }));
  expect(screen.getByTestId('shot-description')).toBeVisible();
  const newReport = screen.getByTestId('shot-description');
  expect(newReport.previousElementSibling).not.toHaveAttribute('data-scrolled');
  Object.defineProperties(newReport, {
    clientHeight: { value: 32 },
    scrollHeight: { value: 48 },
  });
  fireEvent.scroll(newReport, { target: { scrollTop: 16 } });
  expect(newReport.previousElementSibling).toHaveAttribute('data-scrolled');
  expect(screen.getByTestId('shot-description')).not.toHaveTextContent('Front');
  fireEvent.click(within(pager).getByTitle('Hide Shot Details'));
  expect(screen.getByTestId('shot-description')).not.toBeVisible();
  expect(within(toggle).getByTestId('shot-reading')).toBeVisible();
});

it('shows an otherwise unchanged weapon name only while the reading clips it', () => {
  const weapon = 'Extended Range Particle Projector Cannon';
  render(
    <BattleSurface.Provider value={{ panel: 'log' } as IBattleSurface}>
      <VolleyReview
        state={{ ...state, status: GameStatus.Completed }}
        events={[
          createAttackResolvedEvent('g', 1, 2, 'a', 'b', 'long', 4, 7, false),
          createAttackResolvedEvent('g', 2, 2, 'a', 'b', 'short', 4, 7, false),
        ]}
        names={{ a: 'Atlas', b: 'Marauder' }}
        weaponNames={{ long: weapon, short: 'PPC' }}
      />
    </BattleSurface.Provider>,
  );
  const toggle = screen.getByTestId('shot-summary');
  const reading = within(toggle).getByText(weapon);
  let available = 60;
  Object.defineProperties(reading, {
    clientWidth: { get: () => available },
    scrollWidth: { get: () => (reading.textContent === weapon ? 200 : 60) },
  });
  const resize = jest
    .spyOn(globalThis, 'ResizeObserver')
    .mockImplementation(() => ({
      observe: jest.fn(),
      unobserve: jest.fn(),
      disconnect: jest.fn(),
    }));
  try {
    fireEvent.click(toggle);
    expect(toggle).toHaveAccessibleDescription(new RegExp(weapon));
    const report = screen.getByTestId('shot-description');
    expect(within(report).getByText(weapon)).toBeVisible();
    const observer = resize.mock.results[0].value;
    expect(observer.observe).toHaveBeenCalledWith(reading);
    available = 200;
    act(() => resize.mock.calls[0][0]([], observer));
    expect(report).not.toHaveTextContent(weapon);
    available = 60;
    act(() => resize.mock.calls[0][0]([], observer));
    expect(within(report).getByText(weapon)).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Next Shot' }));
    expect(screen.getByTestId('shot-description')).not.toHaveTextContent(
      /Weapon|PPC/,
    );
  } finally {
    resize.mockRestore();
  }
});

it('announces the next folded shot and keeps the map number separate from the shrinkable chassis', () => {
  const surface = {
    panel: 'log',
    mapLabels: new Map([
      [
        'blr',
        {
          base: 'BattleMaster',
          full: 'BattleMaster 2 (AI)',
          short: 'Batt… 2 (AI)',
          accessible: 'BattleMaster BLR-1G',
          ordinal: 2,
        },
      ],
    ]),
  } as unknown as IBattleSurface;
  render(
    <BattleSurface.Provider value={surface}>
      <VolleyReview
        state={{ ...state, status: GameStatus.Completed }}
        events={[
          createAttackResolvedEvent(
            'g',
            1,
            2,
            'mad',
            'atlas',
            'ppc',
            4,
            7,
            false,
          ),
          createAttackResolvedEvent(
            'g',
            2,
            2,
            'mad',
            'blr',
            'ml',
            10,
            8,
            true,
            'left_torso',
            5,
          ),
        ]}
        names={{
          mad: 'Marauder',
          atlas: 'Atlas AS7-D',
          blr: 'BattleMaster BLR-1G',
        }}
        weaponNames={{ ppc: 'PPC', ml: 'Medium Laser' }}
      />
    </BattleSurface.Provider>,
  );
  const pager = screen.getByRole('group', { name: 'Shot navigation' });
  const live = pager.closest('[aria-live="polite"]');
  expect(live).toHaveAttribute('aria-atomic', 'true');
  const toggle = within(pager).getByTestId('shot-summary');
  expect(toggle).toHaveAccessibleName(/1 of 2.*PPC → Atlas/);
  const next = within(pager).getByRole('button', { name: 'Next Shot' });
  next.focus();
  fireEvent.click(next);
  expect(
    within(pager).getByRole('button', { name: 'Previous Shot' }),
  ).toHaveFocus();
  expect(toggle).toHaveAttribute('aria-expanded', 'false');
  expect(live).toContainElement(toggle);
  expect(toggle).toHaveAccessibleName(
    /2 of 2.*5 damage.*M Laser → BattleMaster 2 LT.*rolled 10.*needed 8\+/,
  );
  const reading = within(toggle).getByTestId('shot-reading');
  expect(reading).toHaveTextContent(/^M Laser → BattleMaster 2 LT 10 \/ 8\+$/);
  const number = within(reading).getByTestId('shot-target-number');
  expect(number).toHaveTextContent(/^2$/);
  expect(number.previousElementSibling).toHaveTextContent(/^BattleMaster$/);
});

it('shows the map ordinal only for a named target', () => {
  const surface = {
    panel: 'log',
    mapLabels: new Map([
      [
        'mad',
        {
          base: 'Marauder',
          full: 'Marauder 2',
          short: 'Mara… 2',
          accessible: 'Marauder MAD-3R',
          ordinal: 2,
        },
      ],
    ]),
  } as unknown as IBattleSurface;
  const review = (names: Record<string, string>) => (
    <BattleSurface.Provider value={surface}>
      <VolleyReview
        state={{ ...state, status: GameStatus.Completed }}
        events={[
          createAttackResolvedEvent(
            'g',
            1,
            2,
            'whm',
            'mad',
            'ppc',
            4,
            7,
            false,
          ),
        ]}
        names={names}
        weaponNames={{ ppc: 'PPC' }}
      />
    </BattleSurface.Provider>
  );
  const { rerender } = render(review({ mad: 'Marauder MAD-3R' }));
  expect(screen.getByTestId('shot-reading')).toHaveTextContent(
    'PPC → Marauder 2',
  );
  rerender(review({}));
  expect(screen.getByTestId('shot-reading')).toHaveTextContent('PPC → Target');
  expect(screen.queryByTestId('shot-target-number')).toBeNull();
  fireEvent.click(screen.getByTestId('shot-summary'));
  expect(screen.getByRole('region')).not.toHaveTextContent('Marauder');
  expect(screen.getByTestId('shot-summary')).not.toHaveAccessibleDescription(
    /Marauder/,
  );
});

it('keeps hidden mounts and withheld readings out of both finished views', () => {
  render(
    <BattleSurface.Provider value={{ panel: 'log' } as IBattleSurface}>
      <VolleyReview
        state={{ ...state, status: GameStatus.Completed }}
        events={[
          createAttackResolvedEvent('g', 1, 2, '', 'mad', 'secret', 0, 7, true),
        ]}
        names={{ mad: 'Marauder MAD-3R' }}
        weaponNames={{ secret: 'Hidden weapon' }}
      />
    </BattleSurface.Provider>,
  );
  const toggle = screen.getByTestId('shot-summary');
  expect(screen.getByTestId('shot-reading')).toHaveTextContent(
    /^Unidentified shot → Marauder$/,
  );
  expect(screen.getByTestId('shooting-review-position')).not.toHaveAttribute(
    'data-weapon-id',
  );
  fireEvent.click(toggle);
  expect(screen.getByTestId('shot-description')).toHaveTextContent(
    'Marauder MAD-3R',
  );
  expect(toggle).toHaveAccessibleDescription(
    'Unidentified shot hit Marauder MAD-3R',
  );
  expect(screen.getByRole('region')).not.toHaveTextContent(
    /Hidden weapon|secret|rolled|damage/i,
  );
});

it('keeps the cover verdict and recorded strength change when paging an open report', () => {
  render(
    <BattleSurface.Provider value={{ panel: 'log' } as IBattleSurface}>
      <VolleyReview
        state={{ ...state, status: GameStatus.Completed }}
        events={events}
        names={{ atlas: 'Atlas', mad: 'Marauder' }}
      />
    </BattleSurface.Provider>,
  );
  const summary = screen.getByTestId('shot-summary');
  expect(summary).toHaveTextContent('Near miss');
  fireEvent.click(screen.getByRole('button', { name: 'Next Shot' }));
  expect(summary).toHaveTextContent('Stopped by cover');
  expect(summary).toHaveAccessibleDescription(/Building 40 → 35/);
  fireEvent.click(summary);
  expect(screen.getByTestId('shot-description')).toHaveTextContent(
    'Building 40 → 35',
  );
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
    'PPC missed Atlas AS7-D (rolled 4, needed 7+) From Marauder MAD-3R',
  );
  expect(pager).toHaveTextContent('Short by 3');
  expect(review.textContent!.match(/miss/gi)).toHaveLength(1);
  const attack = within(review).getByTestId('shot-description');
  expect(attack).toHaveTextContent('Atlas AS7-D');
  fireEvent.click(within(pager).getByTestId('shot-summary'));
  expect(attack).toBeVisible();
  next.focus();
  fireEvent.click(next);
  expect(pager).toHaveTextContent('2 of 2');
  expect(next).toBeDisabled();
  expect(previous).toHaveFocus();
  expect(review).toHaveTextContent(
    'AC/20 hit Marauder MAD-3R (rolled 10, needed 6+): 20 damage to Head From Atlas AS7-D',
  );
  expect(within(pager).getByText('Target destroyed')).toBeVisible();
  expect(within(pager).getByTitle('Target destroyed')).toBeVisible();
  expect(within(pager).getByTestId('shot-description')).toHaveTextContent(
    'Destroyed',
  );
  expect(within(pager).getByTestId('shot-description')).toBeVisible();
  expect(within(review).getByTestId('shot-description')).not.toBe(attack);
});
