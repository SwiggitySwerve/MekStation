/**
 * Side panels for a selected fogged enemy (2.7.12 S3).
 *
 * A fogged enemy (last-known or never observed) stays selectable so the
 * player can inspect the contact, but no panel may show its live state:
 * armour, structure, heat, ammo, posture, the live hex or its terrain. The
 * panels say plainly that the contact is out of sight. Own units, visible
 * enemies and fog-off matches keep their full panels.
 */
import '@testing-library/jest-dom';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';

import type { InteractiveSession } from '@/engine/InteractiveSession';

import {
  createDemoHeatSinks,
  createDemoMaxArmor,
  createDemoMaxStructure,
  createDemoPilotNames,
  createDemoSession,
  createDemoUnitSpas,
  createDemoWeapons,
} from '@/__fixtures__/gameplay';
import { GameplayLayout } from '@/components/gameplay/GameplayLayout';
import { createMinimalGrid } from '@/engine/GameEngine.helpers';
import { useGameplayStore } from '@/stores/useGameplayStore';
import { fogViewOf } from '@/testing/fogViewOf';
import {
  Facing,
  GamePhase,
  GameSide,
  type IGameSession,
  type IHexCoordinate,
  type IUnitGameState,
} from '@/types/gameplay';

import {
  BATTLE_KINDS,
  openUnitSheet,
} from './addInteractiveCombatCoreUI.smoke.test-helpers';

const OWN = 'unit-player-1';
const ENEMY = 'unit-opponent-1';
const SECOND_ENEMY = 'unit-opponent-2';
// In the engine state but missing from the roster: its owner is unknown.
const UNLISTED = 'unit-unlisted';
const ENEMY_NAME = 'Hunchback HBK-4G';
const LAST_KNOWN_LABEL = 'Last Known: Not in Line of Sight';
// Where this enemy was last seen, apart from its live position at 2,0.
const SEEN_AT = { q: -2, r: -3 };
const LIVE_HEAT = 23;
const LIVE_AMMO = 7;

interface FogSessionOptions {
  readonly fogOfWar?: boolean;
  readonly enemyInView?: boolean;
  readonly phase?: GamePhase;
  readonly ownPosition?: IHexCoordinate;
  readonly enemyPosition?: IHexCoordinate;
  /** Adds a second enemy one hex from the own unit, so it is in view. */
  readonly withVisibleSecondEnemy?: boolean;
  /** Adds a unit to the engine state that the roster does not list. */
  readonly withUnlistedUnit?: boolean;
  /** Live state overrides for the own unit and the enemy. */
  readonly ownState?: Partial<IUnitGameState>;
  readonly enemyState?: Partial<IUnitGameState>;
}

function fogSession({
  fogOfWar = true,
  enemyInView = false,
  phase = GamePhase.Movement,
  ownPosition,
  enemyPosition,
  withVisibleSecondEnemy = false,
  withUnlistedUnit = false,
  ownState,
  enemyState,
}: FogSessionOptions = {}): IGameSession {
  const base = createDemoSession();
  const own = base.currentState.units[OWN];
  const enemy = base.currentState.units[ENEMY];
  const enemyBinding = base.units.find((unit) => unit.id === ENEMY)!;
  const secondEnemy = withVisibleSecondEnemy
    ? {
        binding: { ...enemyBinding, id: SECOND_ENEMY, name: 'Locust LCT-1V' },
        state: {
          ...enemy,
          id: SECOND_ENEMY,
          position: {
            q: (ownPosition ?? own.position).q,
            r: (ownPosition ?? own.position).r + 1,
          },
        },
      }
    : null;
  return {
    ...base,
    units: secondEnemy ? [...base.units, secondEnemy.binding] : base.units,
    config: { ...base.config, fogOfWar },
    currentState: {
      ...base.currentState,
      phase,
      ...(fogOfWar && {
        fogView: {
          ...fogViewOf(
            {
              [ENEMY]: {
                seen: enemyInView,
                lastKnown: { position: SEEN_AT, facing: Facing.South },
              },
              ...(secondEnemy && { [SECOND_ENEMY]: { seen: true } }),
            },
            GameSide.Player,
          ),
          // The view names the acting unit in the phases that have one.
          activeUnitId: phase === GamePhase.Heat ? null : OWN,
        },
      }),
      units: {
        [OWN]: {
          ...own,
          ...(ownPosition ? { position: ownPosition } : {}),
          ...ownState,
        } as IUnitGameState,
        [ENEMY]: {
          ...enemy,
          ...(enemyPosition ? { position: enemyPosition } : {}),
          heat: LIVE_HEAT,
          ammo: { 'ac20-ammo': LIVE_AMMO },
          armor: { ...enemy.armor, center_torso: 1, left_torso: 1 },
          ...enemyState,
        },
        ...(secondEnemy ? { [SECOND_ENEMY]: secondEnemy.state } : {}),
        ...(withUnlistedUnit
          ? {
              [UNLISTED]: { ...enemy, id: UNLISTED, position: { q: 2, r: -2 } },
            }
          : {}),
      },
    },
  };
}

