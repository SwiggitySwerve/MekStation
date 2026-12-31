import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';

import { NetworkedGameSurface } from '@/components/multiplayer/NetworkedGameSurface';
import {
  open,
  playerId,
  opponentId,
} from '@/lib/campaign/battle/__tests__/campaignBattleFixture';
import {
  resolveCampaignAction,
  saveCampaignBattle,
  recoverCampaignBattle,
} from '@/lib/campaign/battle/campaignBattle';
import { toServerIntent } from '@/lib/multiplayer/gameIntentMap';
import { useGameplayStore } from '@/stores/useGameplayStore';
import { useTacticalSettingsStore } from '@/stores/useTacticalSettingsStore';
import {
  GamePhase,
  GameSide,
  GameEventType,
  MovementType,
} from '@/types/gameplay';
import { pendingInitiativeWinner } from '@/utils/gameplay/turnSequence';

import { SoloBattleBoard } from '../../soloBattle/SoloBattleBoard';
import { size, reach, solo, hosted } from './sharedBattle.test-helpers';

jest.mock('next/router', () => ({ useRouter: () => ({ push: jest.fn() }) }));
const original = { width: window.innerWidth, height: window.innerHeight };
// These tests press each step themselves.
beforeEach(() => useTacticalSettingsStore.getState().setAutomaticSteps(false));
afterEach(() => useTacticalSettingsStore.getState().resetToDefaults());

beforeEach(() => size(390, 844));
afterEach(() => size(original.width, original.height));

function phoneEquipment() {
  fireEvent.click(screen.getByTestId('compact-menu'));
  fireEvent.click(screen.getByTestId('battle-equipment'));
  expect(screen.getByTestId('compact-panel')).toHaveAttribute(
    'data-battle-panel',
    'equipment',
  );
}
/** The torso comes first at every size. */
function lockTorso() {
  expect(screen.queryByTestId('attack-weapon-palette')).toBeNull();
  expect(screen.getByTestId('attack-twist-control')).toBeVisible();
  fireEvent.click(screen.getByTestId('lock-facing'));
  expect(screen.queryByTestId('attack-twist-control')).toBeNull();
}
function aim() {
  lockTorso();
  expect(screen.queryByTestId('compact-targets')).toBeNull();
  expect(screen.getByTestId('target-list-toggle')).toHaveTextContent(
    /\d+\+ \d+%/,
  );
  expect(screen.queryByTestId(/compact-target-odds-/)).toBeNull();
  expect(screen.getByTestId('eligible-target-' + opponentId)).toBeVisible();
  fireEvent.click(screen.getByTestId('target-list-toggle'));
  // Every weapon that reaches the picked enemy is ordered with it.
  fireEvent.click(
    within(screen.getByTestId('compact-targets')).getByRole('button', {
      name: /^Locust,/,
    }),
  );
  expect(screen.queryByTestId('target-list-toggle')).toBeNull();
  expect(screen.queryByTestId('eligible-target-' + opponentId)).toBeNull();
  expect(screen.getByTestId('compact-shot-modifiers')).not.toBeVisible();
  fireEvent.click(screen.getByTestId('shot-details'));
  expect(screen.getByTestId('compact-shot-modifiers')).toBeVisible();
  fireEvent.click(screen.getByTestId('compact-panel-close'));
  const fire = screen.getByTestId('volley-fire-button');
  expect(fire).toBeEnabled();
  const count = Number(fire.textContent);
  expect(count).toBeGreaterThan(0);
  return count;
}
function openSeatDetails(label: 'Campaign' | 'Match Details') {
  fireEvent.click(screen.getByTestId('compact-menu'));
  fireEvent.click(screen.getByRole('button', { name: label }));
  const details = screen.getByTestId('compact-panel');
  expect(details).toHaveAttribute('data-battle-panel', 'details');
  return within(details);
}

it.each([390, 1440])(
  'labels hosted movement and offers one way to stay at %i px',
  (width) => {
    size(width, 844);
    const phone = width === 390;
    const peer = hosted(reach(GamePhase.Movement));
    render(<NetworkedGameSurface {...peer} />);
    const pass = () =>
      screen.queryByRole('button', { name: 'Pass Activation' });
    // A phone opens the speeds; a wide board only says the step aloud.
    const orders = screen.getByTestId(
      phone ? 'compact-orders' : 'movement-step',
    );
    // The pad is there at once: nobody has to find it.
    for (const name of [
      'Step forward',
      'Step backward',
      'Turn left',
      'Turn right',
    ])
      expect(screen.getByRole('button', { name })).toBeVisible();
    expect(orders).toHaveTextContent(/Plot or stay/);
    expect(orders).toHaveAttribute('data-move-step', 'plot-or-stay');
    if (phone) {
      expect(orders).toHaveAccessibleName(/Plot or stay/);
      expect(orders).toHaveTextContent(/Move or Hold$/);
      expect(
        orders.querySelector('[data-icon-name="chevrons-right"]'),
      ).toBeVisible();
      expect(orders).toHaveClass('primaryOrder');
      expect(screen.getByTestId('compact-system-orders')).not.toBeVisible();
      phoneEquipment();
    }
    expect(screen.getByRole('button', { name: 'Shut Down' })).toBeEnabled();
    if (phone) fireEvent.click(screen.getByTestId('compact-menu'));
    expect(pass()).toBeNull();
    const closed = () =>
      screen.queryByTestId('compact-hold')?.querySelector('button');
    if (phone) expect(closed()).toBeUndefined();
    else {
      expect(screen.queryByTestId('compact-orders')).toBeNull();
      expect(closed()).toBeVisible();
      expect(closed()).toHaveAttribute(
        'title',
        expect.stringMatching(/^Hold Position · \S/),
      );
    }
    if (phone) {
      fireEvent.click(orders);
      // The same Hold as on a wide board, once the orders are open.
      expect(closed()).toBeVisible();
      expect(orders).not.toHaveClass('primaryOrder');
      // The quick tools hold Hold, so this button only names Move.
      expect(orders).toHaveTextContent(/Move$/);
      // The pad stood here first. It makes room for the tools and comes back.
      const pad = screen.getByTestId('facing-picker-trigger');
      expect(pad).toHaveAttribute('aria-expanded', 'false');
      fireEvent.click(pad);
      expect(pad).toHaveAttribute('aria-expanded', 'true');
      expect(orders).toHaveTextContent(/Move or Hold$/);
      fireEvent.click(orders);
      expect(pad).toHaveAttribute('aria-expanded', 'false');
    }
    // Passing would leave the same unit behind, so only Hold is offered.
    expect(pass()).toBeNull();
    const hold = screen.getByRole('button', {
      name: 'Hold Position (lock in as Stationary)',
    });
    expect(screen.getByTestId('compact-hold')).toContainElement(hold);
    // Staying means one thing for this unit, so no words stand at the button.
    expect(screen.queryByText(/End Move Here|^Lands$|^Stays Up$/)).toBeNull();
    // Neutral until it is chosen: only Move has the colour of the next step.
    expect(hold).toHaveAttribute('data-lock-tone', 'secondary');
    expect(hold).toHaveClass('text-tactical-text-strong');
    expect(hold).not.toHaveClass('text-tactical-primary');
    expect(peer.onSendGameIntent).not.toHaveBeenCalled();
    fireEvent.click(hold);
    expect(peer.onSendGameIntent).toHaveBeenCalledTimes(1);
    expect(
      toServerIntent(peer.onSendGameIntent.mock.calls[0][0]),
    ).toMatchObject({
      kind: 'Move',
      unitId: playerId,
      movementType: MovementType.Stationary,
    });
  },
);

const battlePanel = () =>
  screen.getByTestId('compact-panel').getAttribute('data-battle-panel');

