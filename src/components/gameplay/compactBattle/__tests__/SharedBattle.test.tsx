import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';

import { NetworkedGameSurface } from '@/components/multiplayer/NetworkedGameSurface';
import {
  open,
  playerId,
  opponentId,
} from '@/lib/campaign/battle/__tests__/campaignBattleFixture';
import { campaignActivation } from '@/lib/campaign/battle/campaignAction';
import {
  resolveCampaignAction,
  saveCampaignBattle,
  recoverCampaignBattle,
  type ICampaignBattle,
} from '@/lib/campaign/battle/campaignBattle';
import { soloPlayerView } from '@/lib/campaign/battle/soloPlayerView';
import { toServerIntent } from '@/lib/multiplayer/gameIntentMap';
import { useGameplayStore } from '@/stores/useGameplayStore';
import { useTacticalSettingsStore } from '@/stores/useTacticalSettingsStore';
import {
  GamePhase,
  GameSide,
  GameEventType,
  MovementType,
  Facing,
} from '@/types/gameplay';
import { pendingInitiativeWinner } from '@/utils/gameplay/turnSequence';

import { SoloBattleBoard } from '../../soloBattle/SoloBattleBoard';

jest.mock('next/router', () => ({ useRouter: () => ({ push: jest.fn() }) }));
const original = { width: window.innerWidth, height: window.innerHeight };
function size(width: number, height: number) {
  Object.defineProperty(window, 'innerWidth', {
    configurable: true,
    writable: true,
    value: width,
  });
  Object.defineProperty(window, 'innerHeight', {
    configurable: true,
    writable: true,
    value: height,
  });
}
// These tests press each step themselves.
beforeEach(() => useTacticalSettingsStore.getState().setAutomaticSteps(false));
afterEach(() => useTacticalSettingsStore.getState().resetToDefaults());

beforeEach(() => size(390, 844));
afterEach(() => size(original.width, original.height));