function interactiveSessionStub(session: IGameSession): InteractiveSession {
  const grid = createMinimalGrid(session.config.mapRadius);
  return {
    getGrid: () => grid,
    getMovementCapability: () => ({ walkMP: 4, runMP: 6, jumpMP: 0 }),
    declareWithdrawal: jest.fn(),
    concede: jest.fn(),
    isGameOver: () => false,
    getSession: () => session,
  } as unknown as InteractiveSession;
}

function renderLayout(
  session: IGameSession,
  selectedUnitId: string,
  interactiveSession?: InteractiveSession,
) {
  return render(
    <GameplayLayout
      session={session}
      selectedUnitId={selectedUnitId}
      onUnitSelect={jest.fn()}
      onAction={jest.fn()}
      isPlayerTurn={true}
      unitWeapons={createDemoWeapons()}
      maxArmor={createDemoMaxArmor()}
      maxStructure={createDemoMaxStructure()}
      pilotNames={createDemoPilotNames()}
      heatSinks={createDemoHeatSinks()}
      unitSpas={createDemoUnitSpas()}
      interactiveSession={interactiveSession}
      playerSide={GameSide.Player}
    />,
  );
}

function standUpDisabledReason(): HTMLElement | null {
  // Orders locked for the same reason share its one text.
  const reasonId = document
    .querySelector("[data-command-id='movement.stand']")
    ?.getAttribute('aria-describedby');
  return reasonId ? document.getElementById(reasonId) : null;
}

function expectNoLiveEnemyState(panel: HTMLElement): void {
  expect(within(panel).queryByTestId('record-sheet')).toBeNull();
  expect(within(panel).queryByTestId('heat-display')).toBeNull();
  expect(within(panel).queryByTestId('inspector-target')).toBeNull();
  expect(within(panel).queryByTestId('inspector-damage-band')).toBeNull();
  expect(within(panel).queryByTestId('inspector-status-flags')).toBeNull();
  // Text, labels and attributes alike: no live heat, ammo or live hex.
  const html = panel.innerHTML;
  expect(html).not.toContain(String(LIVE_HEAT));
  expect(html).not.toMatch(new RegExp(`\\b${LIVE_AMMO}\\b`));
  expect(html).not.toMatch(/(^|[^-\d])2,0\b/);
}

/** The battle with its turn order, and the sheet the player opens from it. */
function openSheet(
  session: IGameSession,
  selectedUnitId: string,
  unitId?: string,
): HTMLElement {
  useGameplayStore.setState({ session });
  renderLayout(session, selectedUnitId, interactiveSessionStub(session));
  return openUnitSheet(unitId);
}