it.each([390, 1440])('folds the pad onto its own centre at %i px', (width) => {
  size(width, 844);
  render(<NetworkedGameSurface {...hosted(reach(GamePhase.Movement))} />);
  const corner = screen.getByTestId('order-corner');
  const pad = screen.getByTestId('facing-picker-overlay');
  const centre = screen.getByTestId('facing-picker-trigger');
  const slot = pad.closest('[data-map-fit-inset]');
  expect(corner).toHaveAttribute('data-settled');
  expect(slot).toHaveAttribute('data-pad');
  fireEvent.click(centre);
  expect(centre).toHaveAttribute('aria-expanded', 'false');
  expect(within(pad).getAllByRole('button')).toEqual([centre]);
  expect(corner).toHaveAttribute('data-pad');
  expect(slot).toHaveAttribute('data-pad');
  expect(centre).toHaveClass('col-start-2', 'row-start-2');
  expect(pad).toHaveClass('grid-rows-[repeat(3,44px)]', 'pointer-events-none');
  if (width === 390) {
    fireEvent.click(screen.getByTestId('compact-orders'));
    expect(slot).not.toHaveAttribute('data-pad');
    expect(pad).not.toHaveClass('grid-rows-[repeat(3,44px)]');
  }
  fireEvent.click(centre);
  expect(slot).toHaveAttribute('data-pad');
  expect(centre).toHaveAttribute('aria-expanded', 'true');
});

describe.each([390, 1440])('taking back a drafted order at %i px', (width) => {
  const undo = () => screen.queryByRole('button', { name: 'Undo last step' });
  const hexes = () => screen.queryAllByTestId(/^waypoint-marker-/).length;
  const hullDown = () =>
    screen.getByTestId('posture-action-HULL_DOWN').getAttribute('aria-pressed');
  const start = () => {
    size(width, 844);
    const peer = hosted(reach(GamePhase.Movement));
    render(<NetworkedGameSurface {...peer} />);
    const { q, r } = peer.mirrorSession.currentState.units[playerId].position;
    return { peer, hex: (n: number) => `hex-${q}-${r - n}` };
  };

  it('takes the last posture first, then each hex, and is gone with the draft', () => {
    const { peer, hex } = start();
    expect(undo()).toBeNull();
    fireEvent.click(screen.getByTestId(hex(1)));
    fireEvent.click(screen.getByTestId(hex(2)));
    if (width === 390) fireEvent.click(screen.getByTestId('compact-orders'));
    expect(hexes()).toBe(2);
    expect(hullDown()).toBe('false');
    fireEvent.click(screen.getByTestId('posture-action-HULL_DOWN'));
    expect(hexes()).toBe(2);
    expect(hullDown()).toBe('true');

    expect(undo()).toBe(screen.getByTestId('undo-step'));
    expect(undo()).toBeVisible();
    // A picture without words, away from the pad that made the draft.
    expect(undo()).toHaveTextContent(/^$/);
    expect(undo()).toHaveAttribute('title', 'Undo last step');
    expect(screen.getByTestId('facing-picker-overlay')).not.toContainElement(
      undo(),
    );
    fireEvent.click(undo()!);
    expect(hexes()).toBe(2);
    expect(hullDown()).toBe('false');
    fireEvent.click(undo()!);
    expect(hexes()).toBe(1);
    fireEvent.click(undo()!);
    expect(hexes()).toBe(0);
    expect(undo()).toBeNull();
    expect(peer.onSendGameIntent).not.toHaveBeenCalled();
  });

  it('takes back a hex drafted after a posture before that posture', () => {
    const { hex } = start();
    fireEvent.click(screen.getByTestId(hex(1)));
    if (width === 390) fireEvent.click(screen.getByTestId('compact-orders'));
    fireEvent.click(screen.getByTestId('posture-action-HULL_DOWN'));
    fireEvent.click(screen.getByTestId(hex(2)));
    const drafted = () => [hexes(), hullDown()];
    expect(drafted()).toEqual([2, 'true']);
    fireEvent.click(undo()!);
    expect(drafted()).toEqual([1, 'true']);
    fireEvent.click(undo()!);
    expect(drafted()).toEqual([1, 'false']);
    fireEvent.click(undo()!);
    expect(drafted()).toEqual([0, 'false']);
    expect(undo()).toBeNull();
  });

  it('leaves out a posture its own button took back', () => {
    const { hex } = start();
    fireEvent.click(screen.getByTestId(hex(1)));
    if (width === 390) fireEvent.click(screen.getByTestId('compact-orders'));
    const posture = () => screen.getByTestId('posture-action-HULL_DOWN');
    fireEvent.click(posture());
    expect(hullDown()).toBe('true');
    fireEvent.click(posture());
    expect(hullDown()).toBe('false');
    expect(hexes()).toBe(1);
    fireEvent.click(undo()!);
    expect(hexes()).toBe(0);
    expect(undo()).toBeNull();
  });

  it('takes back a turn in place', () => {
    const { peer } = start();
    const facing = () =>
      screen.getByTestId('facing-picker-trigger').getAttribute('aria-label');
    const before = facing();
    fireEvent.click(screen.getByRole('button', { name: 'Turn right' }));
    expect(facing()).not.toBe(before);
    fireEvent.click(undo()!);
    expect(facing()).toBe(before);
    expect(undo()).toBeNull();
    expect(peer.onSendGameIntent).not.toHaveBeenCalled();
  });
});

it.each([390, 1440])(
  'says why an order cannot go with a route, never as words on a button, at %i px',
  (width) => {
    size(width, 844);
    const peer = hosted(reach(GamePhase.Movement));
    const state = peer.mirrorSession.currentState;
    const down = { ...state.units[playerId], hullDown: true };
    render(
      <NetworkedGameSurface
        {...peer}
        mirrorSession={{
          ...peer.mirrorSession,
          currentState: {
            ...state,
            units: { ...state.units, [playerId]: down },
          },
        }}
      />,
    );
    const { q, r } = down.position;
    fireEvent.click(screen.getByTestId(`hex-${q}-${r - 1}`));
    if (width === 390) fireEvent.click(screen.getByTestId('compact-orders'));
    const order = () => screen.getByTestId('posture-action-GO_PRONE');
    expect(screen.queryByTestId('order-refused')).toBeNull();
    fireEvent.click(order());

    const why =
      /A hull-down unit goes prone in its own hex\. Remove the route or the order\./;
    expect(order()).toHaveTextContent(/^$/);
    expect(order()).toHaveAttribute('title', expect.stringMatching(why));
    expect(order()).toHaveAccessibleName(why);
    expect(within(order()).getByTestId('order-refused')).toBeVisible();
    // The step of the move says the same with the orders closed.
    if (width === 390) {
      const opener = screen.getByTestId('compact-orders');
      expect(opener).toHaveAttribute('title', expect.stringMatching(why));
      expect(opener).toHaveAccessibleName(why);
      expect(within(opener).getByText(why).closest('.sr-only')).not.toBeNull();
      expect(within(opener).getByTestId('order-refused')).toBeVisible();
    } else expect(screen.getByTestId('movement-step')).toHaveTextContent(why);

    fireEvent.click(order());
    expect(screen.queryByTestId('order-refused')).toBeNull();
  },
);