function reach(phase: GamePhase, actor = playerId) {
  let battle = open({ sequencedTurns: true, damaged: false, mapRadius: 4 });
  for (let i = 0; i < 30; i++) {
    const active = campaignActivation(battle.session);
    if (battle.session.currentState.phase === phase && active === actor)
      return battle;
    if (
      phase === GamePhase.PhysicalAttack &&
      active === opponentId &&
      battle.session.currentState.phase === GamePhase.Movement
    ) {
      const { q, r } = battle.session.currentState.units[playerId].position;
      battle = resolveCampaignAction(battle, {
        kind: 'Move',
        unitId: active,
        to: { q, r: r - 1 },
        facing: Facing.South,
        movementType: MovementType.Walk,
      });
      continue;
    }
    battle = resolveCampaignAction(
      battle,
      active
        ? { kind: 'Pass', unitId: active }
        : {
            kind: 'AdvancePhase',
            ...(pendingInitiativeWinner(battle.session)
              ? { firstMover: GameSide.Player }
              : {}),
          },
    );
  }
  throw new Error('Could not reach player activation');
}
function solo(battle: ICampaignBattle) {
  return {
    ...soloPlayerView(battle),
    busy: false,
    onAction: jest.fn(),
    onSimulate: jest.fn(),
    onOpponent: jest.fn(),
  };
}
function hosted(battle: ICampaignBattle, side = GameSide.Player) {
  return {
    fitViewport: true,
    mirrorSession: battle.session,
    mirrorEvents: battle.session.events,
    verifiedLocalSide: side,
    playerId: 'seat',
    seats: [],
    status: 'ready' as const,
    pausedInfo: null,
    closedInfo: null,
    intentError: null,
    onClearIntentError: jest.fn(),
    onSendGameIntent: jest.fn(() => true),
    playerAdapted:
      side === GameSide.Player
        ? battle.deployment.playerAdapted
        : battle.deployment.opponentAdapted,
  };
}
function aim() {
  fireEvent.click(screen.getByTestId('weapon-wheel-grip'));
  const gun = screen
    .getAllByTestId(/^weapon-toggle-/)
    .find((b) => b.hasAttribute('data-current'))!;
  const id = gun.getAttribute('data-testid')!.slice('weapon-toggle-'.length);
  fireEvent.click(gun);
  const list = screen.getByTestId('compact-targets');
  const target = within(list).getByRole('button', { name: /Target 1,/ });
  fireEvent.click(target);
  expect(screen.getByTestId('compact-shot-modifiers')).toBeVisible();
  expect(screen.getByTestId('volley-fire-button')).toBeEnabled();
  return id;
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
    const orders = screen.getByTestId('compact-orders');
    expect(orders).toHaveAccessibleName(/Plot or stay/);
    expect(orders).toHaveTextContent(phone ? /Move or Hold$/ : /Move$/);
    expect(orders.querySelector('[data-icon-name="route"]')).toBeVisible();
    expect(orders).toHaveClass('startMove', 'primaryMove');
    expect(screen.getByRole('button', { name: 'Shut Down' })).toBeEnabled();
    expect(pass()).toBeNull();
    const closed = () =>
      screen.queryByTestId('compact-hold')?.querySelector('button');
    if (phone) expect(closed()).toBeUndefined();
    else {
      // The closed row of a wide board has the same order as the tools.
      expect(closed()).toHaveTextContent('Hold');
      expect(closed()).toHaveAttribute(
        'title',
        expect.stringMatching(/^Hold Position · \S/),
      );
    }
    fireEvent.click(orders);
    expect(closed()).toBeUndefined();
    if (phone) {
      expect(orders).not.toHaveClass('primaryMove');
      // The quick tools hold Hold, so this button only names Move.
      expect(orders).toHaveTextContent(/Move$/);
      // Turning folds the tools away again.
      fireEvent.click(screen.getByTestId('facing-picker-trigger'));
      expect(orders).toHaveTextContent(/Move or Hold$/);
      fireEvent.click(screen.getByTestId('facing-picker-trigger'));
    }
    // Passing would leave the same unit behind, so only Hold is offered.
    expect(pass()).toBeNull();
    const hold = screen.getByRole('button', {
      name: 'Hold Position (lock in as Stationary)',
    });
    expect(screen.getByText('End Move Here').parentElement).toContainElement(
      hold,
    );
    // Neutral until it is chosen: only Move has the colour of the next step.
    expect(hold).toHaveAttribute('data-lock-tone', 'secondary');
    expect(hold).toHaveClass('text-tactical-text-strong');
    expect(hold).not.toHaveClass('text-tactical-primary');
    expect(peer.onSendGameIntent).not.toHaveBeenCalled();
    fireEvent.click(hold);
    expect(peer.onSendGameIntent).toHaveBeenCalledTimes(1);
    expect(
      toServerIntent(
        (
          peer.onSendGameIntent.mock.calls[0] as unknown[]
        )[0] as import('@/types/gameplay').IGameIntent,
      ),
    ).toMatchObject({
      kind: 'Move',
      unitId: playerId,
      movementType: MovementType.Stationary,
    });
  },
);