afterEach(() => {
  // Unmount before resetting, so the reset re-renders no mounted layout.
  cleanup();
  useGameplayStore.getState().reset();
});

describe('sheet of a fogged enemy on a wide screen', () => {
  it.each(BATTLE_KINDS)(
    'shows the last-known contact instead of live state in %s',
    (_name, kind) => {
      const sheet = openSheet(kind(fogSession()), ENEMY, ENEMY);

      expectNoLiveEnemyState(
        within(sheet).getByTestId('tactical-unit-inspector'),
      );
      expect(within(sheet).queryByTestId('record-sheet')).toBeNull();
      expect(within(sheet).getByText(LAST_KNOWN_LABEL)).toBeVisible();
      expect(sheet).toHaveTextContent(ENEMY_NAME);
      expect(sheet).toHaveTextContent('-2,-3');
    },
  );
});

describe('sheet of a fogged enemy on a narrow screen', () => {
  const mmFn = window.matchMedia as jest.Mock;
  const originalImpl = mmFn.getMockImplementation();
  const originalInnerWidth = window.innerWidth;

  beforeEach(() => {
    mmFn.mockImplementation((query: string) => ({
      matches: /max-width:\s*1023/.test(query),
      media: query,
      onchange: null,
      addListener: jest.fn(),
      removeListener: jest.fn(),
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
      dispatchEvent: jest.fn(),
    }));
    Object.defineProperty(window, 'innerWidth', {
      writable: true,
      configurable: true,
      value: 800,
    });
  });

  afterEach(() => {
    if (originalImpl) {
      mmFn.mockImplementation(originalImpl);
    } else {
      mmFn.mockReset();
    }
    Object.defineProperty(window, 'innerWidth', {
      writable: true,
      configurable: true,
      value: originalInnerWidth,
    });
  });

  it.each([false, true])(
    'inspects a contact from the compact roster with visibility %s and keeps the camera chooser allied',
    (enemyInView) => {
      const base = fogSession({ enemyInView });
      const session = {
        ...base,
        currentState: { ...base.currentState, sequencedTurns: true as const },
      };
      useGameplayStore.setState({ session });
      const mounted = renderLayout(
        session,
        OWN,
        interactiveSessionStub(session),
      );
      try {
        const compact = screen.getByTestId('compact-battle');
        const panel = within(compact).getByTestId('compact-panel');
        const name = within(compact).getByTestId('compact-focus');
        expect(name).toHaveAccessibleName(/team roster/i);
        expect(name).toHaveAttribute('aria-expanded', 'false');
        expect(
          within(compact).queryByRole('button', { name: 'Team units' }),
        ).toBeNull();
        fireEvent.click(name);
        expect(name).toHaveAttribute('aria-expanded', 'true');
        expect(compact).not.toHaveAttribute('data-focus-unit');
        expect(panel).toHaveAttribute('data-battle-panel', 'team');
        expect(
          panel.querySelector('button[data-unit-id="' + OWN + '"]'),
        ).toBeVisible();
        expect(
          panel.querySelector('button[data-unit-id="' + ENEMY + '"]'),
        ).toBeNull();
        fireEvent.click(within(compact).getByTestId('compact-status'));
        const rail = within(panel).getByTestId('rail-unit-' + ENEMY);
        expect(rail).toBeVisible();
        fireEvent.click(rail);
        expect(panel).toHaveAttribute('data-battle-panel', 'unit');
        const sheet = within(panel).getByTestId('tactical-unit-inspector');
        if (enemyInView) {
          expect(within(sheet).getByTestId('inspector-target')).toBeVisible();
        } else {
          expect(within(sheet).getByText(LAST_KNOWN_LABEL)).toBeVisible();
          expectNoLiveEnemyState(sheet);
        }
        expect(compact).not.toHaveAttribute('data-focus-unit');
      } finally {
        mounted.unmount();
        useGameplayStore.setState({ session: null });
      }
    },
  );

  it.each(BATTLE_KINDS)(
    'shows the last-known contact instead of the live record sheet in %s',
    (_name, kind) => {
      const sheet = openSheet(kind(fogSession()), ENEMY, ENEMY);

      expect(screen.getByTestId('compact-battle')).toContainElement(sheet);
      expectNoLiveEnemyState(
        within(sheet).getByTestId('tactical-unit-inspector'),
      );
      expect(within(sheet).queryByTestId('record-sheet')).toBeNull();
      expect(within(sheet).getByText(LAST_KNOWN_LABEL)).toBeVisible();
      expect(sheet).toHaveTextContent(ENEMY_NAME);
      expect(sheet).toHaveTextContent('-2,-3');
    },
  );
});