it('keeps speeds and postures on a wide board from the first hex to Lock In', async () => {
  size(1440, 900);
  const peer = hosted(reach(GamePhase.Movement));
  render(<NetworkedGameSurface {...peer} />);
  const { q, r } = peer.mirrorSession.currentState.units[playerId].position;
  const posture = () => screen.getByTestId('posture-action-HULL_DOWN');
  const walk = () => screen.getByTestId('budget-option-walk');
  const step = () =>
    screen.getByTestId('movement-step').getAttribute('data-move-step');
  const stands = () => {
    expect(screen.queryByTestId('compact-orders')).toBeNull();
    expect(battlePanel()).toBe('orders');
    expect(posture()).toBeVisible();
    // They are no opened panel: nothing else on the board gives way.
    expect(screen.getByTestId('desktop-battle')).not.toHaveAttribute(
      'data-panel',
    );
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(battlePanel()).toBe('orders');
    expect(posture()).toBeVisible();
  };
  expect(step()).toBe('plot-or-stay');
  stands();
  fireEvent.click(screen.getByTestId('hex-' + q + '-' + (r - 1)));
  expect(step()).toBe('choose-mode');
  stands();
  expect(walk()).toBeVisible();
  fireEvent.click(walk());
  expect(step()).toBe('lock-in');
  stands();
  expect(walk()).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByTestId('movement-step')).toHaveTextContent(
    /Edit route and facing/,
  );

  // Only the opened panel owns the controls relationship and scroll target.
  const before = [posture(), walk()];
  const openers = [
    ['compact-map', 'map'],
    ['compact-menu', 'menu'],
    ['compact-unit', 'unit'],
  ] as const;
  for (const [opener, name] of openers)
    for (const close of ['Escape', 'opener']) {
      fireEvent.click(screen.getByTestId(opener));
      expect(battlePanel()).toBe(name);
      expect(document.querySelectorAll('#compact-battle-panel')).toHaveLength(
        1,
      );
      expect(posture()).toBe(before[0]);
      expect(walk()).toBe(before[1]);
      expect(posture()).toBeVisible();
      expect(walk()).toBeVisible();
      expect(walk().closest('[data-battle-panel]')).toBeNull();
      // The commit stands outside the panel and stays.
      expect(screen.getByTestId('movement-lock-in-btn')).toBeVisible();
      if (close === 'Escape') fireEvent.keyDown(window, { key: 'Escape' });
      else fireEvent.click(screen.getByTestId(opener));
      expect(battlePanel()).toBe('orders');
      expect(posture()).toBeVisible();
      expect(walk()).toHaveAttribute('aria-pressed', 'true');
    }
  expect(peer.onSendGameIntent).not.toHaveBeenCalled();
});

it('gives the speeds back to their button once a wide board becomes a phone', () => {
  size(1440, 900);
  render(<NetworkedGameSurface {...hosted(reach(GamePhase.Movement))} />);
  expect(battlePanel()).toBe('orders');
  size(390, 844);
  act(() => {
    window.dispatchEvent(new Event('resize'));
  });
  expect(battlePanel()).toBeNull();
  expect(screen.getByTestId('posture-action-HULL_DOWN')).not.toBeVisible();
  fireEvent.click(screen.getByTestId('compact-orders'));
  expect(screen.getByTestId('posture-action-HULL_DOWN')).toBeVisible();
  fireEvent.keyDown(window, { key: 'Escape' });
  expect(battlePanel()).toBeNull();
});

it.each([390, 1440])(
  'opens the movement key and the map key from the View tools at %i px',
  async (width) => {
    size(width, 844);
    render(<NetworkedGameSurface {...hosted(reach(GamePhase.Movement))} />);
    await act(async () => {});
    const key = () => screen.queryByRole('button', { name: 'Map Key' });
    // Neither lies over the board or among the movement tools.
    expect(key()).toBeNull();
    expect(screen.queryByTestId('mp-legend')).toBeNull();
    if (width === 390) fireEvent.click(screen.getByTestId('compact-menu'));
    fireEvent.click(screen.getByTestId('compact-map'));
    await act(async () => {});
    const panel = screen.getByTestId('compact-panel');
    expect(panel).toHaveAttribute('data-map-section', 'View');
    expect(panel).toContainElement(key());
    expect(key()).toBeVisible();
    if (key()!.getAttribute('aria-expanded') === 'false')
      fireEvent.click(key()!);
    expect(panel).toContainElement(screen.getByTestId('mp-legend'));
    const body = screen
      .getByTestId('mp-legend')
      .closest('[data-battle-scroll]')!;
    expect(body.previousElementSibling).toHaveAttribute('data-wheel-rim');
    expect(screen.getByTestId('mp-legend-walk')).toBeVisible();
    expect(screen.getByTestId('mp-legend-walk')).toHaveTextContent(/Walk \d/);
    // The other sections of the same tool have their own contents.
    fireEvent.click(screen.getByTestId('compact-terrain'));
    expect(key()).toBeNull();
    expect(screen.queryByTestId('mp-legend')).toBeNull();
  },
);

it('sends Hold, not Pass, from the row of a wide board', () => {
  size(1440, 900);
  const peer = hosted(reach(GamePhase.Movement));
  render(<NetworkedGameSurface {...peer} />);
  fireEvent.click(
    within(screen.getByTestId('compact-hold')).getByRole('button'),
  );
  expect(peer.onSendGameIntent).toHaveBeenCalledTimes(1);
  expect(toServerIntent(peer.onSendGameIntent.mock.calls[0][0])).toMatchObject({
    kind: 'Move',
    unitId: playerId,
    movementType: MovementType.Stationary,
  });
});

it('offers a stuck unit only Pass and says why', () => {
  const battle = reach(GamePhase.Movement);
  const { session } = battle;
  const units = {
    ...session.currentState.units,
    [playerId]: { ...session.currentState.units[playerId], isStuck: true },
  };
  const currentState = { ...session.currentState, units };
  const peer = hosted({ ...battle, session: { ...session, currentState } });
  render(<NetworkedGameSurface {...peer} />);
  const orders = screen.getByTestId('compact-orders');
  expect(orders).toHaveTextContent(/Move or Pass$/);
  fireEvent.click(orders);
  expect(screen.getByText('Cannot Move')).toBeVisible();
  expect(screen.queryByRole('button', { name: /^Hold Position/ })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Pass Activation' }));
  expect(peer.onSendGameIntent).toHaveBeenCalledTimes(1);
});

it.each([390, 1440])(
  'explains movement marks only on request in Map Key at %i px',
  async (width) => {
    size(width, 844);
    render(<NetworkedGameSurface {...hosted(reach(GamePhase.Movement))} />);
    await act(async () => {});
    expect(screen.queryByTestId('map-mark-key')).toBeNull();
    if (width === 390) fireEvent.click(screen.getByTestId('compact-menu'));
    fireEvent.click(screen.getByTestId('compact-map'));
    const key = screen.getByRole('button', { name: 'Map Key' });
    expect(key).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByTestId('map-mark-key')).toBeNull();
    fireEvent.click(key);
    await act(async () => {});
    const words = within(screen.getByRole('list', { name: 'Map Marks' }))
      .getAllByRole('listitem')
      .map((item) => item.textContent?.trim());
    const lowest = Math.min(
      ...screen
        .getAllByTestId('movement-band-mark')
        .map((mark) => Number(mark.dataset.evasion)),
    );
    expect(words).toEqual([`+${lowest} You Are Harder to Hit`]);
    // Each gait is named once, with its map mark and MP.
    const body = within(screen.getByRole('group', { name: 'Map Key' }));
    expect(body.getByTestId('mp-legend-walk')).toHaveTextContent(
      /^W Walk \d+$/,
    );
    expect(body.getByTestId('mp-legend-run')).toHaveTextContent(/^R Run \d+$/);
    expect(body.getAllByText(/Walk \d|^Walk$/)).toHaveLength(1);
    fireEvent.click(key);
    expect(screen.queryByTestId('map-mark-key')).toBeNull();
  },
);

it('explains no mark while the map shows none', async () => {
  render(
    <NetworkedGameSurface
      {...hosted(reach(GamePhase.WeaponAttack, opponentId))}
    />,
  );
  await act(async () => {});
  expect(screen.queryByTestId('map-mark-key')).toBeNull();
});

