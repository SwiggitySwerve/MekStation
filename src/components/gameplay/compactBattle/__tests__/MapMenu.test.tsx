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
  playerId,
  opponentId,
} from '@/lib/campaign/battle/__tests__/campaignBattleFixture';
import { type ICampaignBattle } from '@/lib/campaign/battle/campaignBattle';
import { toServerIntent } from '@/lib/multiplayer/gameIntentMap';
import { GamePhase, MovementType, Facing } from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { INFANTRY_PROTECTED } from '@/utils/gameplay/attackRefusal';
import { createMovementDeclaredEvent } from '@/utils/gameplay/gameEvents';
import { appendEvent } from '@/utils/gameplay/gameSessionEvents';
import { stampFoldRevision } from '@/utils/gameplay/gameState/foldRevision';
import { coordToKey } from '@/utils/gameplay/hexMath';
import { terrainStringFromFeatures } from '@/utils/gameplay/terrainEncoding';

import { SoloBattleBoard } from '../../soloBattle/SoloBattleBoard';
import { size, reach, solo, hosted } from './sharedBattle.test-helpers';

expect.extend(toHaveNoViolations);
jest.mock('next/router', () => ({ useRouter: () => ({ push: jest.fn() }) }));
beforeEach(() => size(1380, 860));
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

/** The enemy turned into infantry, with a building around it. */
function platoonInside(battle: ICampaignBattle): ICampaignBattle {
  const { session } = battle;
  const { units } = session.currentState;
  const foe = units[opponentId];
  const key = coordToKey(foe.position);
  const currentState = {
    ...session.currentState,
    units: {
      ...units,
      [opponentId]: { ...foe, unitType: UnitType.INFANTRY, unitHeight: 0 },
    },
    terrainOverrides: {
      [key]: {
        hex: foe.position,
        terrain: terrainStringFromFeatures([
          { type: TerrainType.Building, level: 1, constructionFactor: 40 },
        ]),
      },
    },
  };
  stampFoldRevision(currentState, session.events);
  return { ...battle, session: { ...session, currentState } };
}

/** The real board at the player's (or `actor`'s) activation in a phase. */
function mount(
  mode: (typeof MODES)[number],
  phase: GamePhase,
  actor = playerId,
  /** Changes the battle before it is shown. */
  arrange: (battle: ICampaignBattle) => ICampaignBattle = (battle) => battle,
) {
  const battle = arrange(reach(phase, actor));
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

/** Picks walk among the speeds and locks the drafted move in. */
function lockInWalk() {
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
    expect(offered()).toEqual([
      'remove-waypoint',
      'clear-move',
      'center',
      'pin',
    ]);
    choose(/^Remove Last Waypoint/);
    rightClick(ahead);
    expect(offered()).toEqual(['move', 'center', 'pin']);
    expect(sent()).toEqual([]);
  });

  it('clears the whole planned move at once, a posture included', () => {
    const { ahead, me, sent } = mount(mode, GamePhase.Movement);
    rightClick(ahead);
    choose(/^Move Here/);
    rightClick(me);
    choose(/^Evade/);
    expect(screen.getByTestId('undo-step')).toBeInTheDocument();
    rightClick(ahead);
    choose(/^Clear Planned Move/);
    expect(screen.queryByTestId('undo-step')).toBeNull();
    rightClick(ahead);
    expect(offered()).toEqual(['move', 'center', 'pin']);
    expect(sent()).toEqual([]);
  });

  it("offers the acting unit's posture orders", () => {
    const { me } = mount(mode, GamePhase.Movement);
    rightClick(me);
    expect(offered()).toEqual([
      'posture.HULL_DOWN',
      'posture.GO_PRONE',
      'posture.EVADE',
      'facing.order.shut-down',
      'inspect',
      'center',
      'pin',
    ]);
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

// Hosted only: the solo board folds its state from the events again.
it('says why an enemy platoon inside a building is no target', () => {
  const { foe } = mount(
    'hosted',
    GamePhase.WeaponAttack,
    playerId,
    platoonInside,
  );
  fireEvent.click(screen.getByTestId('lock-facing'));
  rightClick(foe);
  expect(
    screen.getByRole('menuitem', { name: /^Choose as Target/ }),
  ).toHaveTextContent(INFANTRY_PROTECTED);
});

describe.each(MODES)('%s attacks', (mode) => {
  it('focuses the enemy picked with Choose as Target', () => {
    const { foe, sent } = mount(mode, GamePhase.WeaponAttack);
    // A target waits for the facing.
    rightClick(foe);
    expect(offered()).toEqual(['inspect', 'center', 'pin']);
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    fireEvent.click(screen.getByTestId('lock-facing'));
    expect(screen.queryByTestId('compact-shot-modifiers')).toBeNull();
    expect(screen.queryByTestId('attack-focused-target')).toBeNull();
    rightClick(foe);
    choose(/^Choose as Target/);
    expect(screen.getByTestId('attack-focused-target')).toHaveAttribute(
      'data-target-id',
      opponentId,
    );
    expect(screen.queryByTestId('compact-targets')).toBeNull();
    // Already focused, so there is nothing left to choose.
    rightClick(foe);
    expect(offered()).toEqual(['inspect', 'center', 'pin']);
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    // The modifiers wait behind the info button.
    expect(screen.getByTestId('compact-shot-modifiers')).not.toBeVisible();
    fireEvent.click(screen.getByTestId('shot-details'));
    expect(screen.getByTestId('compact-shot-modifiers')).toBeVisible();
    expect(sent()).toEqual([]);
  });

  it('opens the melee orders on the enemy chosen for melee', () => {
    const { foe, sent } = mount(mode, GamePhase.PhysicalAttack);
    const loneEnemy = screen.getByTestId(
      'physical-attack-target-' + opponentId,
    );
    expect(loneEnemy).toBeChecked();
    expect(sent()).toEqual([]);
    rightClick(foe);
    choose(/^Choose Melee Target$/);
    expect(screen.queryByRole('menu')).toBeNull();
    expect(
      screen.getByTestId('physical-attack-target-' + opponentId),
    ).toBeChecked();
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
    const { me } = mount('solo', GamePhase.Movement, playerId, inFoesHex);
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