describe('action dock with a fogged enemy selected', () => {
  it('offers no unit commands, so no reason reveals its live posture', () => {
    renderLayout(fogSession(), ENEMY);

    expect(standUpDisabledReason()).toHaveTextContent('No unit is active.');
  });

  it('opens no attack composer with its live heat', () => {
    const session = fogSession({ phase: GamePhase.WeaponAttack });
    renderLayout(session, ENEMY, interactiveSessionStub(session));

    expect(screen.queryByTestId('attack-intent-composer')).toBeNull();
    expect(screen.queryByTestId('attack-heat-ledger')).toBeNull();
  });

  it('marks no infeasible target from its live hex', () => {
    // The second enemy (-2,5) is 10 hexes from the enemy's live hex (3,-5),
    // beyond every weapon's long range; that verdict must not reach the
    // second enemy's token.
    const session = fogSession({
      phase: GamePhase.WeaponAttack,
      ownPosition: { q: -2, r: 4 },
      enemyPosition: { q: 3, r: -5 },
      withVisibleSecondEnemy: true,
    });
    renderLayout(session, ENEMY, interactiveSessionStub(session));

    expect(
      within(screen.getByTestId(`unit-token-${SECOND_ENEMY}`)).queryByTestId(
        'unit-attack-infeasible',
      ),
    ).toBeNull();
  });

  it('marks no own unit as a physical target from its live hex', () => {
    // Adjacent to the enemy's live hex (2,0), in its live front arc
    // (Southwest), but out of sight.
    const session = fogSession({
      phase: GamePhase.PhysicalAttack,
      ownPosition: { q: 1, r: 1 },
    });
    renderLayout(session, ENEMY, interactiveSessionStub(session));

    expect(
      within(screen.getByTestId(`unit-token-${OWN}`)).queryByTestId(
        'unit-valid-target-ring',
      ),
    ).toBeNull();
  });
});

describe('a unit the roster does not list (unknown owner)', () => {
  it('is treated as a hidden enemy under fog: no live token on the map', () => {
    renderLayout(fogSession({ withUnlistedUnit: true }), OWN);

    // The view has no contact for it, so there is no ghost to draw.
    expect(screen.queryByTestId(`unit-token-${UNLISTED}`)).toBeNull();
  });

  it('drives no commands when selected under fog', () => {
    renderLayout(fogSession({ withUnlistedUnit: true }), UNLISTED);

    expect(standUpDisabledReason()).toHaveTextContent('No unit is active.');
  });

  it.each(BATTLE_KINDS)(
    'opens no record sheet when selected under fog in %s',
    (_name, kind) => {
      // Heat has no acting unit, so the unit button follows the selection.
      const session = (fogOfWar: boolean) =>
        kind(
          fogSession({
            fogOfWar,
            withUnlistedUnit: true,
            phase: GamePhase.Heat,
          }),
        );
      const hidden = session(true);
      useGameplayStore.setState({ session: hidden });
      const mounted = renderLayout(
        hidden,
        UNLISTED,
        interactiveSessionStub(hidden),
      );
      expect(screen.getByTestId('compact-focus')).toBeVisible();
      expect(screen.queryByTestId('compact-unit')).toBeNull();
      fireEvent.click(screen.getByTestId('compact-status'));
      expect(screen.queryByTestId(`rail-unit-${UNLISTED}`)).toBeNull();
      expect(screen.queryByTestId('record-sheet')).toBeNull();
      expect(screen.queryByTestId('inspector-target')).toBeNull();
      mounted.unmount();

      const open = session(false);
      renderLayout(open, UNLISTED, interactiveSessionStub(open));
      expect(screen.getByTestId('compact-unit')).toBeVisible();
    },
  );

  it('is drawn as before when fog is off', () => {
    renderLayout(fogSession({ fogOfWar: false, withUnlistedUnit: true }), OWN);

    expect(screen.getByTestId(`unit-token-${UNLISTED}`)).toBeInTheDocument();
  });
});