it('announces whose turn it is and keeps the phase action unavailable while waiting', () => {
  const peer = hosted(reach(GamePhase.WeaponAttack, opponentId));
  render(<NetworkedGameSurface {...peer} />);
  const waiting = screen.getByTestId('sp-advance-phase-button');
  expect(waiting.closest('[data-battle-window="round"]')).not.toBeNull();
  expect(screen.getByTestId('compact-pending')).toHaveAccessibleName(
    /^1 left to act\. Show Locust/,
  );
  expect(waiting).toBeDisabled();
  expect(waiting).toHaveAccessibleName('Waiting for opponent');
  expect(within(waiting).getByText('Opponent’s Turn')).toHaveClass(
    'opponentTurn',
  );
  expect(waiting.closest('[role="status"]')).toHaveTextContent(
    'Opponent’s Turn',
  );
  fireEvent.click(waiting);
  expect(peer.onSendGameIntent).not.toHaveBeenCalled();
});

it('names the one player it waits for, and follows a seat move', () => {
  const seat = (side: string, id: string, displayName: string) => ({
    slotId: `${side.toLowerCase()}-1`,
    side,
    seatNumber: 1,
    occupant: { playerId: id, displayName },
    kind: 'human' as const,
    ready: true,
  });
  const peer = hosted(reach(GamePhase.WeaponAttack, opponentId));
  const board = (rival: string) => (
    <NetworkedGameSurface
      {...peer}
      seats={[seat('Alpha', 'seat', 'Dana'), seat('Bravo', 'pid_2', rival)]}
    />
  );
  const { rerender } = render(board('Cal'));
  const waiting = () => screen.getByTestId('sp-advance-phase-button');
  expect(waiting()).toHaveTextContent('Cal’s Turn');
  expect(waiting()).toHaveAccessibleName('Waiting for Cal');
  rerender(board('Eve'));
  expect(waiting()).toHaveTextContent('Eve’s Turn');
  // Cut as one text, so no gap opens before the word it belongs to. The style
  // sheet hides one part on a narrow board and the other on a wide one.
  const without = (part: string) => {
    const copy = waiting().cloneNode(true) as HTMLElement;
    copy.querySelectorAll(part).forEach((node) => node.remove());
    return copy.textContent;
  };
  rerender(board('Alexandria Featherstonehaugh'));
  expect(without('.wideName')).toBe('Alexandria’s Turn');
  expect(without('.narrowCut')).toBe('Alexandria Featherstonehaugh’s Turn');
  expect(waiting()).toHaveAccessibleName(
    'Waiting for Alexandria Featherstonehaugh',
  );
  rerender(board(''));
  expect(waiting()).toHaveTextContent('Bravo’s Turn');
  expect(waiting()).toHaveAccessibleName('Waiting for Bravo');
  expect(waiting()).toHaveAttribute('title', 'Waiting for Bravo');
});

it('keeps campaign decisions in the details panel and cancels without giving the AI control', () => {
  const props = solo(reach(GamePhase.Movement));
  const view = render(<SoloBattleBoard {...props} />);
  const details = openSeatDetails('Campaign');
  for (const [name, confirm] of [
    ['Finish with AI', 'Confirm Finish with AI'],
    ['Concede Battle', 'Confirm Concede'],
  ]) {
    const trigger = details.getByRole('button', { name });
    expect(trigger).not.toHaveAttribute('data-danger-confirm');
    fireEvent.click(trigger);
    const review = details.getByRole('group', { name: name + '?' });
    expect(screen.queryByRole('dialog')).toBeNull();
    const cancel = within(review).getByRole('button', { name: 'Cancel' });
    expect(cancel).not.toHaveAttribute('data-danger-confirm');
    expect(
      within(review).getByRole('button', { name: confirm }),
    ).toHaveAttribute('data-danger-confirm');
    expect(cancel).toHaveFocus();
    fireEvent.keyDown(cancel, { key: 'Escape' });
    expect(trigger).toHaveFocus();
    expect(review).not.toBeInTheDocument();
  }
  expect(props.onSimulate).not.toHaveBeenCalled();
  expect(props.onAction).not.toHaveBeenCalled();
  fireEvent.click(details.getByRole('button', { name: 'Finish with AI' }));
  view.rerender(<SoloBattleBoard {...props} busy />);
  expect(
    screen.queryByRole('button', { name: 'Confirm Finish with AI' }),
  ).toBeNull();
  view.rerender(<SoloBattleBoard {...props} />);
  expect(
    screen.queryByRole('button', { name: 'Confirm Finish with AI' }),
  ).toBeNull();
  fireEvent.click(details.getByRole('button', { name: 'Concede Battle' }));
  fireEvent.click(details.getByRole('button', { name: 'Confirm Concede' }));
  expect(props.onAction).toHaveBeenCalledTimes(1);
  expect(props.onAction).toHaveBeenCalledWith(
    expect.objectContaining({ kind: 'Concede' }),
  );
});

it('reviews hosted Eject and Concede beside the sender, never over the map', () => {
  size(1440, 900);
  const props = hosted(reach(GamePhase.Movement));
  render(<NetworkedGameSurface {...props} />);
  const details = openSeatDetails('Match Details');
  const concede = details.getByTestId('concede-button');
  fireEvent.click(concede);
  const review = details.getByRole('group', { name: 'Concede Match?' });
  expect(
    within(review).getByRole('button', { name: 'Concede Match' }),
  ).toHaveAttribute('data-danger-confirm');
  // The move underneath stays open to the player.
  expect(screen.getByRole('button', { name: /^Hold Position/ })).toBeEnabled();
  expect(screen.getByRole('button', { name: 'Step forward' })).toBeVisible();
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(within(review).getByTestId('concede-button-cancel')).toHaveFocus();
  fireEvent.click(details.getByTestId('concede-button-cancel'));
  expect(concede).toHaveFocus();
  expect(props.onSendGameIntent).not.toHaveBeenCalled();
  fireEvent.click(details.getByTestId('eject-button'));
  expect(details.getByRole('group', { name: /^Eject .+\?$/ })).toContainElement(
    details.getByTestId('eject-button-confirm'),
  );
  fireEvent.click(details.getByTestId('eject-button-confirm'));
  expect(props.onSendGameIntent).toHaveBeenCalledTimes(1);
  expect(screen.queryByTestId('eject-button-confirm')).toBeNull();
});

const NEW_UNIT = {
  pilotWounds: 0,
  heat: 0,
  armor: {},
  structure: {},
  ammo: {},
};

