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
import {
  GamePhase,
  GameSide,
  type IGameSession,
  type IHexCoordinate,
  type IUnitGameState,
} from '@/types/gameplay';
import { historicalBattleEvents } from '@/utils/gameplay/__tests__/historicalBattle';

const OWN = 'unit-player-1';
const ENEMY = 'unit-opponent-1';
const SECOND_ENEMY = 'unit-opponent-2';
// In the engine state but missing from the roster: its owner is unknown.
const UNLISTED = 'unit-unlisted';
const ENEMY_NAME = 'Hunchback HBK-4G';
const LAST_KNOWN_LABEL = 'Last Known: Not in Line of Sight';
// This enemy has never been observed. Its public opening hex is independent
// of its hidden live position at 2,0. Producer 3 fits it inside radius 5.
const CONTACTS = [
  { producer: 2, hex: '-2,-5' },
  { producer: 3, hex: '-2,-3' },
] as const;

function unseenEnemy(producer: 2 | 3): IGameSession {
  const session = fogSession();
  if (producer === 3) return session;
  const { houseRules: _rules, seed: _seed, ...config } = session.config;
  const { rangedRules: _values, ...currentState } = session.currentState;
  return {
    ...session,
    config,
    currentState,
    events: historicalBattleEvents(session.events),
  };
}
const LIVE_HEAT = 23;
const LIVE_AMMO = 7;

interface FogSessionOptions {
  readonly fogOfWar?: boolean;
  readonly enemyInView?: boolean;
  readonly phase?: GamePhase;
  readonly ownPosition?: IHexCoordinate;
  readonly ownSensorRange?: number;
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
  // Sensor range 1 keeps the enemy (4 hexes away) out of sight.
  ownSensorRange = 1,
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
      units: {
        [OWN]: {
          ...own,
          ...(ownPosition ? { position: ownPosition } : {}),
          sensorRange: enemyInView ? 10 : ownSensorRange,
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
        // Four hexes from the own unit (sensor range 1): out of sight if it
        // is an enemy.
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

describe('desktop tray with a fogged enemy selected', () => {
  it.each(CONTACTS)(
    'shows the producer $producer last-known contact instead of live state',
    ({ producer, hex }) => {
      renderLayout(unseenEnemy(producer), ENEMY);

      const tray = screen.getByTestId('record-sheet-panel');
      expectNoLiveEnemyState(tray);
      expect(within(tray).getByText(LAST_KNOWN_LABEL)).toBeInTheDocument();
      expect(tray).toHaveTextContent(ENEMY_NAME);
      expect(tray).toHaveTextContent(hex);
    },
  );
});

describe('narrow record-sheet drawer with a fogged enemy selected', () => {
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

  it.each(CONTACTS)(
    'shows the producer $producer last-known contact instead of the live record sheet',
    ({ producer, hex }) => {
      renderLayout(unseenEnemy(producer), ENEMY);
      fireEvent.click(screen.getByTestId('record-sheet-drawer-toggle'));

      const drawer = screen.getByTestId('record-sheet-drawer');
      expectNoLiveEnemyState(drawer);
      expect(within(drawer).getByText(LAST_KNOWN_LABEL)).toBeInTheDocument();
      expect(drawer).toHaveTextContent(ENEMY_NAME);
      expect(drawer).toHaveTextContent(hex);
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
    // (Southwest); sensor range 0 keeps the enemy out of sight.
    const session = fogSession({
      phase: GamePhase.PhysicalAttack,
      ownPosition: { q: 1, r: 1 },
      ownSensorRange: 0,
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

    // Never observed and not in GameCreated, so there is no ghost to draw.
    expect(screen.queryByTestId(`unit-token-${UNLISTED}`)).toBeNull();
  });

  it('drives no commands and no record sheet when selected under fog', () => {
    renderLayout(fogSession({ withUnlistedUnit: true }), UNLISTED);

    expect(standUpDisabledReason()).toHaveTextContent('No unit is active.');
    const tray = screen.getByTestId('record-sheet-panel');
    expect(within(tray).queryByTestId('record-sheet')).toBeNull();
    expect(within(tray).queryByTestId('inspector-target')).toBeNull();
  });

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

  afterEach(() => {
    // Unmount before resetting, so the reset re-renders no mounted layout.
    cleanup();
    useGameplayStore.getState().reset();
  });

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

describe('controls: full panels where the viewer may see the unit', () => {
  it('keeps the full record sheet and commands for an own unit under fog', () => {
    renderLayout(fogSession(), OWN);

    const tray = screen.getByTestId('record-sheet-panel');
    expect(within(tray).getByTestId('record-sheet')).toBeInTheDocument();
    expect(within(tray).getByTestId('heat-display')).toBeInTheDocument();
    expect(within(tray).queryByText(LAST_KNOWN_LABEL)).toBeNull();
    expect(standUpDisabledReason()).toHaveTextContent(
      'Unit is not prone or hull-down.',
    );
  });

  it('keeps the target inspector for a visible enemy under fog', () => {
    renderLayout(fogSession({ enemyInView: true }), ENEMY);

    const tray = screen.getByTestId('record-sheet-panel');
    expect(within(tray).getByTestId('inspector-target')).toBeInTheDocument();
    expect(
      within(tray).getByTestId('inspector-damage-band'),
    ).toBeInTheDocument();
    expect(within(tray).queryByText(LAST_KNOWN_LABEL)).toBeNull();
  });

  it('keeps the target inspector for a distant enemy when fog is off', () => {
    renderLayout(fogSession({ fogOfWar: false }), ENEMY);

    const tray = screen.getByTestId('record-sheet-panel');
    expect(within(tray).getByTestId('inspector-target')).toBeInTheDocument();
    expect(
      within(tray).getByTestId('inspector-damage-band'),
    ).toBeInTheDocument();
    expect(within(tray).queryByText(LAST_KNOWN_LABEL)).toBeNull();
  });
});
