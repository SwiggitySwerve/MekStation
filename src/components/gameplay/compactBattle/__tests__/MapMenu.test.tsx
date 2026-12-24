/** The orders menu of the live battle map, through the real solo and hosted boards. */
import '@testing-library/jest-dom';
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import React from 'react';

import { axe, toHaveNoViolations } from '@/__tests__/helpers/axe';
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
import { createMovementDeclaredEvent } from '@/utils/gameplay/gameEvents';
import { appendEvent } from '@/utils/gameplay/gameSessionEvents';
import { pendingInitiativeWinner } from '@/utils/gameplay/turnSequence';

import { SoloBattleBoard } from '../../soloBattle/SoloBattleBoard';

expect.extend(toHaveNoViolations);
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
beforeEach(() => size(1380, 860));
function reach(phase: GamePhase, actor = playerId) {
  let battle = open({ sequencedTurns: true, damaged: false, mapRadius: 5 });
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
const MODES = ['solo', 'hosted'] as const;

/** The player's unit recorded in the enemy's hex. */
function inFoesHex(battle: ICampaignBattle): ICampaignBattle {
  const { session } = battle;
  const { turn, units } = session.currentState;
  return {
    ...battle,
    session: appendEvent(
      session,
      createMovementDeclaredEvent({
        gameId: session.id,
        sequence: session.events.length,
        turn,
        unitId: playerId,
        from: units[playerId].position,
        to: units[opponentId].position,
        facing: Facing.South,
        movementType: MovementType.Walk,
        mpUsed: 1,
        heatGenerated: 1,
      }),
    ),
  };
}

/** The real board at the player's (or `actor`'s) activation in a phase. */
function mount(
  mode: (typeof MODES)[number],
  phase: GamePhase,
  actor = playerId,
  shared = false,
) {
  const reached = reach(phase, actor);
  const battle = shared ? inFoesHex(reached) : reached;
  const own = solo(battle);
  const peer = hosted(battle);
  const view = render(
    mode === 'solo' ? (
      <SoloBattleBoard {...own} />
    ) : (
      <NetworkedGameSurface {...peer} />
    ),
  );
  const { units } = battle.session.currentState;
  const me = units[playerId].position;
  return {
    battle,
    peer,
    view,
    me,
    foe: units[opponentId].position,
    ahead: { q: me.q, r: me.r - 1 },
    /** Everything the player has sent, on either board. */
    sent: () =>
      mode === 'solo'
        ? own.onAction.mock.calls.map((call) => call[0])
        : (peer.onSendGameIntent.mock.calls as unknown[][]).map((call) =>
            toServerIntent(call[0] as import('@/types/gameplay').IGameIntent),
          ),
  };
}

const cell = ({ q, r }: { q: number; r: number }) =>
  screen.getByTestId(`hex-${q}-${r}`);
const rightClick = (hex: { q: number; r: number }) => {
  fireEvent.contextMenu(cell(hex));
  return screen.getByRole('menu');
};
const offered = () =>
  within(screen.getByRole('menu'))
    .getAllByRole('menuitem')
    .map((item) => item.getAttribute('data-menu-order'));
const choose = (name: RegExp) =>
  fireEvent.click(
    within(screen.getByRole('menu')).getByRole('menuitem', { name }),
  );

/** Picks walk in the orders panel and locks the drafted move in. */
function lockInWalk() {
  fireEvent.click(screen.getByTestId('compact-orders'));
  fireEvent.click(screen.getByTestId('budget-option-walk'));
  fireEvent.click(screen.getByTestId('movement-lock-in-btn'));
}

describe.each(MODES)('%s movement', (mode) => {
  it('drafts the same move from Move Here as from a click on the hex', () => {
    const clicked = mount(mode, GamePhase.Movement);
    fireEvent.click(cell(clicked.ahead));
    lockInWalk();
    const byClick = clicked.sent();
    expect(byClick).toEqual([
      expect.objectContaining({ kind: 'Move', to: clicked.ahead }),
    ]);
    clicked.view.unmount();

    const menued = mount(mode, GamePhase.Movement);
    rightClick(menued.ahead);
    choose(/^Move Here/);
    expect(screen.queryByRole('menu')).toBeNull();
    expect(menued.sent()).toEqual([]);
    lockInWalk();
    expect(menued.sent()).toEqual(byClick);
  });

  it('offers to remove the waypoint it just placed', () => {
    const { ahead, sent } = mount(mode, GamePhase.Movement);
    rightClick(ahead);
    choose(/^Move Here/);
    rightClick(ahead);
    expect(offered()).toEqual(['remove-waypoint', 'center', 'pin']);
    choose(/^Remove Last Waypoint/);
    rightClick(ahead);
    expect(offered()).toEqual(['move', 'center', 'pin']);
    expect(sent()).toEqual([]);
  });

  it("offers the acting unit's posture orders and Walk Backwards", () => {
    const { me } = mount(mode, GamePhase.Movement);
    rightClick(me);
    expect(offered()).toEqual([
      'walk-backwards',
      'posture.HULL_DOWN',
      'posture.EVADE',
      'facing.order.shut-down',
      'inspect',
      'center',
      'pin',
    ]);
  });

  it("walks backwards from the menu as the dock's button does", () => {
    // A drafted route first, which a change of direction keeps: one walk may
    // mix steps forward and backward.
    const draft = () => {
      const board = mount(mode, GamePhase.Movement);
      fireEvent.click(cell(board.ahead));
      return board;
    };
    const state = (ahead: { q: number; r: number }) => {
      const pressed = screen
        .getByTestId('walk-backwards')
        .getAttribute('aria-pressed');
      rightClick(ahead);
      const onHex = offered();
      fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' });
      return { pressed, onHex };
    };
    const docked = draft();
    expect(state(docked.ahead).onHex).toContain('remove-waypoint');
    fireEvent.click(screen.getByTestId('walk-backwards'));
    const byDock = state(docked.ahead);
    expect(byDock.pressed).toBe('true');
    expect(byDock.onHex).toContain('remove-waypoint');
    docked.view.unmount();

    const menued = draft();
    rightClick(menued.me);
    choose(/^Walk Backwards$/);
    expect(state(menued.ahead)).toEqual(byDock);
    rightClick(menued.me);
    choose(/^Walk Forwards$/);
    expect(state(menued.ahead).pressed).toBe('false');
    expect(menued.sent()).toEqual([]);
  });

  it('asks before shutting down, and sends only once confirmed', async () => {
    const { me, sent } = mount(mode, GamePhase.Movement);
    rightClick(me);
    choose(/^Shut Down$/);
    expect(screen.queryByRole('menu')).toBeNull();
    const ask = screen.getByRole('group', { name: 'Shut Down?' });
    const cancel = within(ask).getByRole('button', { name: 'Cancel' });
    // Closing the menu must not take focus off the question.
    await new Promise((done) => requestAnimationFrame(done));
    expect(cancel).toHaveFocus();
    expect(sent()).toEqual([]);
    fireEvent.click(cancel);
    expect(sent()).toEqual([]);

    rightClick(me);
    choose(/^Shut Down$/);
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Shut Down' }));
    expect(sent()).toHaveLength(1);
  });

  it("never offers the acting unit's orders on an enemy", () => {
    const { foe } = mount(mode, GamePhase.Movement);
    rightClick(foe);
    expect(offered()).toEqual(['inspect', 'center', 'pin']);
  });

  it('never offers orders on a friend that is not acting', () => {
    const { me } = mount(mode, GamePhase.Movement, opponentId);
    rightClick(me);
    expect(offered()).toEqual(['inspect', 'center', 'pin']);
  });
});

describe.each(MODES)('%s pins', (mode) => {
  afterEach(() => localStorage.clear());
  const place = (name: string) => {
    fireEvent.change(screen.getByLabelText(/^Pin Name/), {
      target: { value: name },
    });
    fireEvent.click(screen.getByRole('button', { name: /^(Place|Save) Pin$/ }));
  };
  const pinAt = ({ q, r }: { q: number; r: number }) =>
    screen.queryByTestId(`map-pin-${q},${r}`);

  it('pins, renames and removes a hex, and keeps the pin over a reload', () => {
    const first = mount(mode, GamePhase.Movement);
    const { ahead } = first;
    rightClick(ahead);
    choose(/^Pin This Hex$/);
    place('  Ambush ');
    expect(screen.queryByTestId('map-menu')).toBeNull();
    expect(pinAt(ahead)).toHaveTextContent(/^Ambush$/);
    expect(first.sent()).toEqual([]);
    first.view.unmount();

    const again = mount(mode, GamePhase.Movement);
    expect(pinAt(ahead)).toHaveTextContent(/^Ambush$/);
    rightClick(ahead);
    choose(/^Rename Pin$/);
    place('');
    expect(pinAt(ahead)).toBeInTheDocument();
    expect(pinAt(ahead)).toHaveTextContent(/^$/);
    rightClick(ahead);
    choose(/^Remove Pin/);
    expect(pinAt(ahead)).toBeNull();
    expect(again.sent()).toEqual([]);
  });

  it('places nothing when the name is cancelled', () => {
    const { ahead } = mount(mode, GamePhase.Movement);
    rightClick(ahead);
    choose(/^Pin This Hex$/);
    fireEvent.keyDown(screen.getByLabelText(/^Pin Name/), { key: 'Escape' });
    expect(screen.queryByTestId('map-menu')).toBeNull();
    expect(pinAt(ahead)).toBeNull();
  });
});

it('shows a pin only to the player who set it, in the same browser', () => {
  const { battle, peer, view, ahead } = mount('hosted', GamePhase.Movement);
  rightClick(ahead);
  choose(/^Pin This Hex$/);
  fireEvent.click(screen.getByRole('button', { name: 'Place Pin' }));
  const pin = `map-pin-${ahead.q},${ahead.r}`;
  expect(screen.getByTestId(pin)).toBeInTheDocument();
  // A crew mate on the same side of the same battle.
  view.rerender(<NetworkedGameSurface {...peer} playerId="crew mate" />);
  expect(screen.queryByTestId(pin)).toBeNull();
  expect(peer.onSendGameIntent).not.toHaveBeenCalled();
  expect(JSON.stringify(battle.session)).not.toContain('map-pin');
  localStorage.clear();
});

describe.each(MODES)('%s attacks', (mode) => {
  it('focuses the enemy picked with Choose as Target', () => {
    const { foe, sent } = mount(mode, GamePhase.WeaponAttack);
    expect(screen.queryByTestId('compact-shot-modifiers')).toBeNull();
    rightClick(foe);
    choose(/^Choose as Target/);
    expect(screen.getByTestId('compact-shot-modifiers')).toBeVisible();
    expect(screen.queryByTestId('compact-targets')).toBeNull();
    // Already focused, so there is nothing left to choose.
    rightClick(foe);
    expect(offered()).toEqual(['inspect', 'center', 'pin']);
    expect(sent()).toEqual([]);
  });

  it('opens the melee orders on the enemy chosen for melee', () => {
    const { foe, sent } = mount(mode, GamePhase.PhysicalAttack);
    expect(screen.queryByTestId('physical-attack-option-list')).toBeNull();
    rightClick(foe);
    choose(/^Choose Melee Target$/);
    expect(screen.getByTestId('physical-attack-option-list')).toBeVisible();
    expect(sent()).toEqual([]);
  });
});

describe('the open menu', () => {
  const grid = () => screen.getByTestId('hex-grid');
  const press = (key: string) =>
    fireEvent.keyDown(document.activeElement!, { key });

  // The acting unit's orders are placed by their owners; the keys must work
  // on those as they do on the board's own items.
  describe.each(['an enemy', 'the acting unit'])('of %s', (whose) => {
    const openMenu = () => {
      const { me, foe } = mount('solo', GamePhase.Movement);
      return rightClick(whose === 'an enemy' ? foe : me);
    };

    it('moves with the arrows, Home and End', () => {
      const items = within(openMenu()).getAllByRole('menuitem');
      const last = items.length - 1;
      expect(items[0]).toHaveFocus();
      for (const [key, at] of [
        ['ArrowDown', 1],
        ['ArrowUp', 0],
        ['ArrowUp', last],
        ['ArrowDown', 0],
        ['End', last],
        ['Home', 0],
      ] as const) {
        press(key);
        expect(items[at]).toHaveFocus();
      }
    });

    it('closes on Escape and gives focus back to the hex grid', async () => {
      openMenu();
      press('Escape');
      expect(screen.queryByRole('menu')).toBeNull();
      await waitFor(() => expect(grid()).toHaveFocus());
    });
  });

  it('reaches every unit of a shared hex from one menu', () => {
    const { me } = mount('solo', GamePhase.Movement, playerId, true);
    const menu = rightClick(me);
    const other = within(menu).getByRole('menuitem', { name: /Also Here/ });
    const first = menu.getAttribute('aria-label');
    fireEvent.click(other);
    const now = screen.getByRole('menu').getAttribute('aria-label');
    expect(now).not.toBe(first);
    expect(now).toContain(other.querySelector('span')!.textContent);
    expect(screen.getAllByRole('menuitem')[0]).toHaveFocus();
    fireEvent.click(screen.getByRole('menuitem', { name: /Also Here/ }));
    expect(screen.getByRole('menu')).toHaveAttribute('aria-label', first);
  });

  it('opens from the keyboard on the hex grid', () => {
    mount('solo', GamePhase.Movement);
    grid().focus();
    fireEvent.keyDown(grid(), { key: 'F10', shiftKey: true });
    expect(screen.getByRole('menu')).toHaveAccessibleName('Orders for Leader');
  });

  it('closes on a press outside it', () => {
    const { me } = mount('solo', GamePhase.Movement);
    const menu = rightClick(me);
    fireEvent.pointerDown(within(menu).getAllByRole('menuitem')[0]);
    expect(menu).toBeInTheDocument();
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('closes when the server pauses the match', () => {
    const { me, peer, view } = mount('hosted', GamePhase.Movement);
    rightClick(me);
    view.rerender(
      <NetworkedGameSurface
        {...peer}
        status="paused"
        pausedInfo={{
          reason: 'peer-pending',
          pendingSlots: ['bravo-1'],
          graceRemainingMs: 30_000,
          pendingExpiresAtMs: null,
        }}
      />,
    );
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('has no axe violations', async () => {
    const { me } = mount('solo', GamePhase.Movement);
    expect(await axe(rightClick(me))).toHaveNoViolations();
  });
});