it.each([
  ['a pilot named in the lobby', 'Natasha Kerensky', false, 'Natasha Kerensky'],
  // An id that stands in for a missing name, and a campaign's pilot id.
  ['a unit sent without a pilot', 'player-1-pilot', false, 'Unknown Pilot'],
  ['a pilot of a campaign', 'pilot-7f3a', true, 'Unknown Pilot'],
])('heads the hosted record sheet of %s', (_, pilotRef, campaign, expected) => {
  const props = hosted(reach(GamePhase.Movement));
  const units = props.mirrorSession.units.map((unit) => ({
    ...unit,
    pilotRef,
    campaignCondition: campaign ? NEW_UNIT : undefined,
  }));
  render(
    <NetworkedGameSurface
      {...props}
      mirrorSession={{ ...props.mirrorSession, units }}
    />,
  );
  fireEvent.click(screen.getByTestId('unit-token-' + playerId));
  expect(screen.getByRole('tab', { name: 'Armor' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  expect(screen.getByTestId('pilot-name')).not.toBeVisible();
  fireEvent.click(screen.getByRole('tab', { name: 'Details' }));
  expect(screen.getByTestId('pilot-name')).toBeVisible();
  expect(screen.getByTestId('record-sheet')).toHaveTextContent(expected);
});

it('uses the live wheel for the solo player and saves only the explicitly fired volley', () => {
  const battle = reach(GamePhase.WeaponAttack);
  const props = solo(battle);
  const originalStore = useGameplayStore.getState();
  render(<SoloBattleBoard {...props} />);
  expect(screen.getByTestId('compact-battle')).toBeVisible();
  const count = aim();
  expect(props.onAction).not.toHaveBeenCalled();
  fireEvent.click(screen.getByTestId('volley-fire-button'));
  expect(props.onAction).toHaveBeenCalledTimes(1);
  const [order] = props.onAction.mock.calls[0];
  expect(order).toMatchObject({
    kind: 'Attack',
    attackerId: playerId,
    targetId: opponentId,
    weaponIds: Array(count).fill(expect.any(String)),
  });
  expect(useGameplayStore.getState()).toBe(originalStore);
  const accepted = resolveCampaignAction(battle, order, GameSide.Player);
  expect(
    accepted.session.events
      .slice(battle.session.events.length)
      .some((e) => e.type === GameEventType.AttackLocked),
  ).toBe(true);
  const saved = saveCampaignBattle(accepted);
  expect(
    saveCampaignBattle(
      recoverCampaignBattle(JSON.parse(JSON.stringify(saved))),
    ),
  ).toEqual(saved);
});
it('keeps the weapon menu and its orders after a wide screen with a chosen target becomes a phone', () => {
  size(1380, 860);
  render(<SoloBattleBoard {...solo(reach(GamePhase.WeaponAttack))} />);
  lockTorso();
  fireEvent.click(screen.getByTestId('target-list-toggle'));
  fireEvent.click(
    within(screen.getByTestId('compact-targets')).getByRole('button', {
      name: /^Locust,/,
    }),
  );
  size(390, 844);
  act(() => {
    window.dispatchEvent(new Event('resize'));
  });
  expect(screen.getByTestId('compact-round-bar')).toBeVisible();
  expect(screen.queryByTestId('lock-facing')).toBeNull();
  expect(screen.getByTestId('weapon-types')).toBeVisible();
  const fire = screen.getByTestId('volley-fire-button');
  const orders = fire.textContent;
  // Going back lets go of the target, never of the facing already in use.
  fireEvent.click(screen.getByTestId('attack-focused-target'));
  expect(screen.queryByTestId('lock-facing')).toBeNull();
  expect(screen.getByTestId('compact-targets')).toBeVisible();
  expect(fire.textContent).toBe(orders);
  expect(fire).toBeEnabled();
});
it('closes history and tools at a server pause, restoring the menu and draft on resume', () => {
  size(1380, 860);
  const props = hosted(reach(GamePhase.Movement));
  const pause = {
    ...props,
    status: 'paused' as const,
    pausedInfo: {
      reason: 'peer-pending' as const,
      pendingSlots: ['bravo-1'],
      graceRemainingMs: 30_000,
      pendingExpiresAtMs: null,
    },
  };
  const view = render(<NetworkedGameSurface {...props} />);
  const log = () => screen.getByTestId('event-log-toggle');
  const menu = () => screen.getByTestId('compact-menu');
  const { q, r } = props.mirrorSession.currentState.units[playerId].position;
  fireEvent.click(screen.getByTestId('hex-' + q + '-' + (r - 1)));
  fireEvent.click(screen.getByTestId('budget-option-walk'));
  for (const open of [log, menu]) {
    fireEvent.click(menu());
    if (open === log) fireEvent.click(log());
    expect(open()).toHaveAttribute('aria-expanded', 'true');
    view.rerender(<NetworkedGameSurface {...pause} />);
    expect(screen.queryByTestId('event-log-drawer')).toBeNull();
    expect(menu()).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByTestId('match-pause-overlay')).toHaveFocus();
    view.rerender(<NetworkedGameSurface {...props} />);
    expect(menu()).toHaveFocus();
    expect(screen.getByTestId('budget-option-walk')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(props.onSendGameIntent).not.toHaveBeenCalled();
  }
});

it.each([390, 1380])(
  'retains the route and mode through refusal and disables Lock In during recovery at %i px',
  (width) => {
    size(width, 844);
    const battle = reach(GamePhase.Movement);
    const props = hosted(battle);
    const { q, r } = battle.session.currentState.units[playerId].position;
    const view = render(<NetworkedGameSurface {...props} />);
    fireEvent.click(screen.getByTestId('hex-' + q + '-' + (r - 1)));
    if (width === 390) fireEvent.click(screen.getByTestId('compact-orders'));
    fireEvent.click(screen.getByTestId('budget-option-walk'));
    const lock = () => screen.getByTestId('movement-lock-in-btn');
    expect(lock()).toBeEnabled();
    fireEvent.click(lock());
    expect(props.onSendGameIntent).toHaveBeenCalledTimes(1);
    const order = toServerIntent(props.onSendGameIntent.mock.calls[0][0]);
    expect(order).toMatchObject({
      kind: 'Move',
      unitId: playerId,
      path: [
        { q, r },
        { q, r: r - 1 },
      ],
      movementType: MovementType.Walk,
    });
    view.rerender(<NetworkedGameSurface {...props} status="connecting" />);
    expect(screen.getByTestId('budget-option-walk')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByTestId('waypoint-route-total')).toHaveAttribute(
      'data-route-total-mode',
      'walk',
    );
    expect(lock()).toBeDisabled();
    fireEvent.click(lock());
    view.rerender(
      <NetworkedGameSurface
        {...props}
        intentError={{ code: 'refused', reason: 'Check path' }}
      />,
    );
    expect(lock()).toBeEnabled();
    expect(screen.getByTestId('budget-option-walk')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(props.onSendGameIntent).toHaveBeenCalledTimes(1);
  },
);

it('retains a priced shot while the campaign is busy, then clears it for the next activation', () => {
  const battle = reach(GamePhase.WeaponAttack);
  const props = solo(battle);
  const view = render(<SoloBattleBoard {...props} />);
  const count = aim();
  view.rerender(<SoloBattleBoard {...props} busy />);
  const fire = screen.getByTestId('volley-fire-button');
  expect(fire).toBeVisible();
  expect(fire).toHaveTextContent(String(count));
  expect(fire).toBeDisabled();
  expect(fire).toHaveAccessibleDescription(/Waiting for the campaign/);
  fireEvent.click(fire);
  expect(props.onAction).not.toHaveBeenCalled();
  view.rerender(<SoloBattleBoard {...props} />);
  expect(screen.getByTestId('volley-fire-button')).toBeEnabled();
  fireEvent.click(screen.getByTestId('volley-fire-button'));
  const accepted = resolveCampaignAction(
    battle,
    props.onAction.mock.calls[0][0],
    GameSide.Player,
  );
  view.rerender(<SoloBattleBoard {...solo(accepted)} />);
  expect(screen.queryByTestId('volley-fire-button')).not.toBeInTheDocument();
});

it('keeps match delivery feedback visible without blocking editing or sending on its own', () => {
  const props = hosted(reach(GamePhase.Movement));
  const lifecycle = {
    ready: true,
    recoveringFromGap: false,
    reconnectScheduled: false,
    blockedBySequenceCollision: false,
    pendingIntentCount: 1,
  };
  const view = render(
    <NetworkedGameSurface {...props} clientLifecycle={lifecycle} />,
  );
  const banner = screen.getByTestId('tactical-lifecycle-state');
  expect(banner).toHaveAttribute('data-state', 'pending');
  expect(banner.closest('.sr-only')).toBeNull();
  fireEvent.click(screen.getByTestId('compact-orders'));
  expect(screen.getByTestId('movement-lock-in-btn')).toBeEnabled();
  view.rerender(
    <NetworkedGameSurface
      {...props}
      clientLifecycle={{ ...lifecycle, pendingIntentCount: 0 }}
    />,
  );
  expect(
    screen.getByTestId('tactical-lifecycle-state').closest('.sr-only'),
  ).not.toBeNull();
  expect(props.onSendGameIntent).not.toHaveBeenCalled();
});

it.each(['syncing', 'blocked'] as const)(
  'keeps one accessible reason for a %s seat with Match Details closed or open',
  (state) => {
    const props = hosted(reach(GamePhase.Movement));
    const lifecycle = {
      ready: true,
      recoveringFromGap: state === 'syncing',
      reconnectScheduled: false,
      blockedBySequenceCollision: state === 'blocked',
      pendingIntentCount: 0,
    };
    const view = render(
      <NetworkedGameSurface {...props} clientLifecycle={lifecycle} />,
    );
    const descriptions = () =>
      document.querySelectorAll('#networked-action-refusal');
    const reason =
      state === 'blocked' ? /commands are refused/i : /board is not current/i;
    expect(screen.getByTestId('tactical-lifecycle-state')).toHaveAttribute(
      'data-state',
      state,
    );
    expect(descriptions()).toHaveLength(1);
    expect(descriptions()[0]).toHaveTextContent(reason);
    if (state === 'syncing') {
      fireEvent.click(screen.getByTestId('compact-menu'));
      fireEvent.click(screen.getByRole('button', { name: 'Match Details' }));
      expect(descriptions()).toHaveLength(1);
      const concede = screen.getByTestId('concede-button');
      expect(concede).toBeDisabled();
      expect(concede).toHaveAccessibleDescription(reason);
      fireEvent.click(concede);
    }
    view.rerender(<NetworkedGameSurface {...props} />);
    expect(descriptions()).toHaveLength(0);
    expect(props.onSendGameIntent).not.toHaveBeenCalled();
  },
);

it('sends a hosted volley once, waits for authority and preserves the draft on refusal', () => {
  const battle = reach(GamePhase.WeaponAttack);
  const props = hosted(battle);
  const before = JSON.stringify(battle.session);
  const view = render(<NetworkedGameSurface {...props} />);
  const count = aim();
  expect(props.onSendGameIntent).not.toHaveBeenCalled();
  fireEvent.click(screen.getByTestId('volley-fire-button'));
  expect(props.onSendGameIntent).toHaveBeenCalledTimes(1);
  expect(toServerIntent(props.onSendGameIntent.mock.calls[0][0])).toMatchObject(
    {
      kind: 'Attack',
      attackerId: playerId,
      targetId: opponentId,
      weaponIds: Array(count).fill(expect.any(String)),
    },
  );
  expect(JSON.stringify(battle.session)).toBe(before);
  view.rerender(
    <NetworkedGameSurface
      {...props}
      intentError={{ code: 'refused', reason: 'Adjust order' }}
    />,
  );
  expect(screen.getByTestId('volley-fire-button')).toHaveTextContent(
    String(count),
  );
  expect(screen.getByText(/Adjust order/)).toBeVisible();
});
it.each(['solo', 'host', 'guest'])(
  'shares effort, direction and explicit hold position for %s',
  (mode) => {
    const actor = mode === 'guest' ? opponentId : playerId;
    const battle = reach(GamePhase.Movement, actor);
    const own = solo(battle);
    const peer = hosted(
      battle,
      mode === 'guest' ? GameSide.Opponent : GameSide.Player,
    );
    render(
      mode === 'solo' ? (
        <SoloBattleBoard {...own} />
      ) : (
        <NetworkedGameSurface {...peer} />
      ),
    );
    expect(screen.getByTestId('compact-battle')).toBeVisible();
    expect(screen.getByTestId('facing-picker-trigger')).toBeVisible();
    fireEvent.click(screen.getByTestId('compact-orders'));
    expect(screen.getByTestId('movement-intent-composer')).toBeInTheDocument();
    expect(own.onAction).not.toHaveBeenCalled();
    expect(peer.onSendGameIntent).not.toHaveBeenCalled();
    fireEvent.click(
      screen.getByRole('button', { name: /Lock In|Stay here|Hold Position/i }),
    );
    const order =
      mode === 'solo'
        ? own.onAction.mock.calls[0]?.[0]
        : toServerIntent(peer.onSendGameIntent.mock.calls[0][0]);
    const origin = battle.session.currentState.units[actor].position;
    expect(order).toMatchObject({
      kind: 'Move',
      unitId: actor,
      to: origin,
      path: [origin],
    });
    expect(
      resolveCampaignAction(battle, order).session.events.length,
    ).toBeGreaterThan(battle.session.events.length);
  },
);
it('keeps campaign opponent steps separate from hosted waiting and never lets observers send', () => {
  const battle = reach(GamePhase.Movement, opponentId);
  const own = solo(battle);
  const view = render(<SoloBattleBoard {...own} />);
  fireEvent.click(
    screen.getByRole('button', { name: /resolve enemy activation/i }),
  );
  expect(own.onOpponent).toHaveBeenCalledTimes(1);
  const props = hosted(battle);
  view.rerender(<NetworkedGameSurface {...props} />);
  expect(
    screen.queryByTestId('movement-intent-composer'),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: /resolve enemy activation/i }),
  ).toBeNull();
  view.rerender(<NetworkedGameSurface {...props} spectator />);
  expect(screen.queryByTestId('attack-weapon-palette')).toBeNull();
  expect(screen.queryByTestId('movement-intent-composer')).toBeNull();
  expect(props.onSendGameIntent).not.toHaveBeenCalled();
});
it.each([
  [390, 844],
  [1440, 900],
])(
  'gives a watcher the controls of a player without the orders at %ix%i',
  (width, height) => {
    size(width, height);
    const battle = reach(GamePhase.WeaponAttack);
    const peer = hosted(battle);
    const tools = () =>
      within(screen.getByRole('group', { name: 'Battle tools' }))
        .getAllByRole('button')
        .map((button) => button.getAttribute('aria-label'));
    const view = render(<NetworkedGameSurface {...peer} />);
    const playerTools = tools();
    const mapTools = () =>
      Array.from(
        screen.getByTestId('zoom-controls').querySelectorAll('button'),
      ).map((button) => [button.dataset.testid, button.title, button.disabled]);
    const playerMapTools = mapTools();
    view.unmount();

    render(
      <NetworkedGameSurface
        {...peer}
        verifiedLocalSide={undefined}
        playerAdapted={undefined}
        spectator
      />,
    );
    expect(tools()).toEqual(playerTools);
    expect(mapTools()).toEqual(playerMapTools);
    const watching = screen.getByTestId('spectator-indicator');
    expect(watching).toBeVisible();
    expect(screen.getByTestId('compact-status').parentElement).toContainElement(
      watching,
    );
    expect(watching.closest('button')).toBeNull();
    expect(screen.queryByText(/^Rotate( Map)?$/)).toBeNull();
    for (const direction of ['left', 'right']) {
      const arrow = screen.getByTestId('projection-rotate-' + direction);
      expect(arrow).toHaveAccessibleName(
        new RegExp('Rotate .* camera ' + direction),
      );
      expect(arrow).toHaveTextContent(/^$/);
    }
    for (const order of [
      'compact-orders',
      'compact-pass',
      'attack-weapon-palette',
      'sp-advance-phase-button',
      'networked-action-bar',
    ])
      expect(screen.queryByTestId(order)).toBeNull();
    expect(screen.getByTestId('compact-status').title).not.toMatch(
      /your|enemy/i,
    );

    // Either side can be followed and read. The rim tracks this list's own scroll body.
    fireEvent.click(screen.getByTestId('compact-focus'));
    expect(
      screen
        .getByTestId('compact-panel')
        .querySelector('[data-wheel-rim] + [data-battle-scroll]'),
    ).toBeInTheDocument();
    const team = within(screen.getByTestId('compact-panel'));
    for (const id of [playerId, opponentId])
      expect(
        team
          .getAllByRole('button')
          .some((button) => button.dataset.unitId === id),
      ).toBe(true);
    fireEvent.click(screen.getByTestId('unit-token-' + opponentId));
    expect(screen.getByTestId('compact-panel')).toHaveAttribute(
      'data-battle-panel',
      'unit',
    );
    expect(screen.getByTestId('tactical-unit-inspector')).toBeVisible();
    openSeatDetails('Match Details');
    expect(screen.queryByTestId('concede-button')).toBeNull();
    expect(peer.onSendGameIntent).not.toHaveBeenCalled();
  },
);

it('tells a watcher who won initiative without offering the choice', () => {
  size(1440, 900);
  let battle = open({ sequencedTurns: true, damaged: false, mapRadius: 4 });
  while (!pendingInitiativeWinner(battle.session))
    battle = resolveCampaignAction(battle, { kind: 'AdvancePhase' });
  const peer = hosted(battle);
  render(
    <NetworkedGameSurface {...peer} verifiedLocalSide={undefined} spectator />,
  );
  expect(screen.getByText('Waiting for the initiative winner')).toBeVisible();
  expect(screen.queryByRole('button', { name: /go first/i })).toBeNull();
});

it.each([320, 1440])(
  'keeps Hold Fire beside the primary action and distinguishes edit from lock at %i px',
  (width) => {
    size(width, 844);
    render(<SoloBattleBoard {...solo(reach(GamePhase.WeaponAttack))} />);
    const hold = () => screen.getByRole('button', { name: 'Hold Fire' });
    const lock = screen.getByTestId('lock-facing');
    expect(lock.querySelector('[data-icon-name="lock"]')).toBeVisible();
    expect(hold().nextElementSibling).toBe(lock);
    lockTorso();
    expect(hold().nextElementSibling).toBe(
      screen.getByTestId('volley-fire-button'),
    );
    if (width === 320) fireEvent.click(screen.getByTestId('compact-menu'));
    const edit = screen.getByRole('button', { name: 'Edit facing' });
    expect(edit.querySelector('[data-icon-name="unlock"]')).toBeVisible();
  },
);

it.each([390, 1440])(
  'keeps the desktop firing corner available while panels replace the wheel at %i px',
  (width) => {
    size(width, 844);
    const own = solo(reach(GamePhase.WeaponAttack));
    render(<SoloBattleBoard {...own} />);
    const corner = (id: string) => {
      const control = screen.getByTestId(id);
      if (width === 1440) expect(control).toBeVisible();
      else expect(control).not.toBeVisible();
    };
    const menu = screen.getByTestId('compact-menu');
    fireEvent.click(menu);
    corner('attack-twist-control');
    corner('volley-hold-fire-button');
    corner('lock-facing');
    fireEvent.click(menu);
    const count = aim();
    fireEvent.click(screen.getByTestId('shot-details'));
    expect(screen.getByTestId('compact-shot-modifiers')).toBeVisible();
    expect(screen.getByTestId('attack-weapon-palette')).not.toBeVisible();
    corner('attack-heat-ledger');
    corner('volley-undo-button');
    corner('volley-fire-button');
    if (width === 1440)
      expect(screen.getByRole('button', { name: 'Edit facing' })).toBeVisible();
    fireEvent.click(screen.getByTestId('compact-panel-close'));
    expect(screen.getByTestId('attack-weapon-palette')).toBeVisible();
    expect(screen.getByTestId('volley-fire-button')).toHaveTextContent(
      String(count),
    );
    expect(own.onAction).not.toHaveBeenCalled();
  },
);

it('shows the same firing wheel, edge tools and roster on the full desktop in both server modes', () => {
  size(1380, 860);
  const battle = reach(GamePhase.WeaponAttack);
  const view = render(<SoloBattleBoard {...solo(battle)} />);
  for (const mode of ['solo', 'hosted']) {
    if (mode === 'hosted')
      view.rerender(<NetworkedGameSurface {...hosted(battle)} />);
    expect(screen.getByTestId('desktop-battle')).toBeVisible();
    expect(screen.getByTestId('compact-terrain')).toBeVisible();
    expect(screen.getByTestId('compact-targeting')).toBeVisible();
    fireEvent.click(screen.getByTestId('compact-focus'));
    expect(screen.getByTestId('compact-panel')).toHaveAttribute(
      'data-battle-panel',
      'team',
    );
    fireEvent.click(screen.getByTestId('compact-focus'));
    fireEvent.click(screen.getByTestId('compact-menu'));
    expect(screen.getByTestId('battle-layout-toggle')).toBeVisible();
    fireEvent.click(screen.getByTestId('compact-menu'));
    lockTorso();
    expect(screen.getByTestId('attack-weapon-palette')).toBeVisible();
    expect(screen.getByTestId('volley-fire-button')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Hold Fire' })).toBeEnabled();
    expect(
      screen.queryByRole('button', { name: 'Pass Activation' }),
    ).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Edit facing' }));
    aim();
  }
});

it.each([320, 1440])(
  'keeps one struck fist beside the melee orders before and after opening them at %i px',
  (width) => {
    size(width, 844);
    const own = solo(reach(GamePhase.PhysicalAttack));
    render(<SoloBattleBoard {...own} />);
    const pass = screen.getByRole('button', { name: 'Pass Activation' });
    expect(pass.querySelector('[data-icon-name="no-melee"]')).toBeVisible();
    const orders = screen.getByTestId('compact-orders');
    expect(orders.querySelector('[data-icon-name="swords"]')).toBeVisible();
    expect(orders).toHaveClass('primaryOrder');
    expect(pass).not.toHaveClass('primaryOrder');
    fireEvent.click(orders);
    expect(orders).not.toHaveClass('primaryOrder');
    expect(screen.getByRole('button', { name: 'Pass Activation' })).toBe(pass);
    fireEvent.click(pass);
    expect(own.onAction.mock.calls).toEqual([
      [{ kind: 'Pass', unitId: playerId }],
    ]);
  },
);

// The browser restyles all that stands after an element that joins or leaves
// the battle's frame. After the map that is nothing. Before it, every hex.
it.each([390, 1440])(
  'leaves the map alone when melee begins and ends at %i px',
  (width) => {
    size(width, 844);
    const shooting = solo(reach(GamePhase.WeaponAttack));
    const { rerender } = render(<SoloBattleBoard {...shooting} />);
    const map = screen.getByTestId('hex-grid');
    const frame = map.closest('[data-battle-root]')!;
    const changes = new MutationObserver(() => undefined);
    changes.observe(frame, { childList: true });
    const field = [...frame.children].find((part) => part.contains(map))!;
    const besideMap = () =>
      changes
        .takeRecords()
        .flatMap(({ addedNodes, removedNodes, nextSibling }) =>
          nextSibling &&
          (nextSibling === field ||
            nextSibling.compareDocumentPosition(field) &
              Node.DOCUMENT_POSITION_FOLLOWING)
            ? [...addedNodes, ...removedNodes].map(
                (node) => (node as Element).outerHTML,
              )
            : [],
        );

    rerender(<SoloBattleBoard {...solo(reach(GamePhase.PhysicalAttack))} />);
    expect(screen.getByTestId('hex-grid')).toBe(map);
    expect(frame.querySelector(':scope > [data-melee-frame]')).not.toBeNull();
    expect(besideMap()).toEqual([]);

    rerender(<SoloBattleBoard {...shooting} />);
    expect(frame.querySelector(':scope > [data-melee-frame]')).toBeNull();
    expect(besideMap()).toEqual([]);
  },
);

it.each(['solo', 'host'])(
  'uses the skirmish melee target and action rows for %s',
  (mode) => {
    const battle = reach(GamePhase.PhysicalAttack);
    const own = solo(battle);
    const peer = hosted(battle);
    render(
      mode === 'solo' ? (
        <SoloBattleBoard {...own} />
      ) : (
        <NetworkedGameSurface {...peer} />
      ),
    );
    expect(document.querySelector('[data-melee-frame]')).toHaveAttribute(
      'aria-hidden',
      'true',
    );
    fireEvent.click(screen.getByTestId('compact-orders'));
    fireEvent.click(screen.getByTestId('physical-attack-target-' + opponentId));
    const body = screen
      .getByTestId('physical-attack-option-list')
      .closest('[data-battle-scroll]')!;
    const rim = body.previousElementSibling!;
    expect(rim).toHaveAttribute('data-wheel-rim');
    Object.defineProperties(body, {
      clientHeight: { value: 90, configurable: true },
      scrollHeight: { value: 360, configurable: true },
    });
    fireEvent.scroll(body, { target: { scrollTop: 90 } });
    expect(rim).toHaveAttribute('data-scrolling');
    expect(rim.querySelector('path:last-child')).toHaveStyle({
      clipPath: 'inset(25% 0 50% 0)',
    });
    const attack = within(screen.getByTestId('physical-attack-option-list'))
      .getAllByRole('button', { name: /Show (punch|kick).*preview/i })
      .find((button) => !button.hasAttribute('disabled'))!;
    expect(attack).toBeEnabled();
    expect(own.onAction).not.toHaveBeenCalled();
    expect(peer.onSendGameIntent).not.toHaveBeenCalled();
    expect(attack).toHaveTextContent(/\d+%/);
    fireEvent.click(attack);
    expect(own.onAction).not.toHaveBeenCalled();
    expect(peer.onSendGameIntent).not.toHaveBeenCalled();
    const confirm = within(screen.getByTestId('order-corner')).getByTestId(
      'physical-forecast-confirm-button',
    );
    expect(confirm).toBeEnabled();
    fireEvent.click(confirm);
    const order =
      mode === 'solo'
        ? own.onAction.mock.calls[0]?.[0]
        : toServerIntent(peer.onSendGameIntent.mock.calls[0][0]);
    expect(order).toMatchObject({
      kind: 'Physical',
      attackerId: playerId,
      targetId: opponentId,
      attackType: expect.stringMatching(/punch|kick/),
      limb: expect.any(String),
    });
    expect(
      resolveCampaignAction(battle, order).session.events.length,
    ).toBeGreaterThan(battle.session.events.length);
  },
);

it.each(['solo', 'hosted'])(
  'sends one Pass for Hold Fire in the %s shooting controls',
  (mode) => {
    size(1380, 860);
    const battle = reach(GamePhase.WeaponAttack);
    const own = solo(battle);
    const peer = hosted(battle);
    render(
      mode === 'solo' ? (
        <SoloBattleBoard {...own} />
      ) : (
        <NetworkedGameSurface {...peer} />
      ),
    );
    // Before the torso is locked: nothing has to be chosen to hold fire.
    expect(screen.getByTestId('lock-facing')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Hold Fire' }));
    const expected = { kind: 'Pass', unitId: playerId };
    if (mode === 'solo') {
      expect(own.onAction.mock.calls).toEqual([[expected]]);
    } else {
      expect(peer.onSendGameIntent).toHaveBeenCalledTimes(1);
      expect(toServerIntent(peer.onSendGameIntent.mock.calls[0][0])).toEqual(
        expected,
      );
    }
  },
);

it('does not substitute a wildcard attack when the hosted design is unavailable', () => {
  const props = hosted(reach(GamePhase.WeaponAttack));
  render(<NetworkedGameSurface {...props} playerAdapted={[]} />);
  expect(screen.getByText(/Unit data unavailable/)).toBeVisible();
  expect(screen.queryByTestId('attack-weapon-palette')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Pass Activation' }));
  expect(props.onSendGameIntent).toHaveBeenCalledTimes(1);
  expect(toServerIntent(props.onSendGameIntent.mock.calls[0][0])).toEqual({
    kind: 'Pass',
    unitId: playerId,
  });
});

it.each([
  { turns: true as const, says: 'You can pass this activation.' },
  { turns: undefined, says: 'You can end this phase.' },
])('says what the button does while unit data is missing: $says', (match) => {
  const props = hosted(reach(GamePhase.WeaponAttack));
  const session = {
    ...props.mirrorSession,
    currentState: {
      ...props.mirrorSession.currentState,
      sequencedTurns: match.turns,
    },
  };
  render(
    <NetworkedGameSurface
      {...props}
      mirrorSession={session}
      playerAdapted={[]}
    />,
  );
  expect(screen.getByText(/Unit data unavailable/)).toHaveTextContent(
    `Unit data unavailable. ${match.says}`,
  );
  expect(
    screen.queryAllByRole('button', { name: 'Pass Activation' }),
  ).toHaveLength(match.turns ? 1 : 0);
});

it('centers the map on the unit whose turn it is only when that setting is on', async () => {
  const settled = async (on: boolean) => {
    useTacticalSettingsStore.getState().setCenterOnActiveUnit(on);
    const battle = render(
      <NetworkedGameSurface {...hosted(reach(GamePhase.Movement))} />,
    );
    // The camera eases to the unit.
    await act(async () => {
      await new Promise((done) => setTimeout(done, 500));
    });
    const box = screen.getByTestId('hex-grid').getAttribute('viewBox');
    battle.unmount();
    return box;
  };
  const framed = await settled(false);
  expect(await settled(true)).not.toBe(framed);
});

it.each([GamePhase.Movement, GamePhase.WeaponAttack])(
  'says the hosted designs are loading, not unavailable, until they are known (%s)',
  (phase) => {
    size(1440, 900);
    const props = hosted(reach(phase));
    const missing = {
      playerAdapted: undefined,
      movementCapabilities: undefined,
    };
    const view = render(<NetworkedGameSurface {...props} {...missing} />);
    expect(screen.getByText('Loading unit data')).toBeVisible();
    expect(screen.queryByText(/Unit data unavailable/)).toBeNull();
    // Slow loading must not hold the player's turn.
    expect(
      screen.getByRole('button', { name: 'Pass Activation' }),
    ).toBeEnabled();

    view.rerender(
      <NetworkedGameSurface {...props} {...missing} playerAdapted={[]} />,
    );
    expect(screen.queryByText('Loading unit data')).toBeNull();
    expect(screen.getByText(/Unit data unavailable/)).toBeVisible();
  },
);

it.each([
  [320, 360, true],
  [320, 568, true],
  [568, 320, true],
  [1440, 900, false],
] as const)(
  'opens history in the menu corner only on a phone at %i × %i',
  (width, height, corner) => {
    size(width, height);
    render(<NetworkedGameSurface {...hosted(reach(GamePhase.Movement))} />);
    const menu = screen.getByTestId('compact-menu');
    // Camera controls live on the map, outside the order controls.
    const board = menu.closest('[data-battle-root]')!;
    fireEvent.click(menu);
    fireEvent.click(screen.getByTestId('event-log-toggle'));
    const drawer = screen.getByRole('dialog', { name: 'Event Log' });
    expect(drawer.hasAttribute('data-phone-log')).toBe(corner);
    expect(board.hasAttribute('data-reading-history')).toBe(corner);
    expect(!!within(drawer).queryByRole('searchbox')).toBe(!corner);
    fireEvent.click(screen.getByTestId('event-log-close'));
    expect(board).not.toHaveAttribute('data-reading-history');
    expect(menu).toHaveFocus();
  },
);

it('says in the log of the shared battle where the game master went back to', () => {
  const game = hosted(reach(GamePhase.WeaponAttack));
  render(
    <NetworkedGameSurface
      {...game}
      wentBackTo={{
        turn: 1,
        phase: GamePhase.Movement,
        at: '2099-01-01T00:00:00.000Z',
      }}
    />,
  );
  fireEvent.click(screen.getByTestId('compact-menu'));
  fireEvent.click(screen.getByTestId('event-log-toggle'));
  expect(screen.getByText('Back to Round 1, Movement (GM)')).toBeVisible();
});