it('sends Hold, not Pass, from the closed row of a wide board', () => {
  size(1440, 900);
  const peer = hosted(reach(GamePhase.Movement));
  render(<NetworkedGameSurface {...peer} />);
  fireEvent.click(
    within(screen.getByTestId('compact-hold')).getByRole('button'),
  );
  expect(peer.onSendGameIntent).toHaveBeenCalledTimes(1);
  expect(
    toServerIntent(
      (
        peer.onSendGameIntent.mock.calls[0] as unknown[]
      )[0] as import('@/types/gameplay').IGameIntent,
    ),
  ).toMatchObject({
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

it('explains the zones, letters and + marks that stand on the map', async () => {
  render(<NetworkedGameSurface {...hosted(reach(GamePhase.Movement))} />);
  await act(async () => {});
  const words = within(screen.getByRole('list', { name: 'Map Marks' }))
    .getAllByRole('listitem')
    .map((item) => item.textContent?.trim());
  const lowest = Math.min(
    ...screen
      .getAllByTestId('movement-band-mark')
      .map((mark) => Number(mark.dataset.evasion)),
  );
  expect(words).toEqual([
    'W Walk',
    'R Run',
    `+${lowest} You Are Harder to Hit`,
  ]);
});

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
  expect(without('.wideName')).toBe('Alexandri…’s Turn');
  expect(without('.narrowCut')).toBe('Alexandria Featherstonehaugh’s Turn');
  expect(waiting()).toHaveAccessibleName(
    'Waiting for Alexandria Featherstonehaugh',
  );
  rerender(board(''));
  expect(waiting()).toHaveTextContent('Opponent’s Turn');
  expect(waiting()).toHaveAccessibleName('Waiting for opponent');
});

it('keeps campaign decisions in the details panel and cancels without giving the AI control', () => {
  const props = solo(reach(GamePhase.Movement));
  const view = render(<SoloBattleBoard {...props} />);
  const details = openSeatDetails('Campaign');
  for (const name of ['Finish with AI', 'Concede Battle']) {
    const trigger = details.getByRole('button', { name });
    fireEvent.click(trigger);
    const review = details.getByRole('group', { name: name + '?' });
    expect(screen.queryByRole('dialog')).toBeNull();
    const cancel = within(review).getByRole('button', { name: 'Cancel' });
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
  const movement = screen.getByTestId('compact-orders');
  expect(movement).toBeEnabled();
  expect(movement).not.toHaveClass('primaryMove');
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
  expect(screen.getByTestId('record-sheet')).toHaveTextContent(expected);
});

it('uses the live wheel for the solo player and saves only the explicitly fired mount', () => {
  const battle = reach(GamePhase.WeaponAttack);
  const props = solo(battle);
  const originalStore = useGameplayStore.getState();
  render(<SoloBattleBoard {...props} />);
  expect(screen.getByTestId('compact-battle')).toBeVisible();
  const weapon = aim();
  expect(props.onAction).not.toHaveBeenCalled();
  fireEvent.click(screen.getByTestId('volley-fire-button'));
  expect(props.onAction).toHaveBeenCalledTimes(1);
  const [order] = props.onAction.mock.calls[0];
  expect(order).toMatchObject({
    kind: 'Attack',
    attackerId: playerId,
    targetId: opponentId,
    weaponIds: [weapon],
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
    fireEvent.click(screen.getByTestId('compact-orders'));
    fireEvent.click(screen.getByTestId('budget-option-walk'));
    const lock = () => screen.getByTestId('movement-lock-in-btn');
    expect(lock()).toBeEnabled();
    fireEvent.click(lock());
    expect(props.onSendGameIntent).toHaveBeenCalledTimes(1);
    const order = toServerIntent(
      (
        props.onSendGameIntent.mock.calls[0] as unknown[]
      )[0] as import('@/types/gameplay').IGameIntent,
    );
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
  aim();
  view.rerender(<SoloBattleBoard {...props} busy />);
  const fire = screen.getByTestId('volley-fire-button');
  expect(fire).toBeVisible();
  expect(fire).toHaveTextContent('Fire 1');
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
  expect(banner.closest('.sr-only')).not.toBeNull();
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

it('sends an individual hosted shot once, waits for authority and preserves the draft on refusal', () => {
  const battle = reach(GamePhase.WeaponAttack);
  const props = hosted(battle);
  const before = JSON.stringify(battle.session);
  const view = render(<NetworkedGameSurface {...props} />);
  const weapon = aim();
  expect(props.onSendGameIntent).not.toHaveBeenCalled();
  fireEvent.click(screen.getByTestId('volley-fire-button'));
  expect(props.onSendGameIntent).toHaveBeenCalledTimes(1);
  expect(
    toServerIntent(
      (
        props.onSendGameIntent.mock.calls[0] as unknown[]
      )[0] as import('@/types/gameplay').IGameIntent,
    ),
  ).toMatchObject({
    kind: 'Attack',
    attackerId: playerId,
    targetId: opponentId,
    weaponIds: [weapon],
  });
  expect(JSON.stringify(battle.session)).toBe(before);
  view.rerender(
    <NetworkedGameSurface
      {...props}
      intentError={{ code: 'refused', reason: 'Adjust order' }}
    />,
  );
  expect(screen.getByTestId('volley-fire-button')).toHaveTextContent('Fire 1');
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
        : toServerIntent(
            (
              peer.onSendGameIntent.mock.calls[0] as unknown[]
            )[0] as import('@/types/gameplay').IGameIntent,
          );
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
  expect(screen.queryByTestId('weapon-wheel-grip')).toBeNull();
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
    expect(screen.getByText('Rotate Map')).toBeVisible();
    for (const order of [
      'compact-orders',
      'compact-pass',
      'weapon-wheel-grip',
      'sp-advance-phase-button',
      'networked-action-bar',
    ])
      expect(screen.queryByTestId(order)).toBeNull();
    expect(screen.getByTestId('compact-status').title).not.toMatch(
      /your|enemy/i,
    );

    // Either side can be followed and read.
    fireEvent.click(screen.getByTestId('compact-focus'));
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

it('shows the same firing wheel, edge tools and roster on the full desktop in both server modes', () => {
  size(1380, 860);
  const battle = reach(GamePhase.WeaponAttack);
  const view = render(<SoloBattleBoard {...solo(battle)} />);
  expect(screen.getByTestId('desktop-battle')).toBeVisible();
  for (const mode of ['solo', 'hosted']) {
    if (mode === 'hosted')
      view.rerender(<NetworkedGameSurface {...hosted(battle)} />);
    expect(screen.getByTestId('desktop-battle')).toBeVisible();
    expect(screen.getByTestId('weapon-wheel-grip')).toBeVisible();
    expect(screen.getByTestId('attack-twist-control')).toBeVisible();
    expect(screen.getByTestId('volley-fire-button')).toBeDisabled();
    expect(screen.getByTestId('compact-terrain')).toBeVisible();
    expect(screen.getByTestId('compact-targeting')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Hold Fire' })).toBeEnabled();
    expect(
      screen.queryByRole('button', { name: 'Pass Activation' }),
    ).toBeNull();
    fireEvent.click(screen.getByTestId('compact-focus'));
    expect(screen.getByTestId('compact-panel')).toHaveAttribute(
      'data-battle-panel',
      'team',
    );
    fireEvent.click(screen.getByTestId('compact-focus'));
    fireEvent.click(screen.getByTestId('compact-menu'));
    expect(screen.getByTestId('battle-layout-toggle')).toBeVisible();
    fireEvent.click(screen.getByTestId('compact-menu'));
    aim();
  }
});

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
    fireEvent.click(screen.getByTestId('compact-orders'));
    fireEvent.click(screen.getByTestId('physical-attack-target-' + opponentId));
    const attack = within(screen.getByTestId('physical-attack-option-list'))
      .getAllByRole('button', { name: /Declare (punch|kick)/i })
      .find((button) => !button.hasAttribute('disabled'))!;
    expect(attack).toBeEnabled();
    expect(own.onAction).not.toHaveBeenCalled();
    expect(peer.onSendGameIntent).not.toHaveBeenCalled();
    fireEvent.click(attack);
    const order =
      mode === 'solo'
        ? own.onAction.mock.calls[0]?.[0]
        : toServerIntent(
            (
              peer.onSendGameIntent.mock.calls[0] as unknown[]
            )[0] as import('@/types/gameplay').IGameIntent,
          );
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
    fireEvent.click(screen.getByRole('button', { name: 'Hold Fire' }));
    const expected = { kind: 'Pass', unitId: playerId };
    if (mode === 'solo') {
      expect(own.onAction.mock.calls).toEqual([[expected]]);
    } else {
      expect(peer.onSendGameIntent).toHaveBeenCalledTimes(1);
      expect(
        toServerIntent(
          (
            peer.onSendGameIntent.mock.calls[0] as unknown[]
          )[0] as import('@/types/gameplay').IGameIntent,
        ),
      ).toEqual(expected);
    }
  },
);

it('does not substitute a wildcard attack when the hosted design is unavailable', () => {
  const props = hosted(reach(GamePhase.WeaponAttack));
  render(<NetworkedGameSurface {...props} playerAdapted={[]} />);
  expect(screen.getByText(/Unit data unavailable/)).toBeVisible();
  expect(screen.queryByTestId('weapon-wheel-grip')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Pass Activation' }));
  expect(props.onSendGameIntent).toHaveBeenCalledTimes(1);
  expect(
    toServerIntent(
      (
        props.onSendGameIntent.mock.calls[0] as unknown[]
      )[0] as import('@/types/gameplay').IGameIntent,
    ),
  ).toEqual({ kind: 'Pass', unitId: playerId });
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
  expect(screen.getByText('Back to Turn 1, Movement (GM)')).toBeVisible();
});
