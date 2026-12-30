import '@testing-library/jest-dom';
import { act, render, screen } from '@testing-library/react';

import type { IGameEvent } from '@/types/gameplay';
import type { FogDetail, IFogContact } from '@/types/gameplay/FogView';

import { Facing, GamePhase, GameSide } from '@/types/gameplay';
import { makeToken } from '@/utils/gameplay/__tests__/combatProjectionShared/fixtures';
import { createUnitRevealedEvent } from '@/utils/gameplay/gameEvents/unitRevealed';

import { FOUND_NOTICE_MS, FoundNotice } from '../FoundNotice';
import { createTabletopProjection } from '../HexMapDisplay/tabletopProjection';
import { TabletopLabels } from '../tabletop/TabletopLabels';
import { tabletopSideColor } from '../tabletop/TabletopLabels.headingTag';

type Contacts = Readonly<Record<string, IFogContact>>;

const contact = (
  detail: FogDetail,
  more: Partial<IFogContact> = {},
): IFogContact => ({
  detail,
  seen: true,
  turn: 2,
  lastKnown: { position: { q: 1, r: 0 }, facing: Facing.North },
  ...more,
});
const token = (unitId: string, name: string) =>
  makeToken({ unitId, name, side: GameSide.Opponent });
const TOKENS = [
  token('red-1', 'Warhammer WHM-6R'),
  token('red-2', 'Locust LCT-1V'),
  token('red-3', 'Atlas AS7-D'),
];

function show(contacts: Contacts = {}) {
  const notice = (now: Contacts, events: readonly IGameEvent[]) => (
    <FoundNotice contacts={now} events={events} tokens={TOKENS} />
  );
  const { rerender } = render(notice(contacts, []));
  return (now: Contacts, events: readonly IGameEvent[] = []) =>
    rerender(notice(now, events));
}
const notice = () => screen.queryByTestId('found-notice');

describe('the notice that the own side found a unit', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('tells each step, and names the unit only once it is identified', () => {
    const look = show();
    expect(notice()).not.toBeInTheDocument();
    look({ 'red-1': contact('contact') });
    expect(notice()).toHaveTextContent('New Contact');
    expect(notice()).not.toHaveTextContent('Warhammer');
    look({ 'red-1': contact('identified') });
    expect(notice()).toHaveTextContent('Identified: Warhammer');
    look({ 'red-1': contact('exact') });
    expect(notice()).toHaveTextContent('Fully Known: Warhammer');
  });

  it('highlights only the matching map label while the notice is visible', () => {
    const tokens = [TOKENS[0], { ...TOKENS[1], position: { q: 3, r: 0 } }];
    const projection = createTabletopProjection(
      tokens.map((t) => t.position),
      new Map(),
      0,
    );
    const map = (contacts: Contacts) => (
      <FoundNotice contacts={contacts} events={[]} tokens={tokens}>
        <svg>
          <TabletopLabels tokens={tokens} projection={projection} scale={1} />
        </svg>
      </FoundNotice>
    );
    const { rerender, container } = render(map({}));
    rerender(map({ 'red-1': contact('identified') }));
    expect(notice()?.querySelector('svg')?.style.color).toBe(
      tabletopSideColor(GameSide.Opponent),
    );
    const highlighted = () => container.querySelectorAll('[data-newly-found]');
    expect(highlighted()).toHaveLength(1);
    expect(highlighted()[0]).toHaveAttribute('data-unit-id', 'red-1');
    expect(highlighted()[0].querySelector('rect')).toHaveAttribute(
      'stroke-width',
      '3',
    );
    act(() => jest.advanceTimersByTime(FOUND_NOTICE_MS));
    expect(highlighted()).toHaveLength(0);
  });

  it('clears the find when fog lifts without remounting the battle or announcing old contacts', () => {
    const board = (contacts: Contacts | undefined) => (
      <FoundNotice contacts={contacts} events={[]} tokens={TOKENS}>
        <div data-testid="battle" />
      </FoundNotice>
    );
    const { rerender } = render(board({}));
    const original = screen.getByTestId('battle');
    const seen = { 'red-1': contact('identified') };
    rerender(board(seen));
    expect(notice()).toHaveTextContent('Warhammer');
    rerender(board(undefined));
    expect(notice()).not.toBeInTheDocument();
    expect(screen.getByTestId('battle')).toBe(original);
    rerender(board(seen));
    expect(notice()).not.toBeInTheDocument();
  });

  it('goes by itself, and is not repeated', () => {
    const look = show();
    look({ 'red-1': contact('contact') });
    act(() => jest.advanceTimersByTime(FOUND_NOTICE_MS));
    expect(notice()).not.toBeInTheDocument();
    look({ 'red-1': contact('contact', { turn: 3 }) });
    expect(notice()).not.toBeInTheDocument();
  });

  it('tells several units in one line', () => {
    const look = show();
    look({
      'red-1': contact('contact'),
      'red-2': contact('contact'),
      'red-3': contact('exact'),
    });
    expect(notice()).toHaveTextContent('Fully Known: Atlas');
    expect(notice()).toHaveTextContent('2 New Contacts');
  });

  it('says nothing of what was known before or told by the game master', () => {
    const look = show({ 'red-1': contact('identified') });
    look({
      'red-1': contact('identified', { seen: false }),
      'red-2': contact('exact', { seen: false, told: true }),
    });
    expect(notice()).not.toBeInTheDocument();
    look({ 'red-1': contact('identified') });
    expect(notice()).not.toBeInTheDocument();
  });

  it('does not take for a find what the game master tells of a unit in sight', () => {
    const shown = (detail: FogDetail) =>
      createUnitRevealedEvent('battle', 1, 2, GamePhase.Movement, {
        unitId: 'red-1',
        detail,
      });
    const look = show({ 'red-1': contact('contact') });
    look({ 'red-1': contact('identified'), 'red-2': contact('contact') }, [
      shown('identified'),
    ]);
    expect(notice()).toHaveTextContent('New Contact');
    expect(notice()).not.toHaveTextContent('Warhammer');
    // What the side finds out beyond that is its own.
    look({ 'red-1': contact('exact'), 'red-2': contact('contact') }, [
      shown('identified'),
    ]);
    expect(notice()).toHaveTextContent('Fully Known: Warhammer');
  });
});