describe('turn rail with a fogged enemy', () => {
  // The rail's activation order comes from the store's session, as on the
  // game page.
  function renderRail(session: IGameSession): void {
    useGameplayStore.setState({ session });
    renderLayout(session, OWN);
  }

  function railToken(unitId: string): HTMLElement {
    return screen.getByTestId(`rail-unit-${unitId}`);
  }

  it.each([
    ['prone', { prone: true }],
    ['shut down', { shutdown: true }],
    ['ejected', { hasEjected: true }],
    ['pilot unconscious', { pilotConscious: false }],
    ['destroyed', { destroyed: true }],
    ['withdrawing', { isWithdrawing: true }],
    ['retreated', { hasRetreated: true }],
  ] as const)('shows no live %s status for it', (_condition, enemyState) => {
    renderRail(fogSession({ enemyState }));

    // Turn order stays public; posture and condition do not.
    const token = railToken(ENEMY);
    expect(token).toHaveAttribute('data-status', 'upcoming');
    expect(token).toHaveAttribute('aria-label', `${ENEMY_NAME} — Pending`);
    expect(token).not.toHaveTextContent('Prone');
    expect(token).toBeEnabled();
  });

  it('keeps the live posture for an own unit under fog', () => {
    renderRail(fogSession({ ownState: { prone: true } }));

    expect(railToken(OWN)).toHaveTextContent('Prone');
  });

  it('keeps the live posture for a visible enemy under fog', () => {
    renderRail(fogSession({ enemyInView: true, enemyState: { prone: true } }));

    expect(railToken(ENEMY)).toHaveTextContent('Prone');
  });

  it('keeps the live condition for a distant enemy when fog is off', () => {
    renderRail(
      fogSession({ fogOfWar: false, enemyState: { destroyed: true } }),
    );

    expect(railToken(ENEMY)).toHaveAttribute('data-status', 'destroyed');
  });
});

describe.each(BATTLE_KINDS)(
  'controls: full panels where the viewer may see the unit, in %s',
  (_name, kind) => {
    it('keeps the full record sheet and commands for an own unit under fog', () => {
      const sheet = openSheet(kind(fogSession()), OWN);

      expect(within(sheet).getByTestId('record-sheet')).toBeVisible();
      expect(within(sheet).getByTestId('heat-display')).toBeInTheDocument();
      expect(within(sheet).queryByText(LAST_KNOWN_LABEL)).toBeNull();
      expect(standUpDisabledReason()).toHaveTextContent(
        'Unit is not prone or hull-down.',
      );
    });

    it.each([
      ['a visible enemy under fog', { enemyInView: true }],
      ['a distant enemy when fog is off', { fogOfWar: false }],
    ])('keeps the target inspector for %s', (_enemy, options) => {
      const sheet = openSheet(kind(fogSession(options)), ENEMY, ENEMY);

      expect(within(sheet).getByTestId('inspector-target')).toBeVisible();
      expect(
        within(sheet).getByTestId('inspector-damage-band'),
      ).toBeInTheDocument();
      expect(within(sheet).queryByText(LAST_KNOWN_LABEL)).toBeNull();
    });
  },
);
