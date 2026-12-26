import '@testing-library/jest-dom';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';

import type { IGameEvent } from '@/types/gameplay';
import type { FogDetail, IFogContact } from '@/types/gameplay/FogView';

import { Facing, GamePhase, GameSide } from '@/types/gameplay';
import { makeToken } from '@/utils/gameplay/__tests__/combatProjectionShared/fixtures';
import { createUnitRevealedEvent } from '@/utils/gameplay/gameEvents/unitRevealed';

import { RevealNotice } from '../RevealNotice';

const token = (id: string, name: string) =>
  makeToken({ unitId: id, name, side: GameSide.Opponent });
const TOKENS = [token('red-1', 'Warhammer WHM-6R'), token('red-2', 'Contact')];

/** What the game master said, `minute` minutes into the battle. */
const reveal = (
  unitId: string,
  minute: number,
  detail: FogDetail = 'identified',
  bySight?: true,
): IGameEvent => ({
  ...createUnitRevealedEvent('battle', minute, 2, GamePhase.Movement, {
    unitId,
    detail,
    ...(bySight && { bySight }),
  }),
  id: 'battle:shown:' + minute,
  timestamp: `2026-12-26T20:0${minute}:00.000Z`,
});

const contact = (
  detail: FogDetail,
  more: Partial<IFogContact> = {},
): IFogContact => ({
  detail,
  seen: false,
  turn: 2,
  lastKnown: { position: { q: 1, r: 0 }, facing: Facing.North },
  ...more,
});

function show(
  events: readonly IGameEvent[] = [],
  {
    contacts = {
      'red-1': contact('identified'),
      'red-2': contact('identified'),
    },
    locatedUnitIds = new Set(['red-1', 'red-2']),
  }: {
    readonly contacts?: Readonly<Record<string, IFogContact>>;
    readonly locatedUnitIds?: ReadonlySet<string>;
  } = {},
) {
  const onShow = jest.fn();
  const notice = (now: readonly IGameEvent[]) => (
    <RevealNotice
      reader="battle:player"
      events={now}
      contacts={contacts}
      tokens={TOKENS}
      locatedUnitIds={locatedUnitIds}
      onShow={onShow}
    />
  );
  const { rerender } = render(notice(events));
  return {
    onShow,
    tell: (now: readonly IGameEvent[]) => rerender(notice(now)),
  };
}
const notice = () => screen.queryByTestId('reveal-notice');
const close = () =>
  fireEvent.click(screen.getByRole('button', { name: 'Close' }));

describe('the notice that the game master showed a unit', () => {
  beforeEach(() => localStorage.clear());

  it('names the unit, and shows it on the map once', () => {
    const { tell, onShow } = show();
    expect(notice()).not.toBeInTheDocument();
    tell([reveal('red-1', 1)]);
    expect(notice()).toHaveTextContent(
      'The game master shows you a unit: Warhammer',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Show on Map' }));
    expect(onShow).toHaveBeenCalledWith('red-1');
    expect(notice()).not.toBeInTheDocument();
  });

  it('gives no design away that the player was not told', () => {
    show([reveal('red-1', 1, 'contact')], {
      contacts: { 'red-1': contact('contact') },
    });
    expect(notice()).toHaveTextContent('The game master shows you a unit');
    expect(notice()).not.toHaveTextContent('Warhammer');
  });

  it('offers no way to a unit the map cannot show, as in the 3D view', () => {
    show([reveal('red-1', 1)], { locatedUnitIds: new Set() });
    expect(notice()).toHaveTextContent('Warhammer');
    expect(screen.queryByRole('button', { name: 'Show on Map' })).toBeNull();
    close();
    expect(notice()).not.toBeInTheDocument();
  });

  it('tells it of a unit in sight, and tells no find', () => {
    const contacts = { 'red-1': contact('exact', { seen: true }) };
    const { tell } = show([reveal('red-1', 1, 'identified', true)], {
      contacts,
    });
    expect(notice()).not.toBeInTheDocument();
    tell([reveal('red-1', 1, 'identified', true), reveal('red-1', 2, 'exact')]);
    expect(notice()).toHaveTextContent('Warhammer');
  });

  it('tells once, after a reload, what came while the player was away', () => {
    show([reveal('red-1', 1)]);
    close();
    cleanup();

    // Red-2 was shown while the page was gone.
    const all = [reveal('red-1', 1), reveal('red-2', 2)];
    show(all);
    expect(notice()).toHaveTextContent('Contact');
    expect(notice()).not.toHaveTextContent('of 2');
    cleanup();

    // Not answered yet: a reload does not swallow it.
    show(all);
    expect(notice()).toBeInTheDocument();
    close();
    cleanup();

    show(all);
    expect(notice()).not.toBeInTheDocument();
  });

  it('tells it again when the game master says it again', () => {
    const { tell } = show([reveal('red-1', 1)]);
    close();
    tell([reveal('red-1', 1), reveal('red-1', 5)]);
    expect(notice()).toBeInTheDocument();
    close();
    // Gone back to before the second time, and told once more.
    tell([reveal('red-1', 1), reveal('red-1', 7)]);
    expect(notice()).toBeInTheDocument();
  });

  it('queues repeated reveals even in the same millisecond and survives a reload', () => {
    const first = reveal('red-1', 1);
    const both = [first, { ...first, id: 'battle:shown:2', sequence: 2 }];
    show(both);
    expect(notice()).toHaveTextContent('1 of 2');
    close();
    cleanup();
    show(both);
    expect(notice()).toHaveTextContent('Warhammer');
    close();
    expect(notice()).toBeNull();
  });

  it('follows an answer in another tab without dismissing the next reveal', () => {
    const events = [reveal('red-1', 1), reveal('red-2', 2)];
    show(events);
    close();
    const key = localStorage.key(0)!;
    const newValue = localStorage.getItem(key);
    cleanup();
    localStorage.clear();
    show(events);
    expect(notice()).toHaveTextContent('Warhammer');
    localStorage.setItem(key, newValue!);
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key, newValue }));
    });
    expect(notice()).toHaveTextContent('Contact');
    close();
    cleanup();
    show(events);
    expect(notice()).toBeNull();
  });

  it('goes through several units one by one', () => {
    const { tell, onShow } = show();
    tell([reveal('red-1', 1), reveal('red-2', 2)]);
    expect(notice()).toHaveTextContent('1 of 2');
    close();
    expect(notice()).not.toHaveTextContent('of 2');
    fireEvent.click(screen.getByRole('button', { name: 'Show on Map' }));
    expect(onShow.mock.calls).toEqual([['red-2']]);
    expect(notice()).not.toBeInTheDocument();
  });
});
