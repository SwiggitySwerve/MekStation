import '@/lib/p2p/localBattleHost';
import 'fake-indexeddb/auto';
import '@testing-library/jest-dom';
import type React from 'react';

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { IDBFactory } from 'fake-indexeddb';

import type { IAdaptedUnit } from '@/engine/types';

jest.mock('@/engine/adapters/CompendiumAdapter', () => {
  const mockAdaptUnit = jest.fn();
  return {
    adaptUnit: mockAdaptUnit,
    __mockAdaptUnit: mockAdaptUnit,
  };
});

import type { InteractiveSession } from '@/engine/InteractiveSession';

import { ConcedeButton } from '@/components/gameplay/ConcedeButton';
import { GameplayLayout } from '@/components/gameplay/GameplayLayout';
import { GameEngine } from '@/engine/GameEngine';
import { matchLogStorage } from '@/lib/p2p/matchLogStorage';
import { useGameSessionCallbacks } from '@/pages-modules/gameplay/games/gameSessionPage.helpers';
import { useGmTacticalInterventionSurface } from '@/pages-modules/gameplay/games/gmTacticalInterventionSurface';
import {
  useGameplaySelector,
  useGameplayStore,
} from '@/stores/useGameplayStore';
import { useTacticalSettingsStore } from '@/stores/useTacticalSettingsStore';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  GameStatus,
  LockState,
  MovementType,
  type IGameSession,
  type IGameUnit,
} from '@/types/gameplay';
import { MEK_AIMED_LOCATIONS } from '@/types/gameplay/CombatLocationTypes';
import { plural } from '@/utils/formatting/plural';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSession';
import { derivePostBattleReport } from '@/utils/gameplay/postBattleReport';

import { makeWeapon } from './weapon.test-helpers';

const adapterModule = jest.requireMock(
  '@/engine/adapters/CompendiumAdapter',
) as {
  __mockAdaptUnit: jest.Mock;
};
const mockAdaptUnit = adapterModule.__mockAdaptUnit;

const MAP_RADIUS = 5;

if (typeof globalThis.structuredClone === 'undefined') {
  Object.defineProperty(globalThis, 'structuredClone', {
    value: <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T,
    writable: true,
    configurable: true,
  });
}

function makeAdaptedUnit(id: string, side: GameSide): IAdaptedUnit {
  // The seeded volley can hit any location. Supply a complete test unit
  // so the persisted damage event always has both remaining values.
  const locations = MEK_AIMED_LOCATIONS.filter((l) => l !== 'center_leg');
  const points = (value: number) =>
    Object.fromEntries(locations.map((location) => [location, value]));
  return {
    id,
    side,
    position: side === GameSide.Player ? { q: -2, r: 5 } : { q: 2, r: -5 },
    facing: side === GameSide.Player ? Facing.North : Facing.South,
    heat: 0,
    movementThisTurn: MovementType.Stationary,
    hexesMovedThisTurn: 0,
    heatSinks: 20,
    heatSinkType: 'single',
    armor: points(31),
    structure: points(21),
    startingInternalStructure: points(21),
    destroyedLocations: [],
    destroyedEquipment: [],
    ammo: {},
    pilotWounds: 0,
    pilotConscious: true,
    destroyed: false,
    lockState: LockState.Pending,
    tonnage: 65,
    weapons: [
      makeWeapon(`${id}-medium-laser`),
      makeWeapon(`${id}-medium-laser-2`),
    ],
    walkMP: 4,
    runMP: 6,
    jumpMP: 0,
  };
}

function makeGameUnits(): readonly IGameUnit[] {
  return [
    {
      id: 'atlas-as7-d',
      name: 'Atlas',
      side: GameSide.Player,
      unitRef: 'atlas-as7-d',
      pilotRef: 'pilot-player',
      gunnery: 4,
      piloting: 5,
    },
    {
      id: 'marauder-mad-3r',
      name: 'Marauder',
      side: GameSide.Opponent,
      unitRef: 'marauder-mad-3r',
      pilotRef: 'pilot-opponent',
      gunnery: 4,
      piloting: 5,
    },
  ];
}

function makeInteractiveSession(sequencedTurns = false): InteractiveSession {
  // A recoverable local battle records initiative dice as the player advances.
  return new GameEngine({
    mapRadius: MAP_RADIUS,
    sequencedTurns,
    turnLimit: 30,
    seed: 42,
  }).createInteractiveSession(
    [makeAdaptedUnit('atlas-as7-d', GameSide.Player)],
    [makeAdaptedUnit('marauder-mad-3r', GameSide.Opponent)],
    makeGameUnits(),
  );
}

function installFreshIndexedDB(): void {
  matchLogStorage.close();
  Object.defineProperty(globalThis, 'indexedDB', {
    value: new IDBFactory(),
    writable: true,
    configurable: true,
  });
}

async function persistSessionLog(session: IGameSession): Promise<void> {
  const writes = session.events.map((event) =>
    matchLogStorage.appendEvent(session.id, event),
  );
  await matchLogStorage.flushPendingWrites();
  await Promise.all(writes);
}

function StoreBackedGameplayLayout({
  shellMode = 'combat',
}: {
  readonly shellMode?: 'combat' | 'gm';
}): React.ReactElement | null {
  const session = useGameplaySelector((state) => state.session);
  const selectedUnitId = useGameplaySelector(
    (state) => state.ui.selectedUnitId,
  );
  const setSession = useGameplaySelector((state) => state.setSession);
  const interactiveSession = useGameplaySelector(
    (state) => state.interactiveSession,
  );
  const interactivePhase = useGameplaySelector(
    (state) => state.interactivePhase,
  );
  const unitWeapons = useGameplaySelector((state) => state.unitWeapons);
  const maxArmor = useGameplaySelector((state) => state.maxArmor);
  const maxStructure = useGameplaySelector((state) => state.maxStructure);
  const pilotNames = useGameplaySelector((state) => state.pilotNames);
  const heatSinks = useGameplaySelector((state) => state.heatSinks);
  const unitSpas = useGameplaySelector((state) => state.unitSpas);
  const gmIntervention = useGmTacticalInterventionSurface({
    enabled: shellMode === 'gm',
    session,
    interactiveSession,
    setSession,
  });
  const { handleInteractiveAction, handleTokenClick } = useGameSessionCallbacks(
    {
      routeId: session?.id ?? null,
      isInteractive: Boolean(interactiveSession),
      phase: session?.currentState.phase,
      selectedUnitId,
      session,
    },
  );

  if (!session) return null;

  return (
    <GameplayLayout
      session={session}
      selectedUnitId={selectedUnitId}
      planningPanel={
        session.currentState.phase === GamePhase.PhysicalAttack ? (
          <div data-testid="physical-plan">Choose melee</div>
        ) : undefined
      }
      onUnitSelect={handleTokenClick}
      onAction={handleInteractiveAction}
      isPlayerTurn={true}
      unitWeapons={unitWeapons}
      maxArmor={maxArmor}
      maxStructure={maxStructure}
      pilotNames={pilotNames}
      heatSinks={heatSinks}
      unitSpas={unitSpas}
      interactivePhase={interactivePhase}
      interactiveSession={interactiveSession ?? undefined}
      playerSide={GameSide.Player}
      shellMode={shellMode}
      gmIntervention={gmIntervention}
    />
  );
}

function renderAdoptedSession(
  interactiveSession: InteractiveSession,
  shellMode: 'combat' | 'gm' = 'combat',
): ReturnType<typeof render> {
  useGameplayStore.getState().setInteractiveSession(interactiveSession);
  return render(<StoreBackedGameplayLayout shellMode={shellMode} />);
}

function clickSinglePlayerAdvance(): void {
  fireEvent.click(screen.getByTestId('sp-advance-phase-button'));
}

const WIDE = 1440;
const PHONE = 390;

/** Render at a real desktop or phone size and restore the window afterwards. */
function atWindow(width: number, height: number, run: () => void): void {
  const prior = { width: window.innerWidth, height: window.innerHeight };
  const set = (w: number, h: number) => {
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      writable: true,
      value: w,
    });
    Object.defineProperty(window, 'innerHeight', {
      configurable: true,
      writable: true,
      value: h,
    });
  };
  try {
    set(width, height);
    run();
  } finally {
    set(prior.width, prior.height);
  }
}

/** Wide and small screens share every control id; only the root differs. */
function expectSharedBattle(width: number): void {
  const wide = width >= 1024;
  expect(
    screen.getByTestId(wide ? 'desktop-battle' : 'compact-battle'),
  ).toBeVisible();
  expect(
    screen.queryByTestId(wide ? 'compact-battle' : 'desktop-battle'),
  ).toBeNull();
  expect(
    Array.from(document.querySelectorAll('[data-testid^="desktop-"]')).map(
      (node) => node.getAttribute('data-testid'),
    ),
  ).toEqual(wide ? ['desktop-battle'] : []);
}

/** The always-reachable Pass beside the order on the board. */
function boardPass(): HTMLElement {
  const host = screen.getByTestId('compact-pass');
  expect(host).toBeVisible();
  expect(screen.getByTestId('hex-map-container')).toContainElement(host);
  return within(host).getByRole('button', { name: 'Pass Activation' });
}

/** Keep the shooting fixture two hexes apart to avoid the early melee window. */
function reachAttackPhase(
  phase: GamePhase.WeaponAttack | GamePhase.PhysicalAttack,
  movement: MovementType,
): InteractiveSession {
  const host = makeInteractiveSession(true);
  host.advancePhase();
  host.advancePhase(GameSide.Player);
  host.applyMovement(
    'atlas-as7-d',
    { q: -2, r: movement === MovementType.Evade ? 0 : 1 },
    Facing.North,
    movement,
  );
  host.applyMovement(
    'marauder-mad-3r',
    { q: -2, r: -1 },
    Facing.South,
    MovementType.Walk,
  );
  host.advancePhase();
  if (phase === GamePhase.PhysicalAttack) {
    host.passActivation('atlas-as7-d');
    host.passActivation('marauder-mad-3r');
    host.advancePhase();
  }
  expect(host.getState().phase).toBe(phase);
  expect(host.getActiveUnitId()).toBe('atlas-as7-d');
  return host;
}

// These tests press each step themselves.
beforeEach(() => useTacticalSettingsStore.getState().setAutomaticSteps(false));
afterEach(() => useTacticalSettingsStore.getState().resetToDefaults());

/** Walks the Atlas one hex north from its start. */
function walkAtlasNorth(session: InteractiveSession): void {
  session.applyMovement(
    'atlas-as7-d',
    { q: -2, r: 4 },
    Facing.North,
    MovementType.Walk,
    [
      { q: -2, r: 5 },
      { q: -2, r: 4 },
    ],
  );
}

describe('fix-battle-phase-progression Task Group 2', () => {
  beforeEach(() => {
    mockAdaptUnit.mockImplementation(
      (unitRef: string, options: { side?: GameSide } = {}) =>
        makeAdaptedUnit(unitRef, options.side ?? GameSide.Player),
    );
    installFreshIndexedDB();
    useGameplayStore.getState().reset();
  });

  afterEach(() => {
    cleanup();
    useGameplayStore.getState().reset();
    matchLogStorage.close();
    jest.restoreAllMocks();
  });

  it.each([
    [GameSide.Player, GameSide.Opponent],
    [GameSide.Opponent, GameSide.Player],
  ])(
    'adopts the terminal concession before navigation for %s',
    async (side, winner) => {
      const nativeConfirm = jest.spyOn(window, 'confirm');
      const battle = makeInteractiveSession();
      useGameplayStore.getState().setInteractiveSession(battle);
      const before = battle.getSession();
      await persistSessionLog(before);
      const navigationSnapshots: IGameSession[] = [];
      const navigate = jest.fn(() => {
        const snapshot = useGameplayStore.getState().session;
        if (snapshot) navigationSnapshots.push(snapshot);
      });
      render(
        <ConcedeButton
          interactiveSession={battle}
          sessionId={before.id}
          playerSide={side}
          onNavigate={navigate}
        />,
      );

      fireEvent.click(screen.getByTestId('concede-button'));
      fireEvent.click(screen.getByTestId('concede-cancel'));
      expect(battle.getSession()).toBe(before);
      expect(useGameplayStore.getState().session).toBe(before);
      expect(navigationSnapshots).toHaveLength(0);

      fireEvent.click(screen.getByTestId('concede-button'));
      fireEvent.click(screen.getByTestId('concede-confirm'));

      expect(navigationSnapshots).toHaveLength(1);
      const completed = navigationSnapshots[0];
      if (!completed)
        throw new Error('expected the navigated session snapshot');
      expect(completed.currentState.status).toBe(GameStatus.Completed);
      expect(completed.currentState.result).toEqual({
        winner,
        reason: 'concede',
      });
      expect(completed.events.slice(0, before.events.length)).toEqual(
        before.events,
      );
      expect(
        completed.events.filter(
          (event) => event.type === GameEventType.GameEnded,
        ),
      ).toHaveLength(1);
      expect(derivePostBattleReport(completed)).toMatchObject({
        winner,
        reason: 'concede',
      });
      expect(navigate).toHaveBeenCalledWith(
        `/gameplay/games/${before.id}/victory`,
      );

      await matchLogStorage.flushPendingWrites();
      const persisted = await matchLogStorage.getEventsForMatch(before.id);
      const recovered = hydrateGameSessionFromEvents(before.id, persisted);
      expect(recovered.currentState.result).toEqual({
        winner,
        reason: 'concede',
      });
      expect(recovered.events).toEqual(completed.events);
      expect(nativeConfirm).not.toHaveBeenCalled();
    },
  );

  it('adopts polled completion before navigation through the same store owner', () => {
    jest.useFakeTimers();
    const battle = makeInteractiveSession();
    useGameplayStore.getState().setInteractiveSession(battle);
    const navigationSnapshots: IGameSession[] = [];
    render(
      <ConcedeButton
        interactiveSession={battle}
        sessionId={battle.getSession().id}
        playerSide={GameSide.Player}
        onNavigate={() => {
          const snapshot = useGameplayStore.getState().session;
          if (snapshot) navigationSnapshots.push(snapshot);
        }}
      />,
    );
    const before = battle.getSession();
    act(() => {
      battle.concede(GameSide.Opponent);
      jest.advanceTimersByTime(50);
    });
    expect(navigationSnapshots).toHaveLength(1);
    expect(navigationSnapshots[0]?.currentState.result).toEqual({
      winner: GameSide.Player,
      reason: 'concede',
    });
    expect(
      navigationSnapshots[0]?.events.slice(0, before.events.length),
    ).toEqual(before.events);
    jest.useRealTimers();
  });

  it('refuses a stale concession component after another match owns the store', () => {
    const battle = makeInteractiveSession();
    useGameplayStore.getState().setInteractiveSession(battle);
    const navigate = jest.fn();
    render(
      <ConcedeButton
        interactiveSession={battle}
        sessionId={battle.getSession().id}
        playerSide={GameSide.Player}
        onNavigate={navigate}
      />,
    );
    fireEvent.click(screen.getByTestId('concede-button'));
    const other = makeInteractiveSession();
    act(() => useGameplayStore.getState().setInteractiveSession(other));
    const owned = useGameplayStore.getState().session;
    const before = battle.getSession();
    fireEvent.click(screen.getByTestId('concede-confirm'));
    expect(useGameplayStore.getState().session).toBe(owned);
    expect(battle.getSession()).toBe(before);
    expect(navigate).not.toHaveBeenCalled();
  });

  it('shows the winning decision, waits for both movements and clears arrows only once movement locks', () => {
    atWindow(WIDE, 900, () => {
      const host = makeInteractiveSession(true);
      renderAdoptedSession(host);
      expectSharedBattle(WIDE);
      expect(screen.getByTestId('sp-advance-phase-button')).toHaveTextContent(
        'Roll Initiative',
      );
      expect(screen.getByTestId('compact-controls')).toContainElement(
        screen.getByTestId('sp-advance-phase-button'),
      );
      // Nobody is acting yet, so there is no order and nothing to pass.
      expect(screen.queryByTestId('compact-orders')).toBeNull();
      expect(screen.queryByTestId('compact-pass')).toBeNull();
      clickSinglePlayerAdvance();
      expect(
        screen.getByRole('region', { name: 'Initiative order' }),
      ).toBeVisible();
      expect(screen.queryByTestId('sp-advance-phase-button')).toBeNull();
      expect(screen.queryByTestId('compact-orders')).toBeNull();
      expect(screen.queryByTestId('compact-pass')).toBeNull();
      if (host.getState().initiativeWinner === GameSide.Player)
        fireEvent.click(screen.getByRole('button', { name: 'Go first' }));
      else act(() => useGameplayStore.getState().runAITurn());
      expect(host.getState().firstMover).toBe(GameSide.Player);
      const status = screen.getByTestId('compact-status');
      expect(status).toHaveTextContent('Movement');
      expect(status).toHaveAttribute('aria-describedby');
      // While the local unit acts, the board holds its order and one Pass in
      // place of the phase advance.
      const pass = boardPass();
      expect(pass).toBeEnabled();
      expect(
        pass.querySelector('[data-icon-name="skip-forward"]'),
      ).toBeVisible();
      expect(
        screen.getAllByRole('button', { name: 'Pass Activation' }),
      ).toEqual([pass]);
      expect(screen.getByTestId('compact-orders')).toBeVisible();
      expect(screen.queryByTestId('sp-advance-phase-button')).toBeNull();
      expect(screen.queryByText(/Alternate moves/)).toBeNull();
      act(() => {
        walkAtlasNorth(host);
        useGameplayStore.getState().setSession(host.getSession());
      });
      expect(screen.getByTestId('movement-arrow')).toHaveAttribute(
        'data-from',
        '-2,5',
      );
      // With the opponent still to move, the pill explains the wait and the
      // local Pass and order give way to the blocked advance.
      expect(screen.queryByTestId('compact-pass')).toBeNull();
      expect(screen.queryByTestId('compact-orders')).toBeNull();
      expect(screen.getByTestId('sp-advance-phase-button')).toBeDisabled();
      const reason = screen.getByTestId('sp-advance-phase-button-reasons');
      expect(reason.textContent).toMatch(/\S/);
      expect(status).toHaveAccessibleDescription(reason.textContent!);
      // The opponent still owes a move. The completed ally stays under its side.
      fireEvent.click(status);
      expect(status).toHaveAttribute('aria-expanded', 'true');
      const order = screen.getByTestId('compact-panel');
      expect(order).toHaveAttribute('data-battle-panel', 'roster');
      const roster = within(order);
      expect(roster.getByTestId('rail-unit-marauder-mad-3r')).toBeVisible();
      expect(roster.queryByTestId('rail-unit-atlas-as7-d')).toBeNull();
      fireEvent.click(roster.getByRole('button', { name: 'Allied 1' }));
      expect(roster.getByTestId('rail-unit-atlas-as7-d')).toBeVisible();
      expect(roster.queryByTestId('rail-unit-marauder-mad-3r')).toBeNull();
      fireEvent.click(status);
      expect(order).not.toHaveAttribute('data-battle-panel');
      act(() => useGameplayStore.getState().runAITurn('marauder-mad-3r'));
      expect(screen.getByTestId('sp-advance-phase-button')).toBeEnabled();
      expect(
        screen.getAllByTestId('movement-arrow').length,
      ).toBeGreaterThanOrEqual(1);
      expect(host.getState().phase).toBe(GamePhase.Movement);
      clickSinglePlayerAdvance();
      expect(host.getState().phase).toBe(GamePhase.WeaponAttack);
      expect(screen.queryByTestId('movement-arrow')).toBeNull();
      expect(screen.getByTestId('compact-status').title).toMatch(
        /All shots take effect together/,
      );
      expectSharedBattle(WIDE);
      const beforeHold = host.getSession().events.length;
      fireEvent.click(screen.getByRole('button', { name: 'Hold Fire' }));
      expect(
        host
          .getSession()
          .events.slice(beforeHold)
          .map((event) => event.type),
      ).toEqual([GameEventType.AttackLocked]);
      expect(host.getState().units['atlas-as7-d'].lockState).toBe(
        LockState.Locked,
      );
    });
  });
  it.each([
    [PHONE, GamePhase.WeaponAttack],
    [WIDE, GamePhase.WeaponAttack],
    [PHONE, GamePhase.PhysicalAttack],
    [WIDE, GamePhase.PhysicalAttack],
  ] as const)(
    'offers an explained pass after evading at %ipx in %s',
    (width, phase) => {
      atWindow(width, width === WIDE ? 900 : 844, () => {
        const id = 'atlas-as7-d';
        // End adjacent so the evader has an activation in regular melee, too.
        const host = reachAttackPhase(phase, MovementType.Evade);
        expect(host.getState().units[id].isEvading).toBe(true);
        renderAdoptedSession(host);
        expectSharedBattle(width);
        const panel = screen.getByTestId('compact-panel');
        const explanation = () =>
          within(screen.getByTestId('compact-panel')).getByText(
            /Evading units cannot attack.*Pass/,
          );
        const melee = phase === GamePhase.PhysicalAttack;
        // Shooting has no Orders sheet. Melee keeps one that says why.
        if (melee) {
          expect(screen.getByTestId('compact-orders')).toHaveAccessibleName(
            'Melee Orders',
          );
        } else expect(screen.queryByTestId('compact-orders')).toBeNull();
        // The one Pass stands on the board and says why, at every size.
        expect(screen.getByTestId('compact-pass')).toHaveTextContent(/Evading/);
        const pass = boardPass();
        if (width === WIDE) {
          const status = screen.getByTestId('compact-status');
          fireEvent.click(status);
          expect(screen.getByTestId('compact-panel')).toHaveAttribute(
            'data-battle-panel',
            'roster',
          );
          expect(explanation()).toBeVisible();
          fireEvent.click(status);
          expect(panel).not.toHaveAttribute('data-battle-panel');
        } else if (melee) {
          fireEvent.click(screen.getByTestId('compact-orders'));
          expect(panel).toHaveAttribute('data-battle-panel', 'orders');
          expect(explanation()).toBeVisible();
        }
        expect(
          screen.getAllByRole('button', { name: 'Pass Activation' }),
        ).toEqual([pass]);
        expect(pass).toBeEnabled();
        // No wheel, composer, melee plan or modal is offered to an evader.
        expect(screen.queryByTestId('attack-intent-composer')).toBeNull();
        expect(screen.queryByTestId('attack-weapon-palette')).toBeNull();
        expect(screen.queryByTestId('volley-fire-button')).toBeNull();
        expect(screen.queryByTestId('physical-plan')).toBeNull();
        expect(screen.queryByRole('dialog')).toBeNull();
        fireEvent.click(pass);
        expect(host.getState().units[id].lockState).toBe(LockState.Locked);
        expect(screen.queryByText(/Evading units cannot attack/)).toBeNull();
        expect(screen.queryByTestId('compact-pass')).toBeNull();
        expect(
          host
            .getSession()
            .events.some((e) => e.type === GameEventType.AttackDeclared),
        ).toBe(false);
      });
    },
  );

  it.each([WIDE, PHONE])(
    'fires from the weapon wheel and a chosen target at %ipx, then reviews the shots without a modal',
    (width) => {
      atWindow(width, width === WIDE ? 900 : 844, () => {
        const id = 'atlas-as7-d';
        const host = reachAttackPhase(
          GamePhase.WeaponAttack,
          MovementType.Walk,
        );
        renderAdoptedSession(host);
        expectSharedBattle(width);
        const controls = screen.getByTestId('compact-controls');
        const composer = screen.getByTestId('attack-intent-composer');
        // Shooting lives on the board: no Orders sheet and no dialog.
        expect(controls).toContainElement(composer);
        expect(composer).toBeVisible();
        expect(screen.getByTestId('compact-panel')).not.toContainElement(
          composer,
        );
        expect(screen.queryByRole('dialog')).toBeNull();
        expect(screen.queryByTestId('compact-orders')).toBeNull();
        expect(screen.queryByTestId('movement-lock-in-btn')).toBeNull();
        const fire = () => screen.getByTestId('volley-fire-button');
        // The torso comes first at every width.
        expect(screen.queryByTestId('volley-fire-button')).toBeNull();
        expect(screen.queryByTestId('attack-weapon-palette')).toBeNull();
        fireEvent.click(screen.getByTestId('lock-facing'));
        expect(screen.queryByTestId('attack-twist-control')).toBeNull();
        expect(fire()).toHaveAccessibleName('Fire');
        expect(fire()).toBeDisabled();
        // Hold Fire already ends an empty activation. A second Pass here
        // would let a miss on the torso controls throw the shot away.
        expect(screen.getByRole('button', { name: 'Hold Fire' })).toBeEnabled();
        expect(
          screen.queryByRole('button', { name: 'Pass Activation' }),
        ).toBeNull();

        // Every weapon that reaches the picked enemy is ordered with it.
        fireEvent.click(screen.getByTestId('target-list-toggle'));
        fireEvent.click(
          within(screen.getByTestId('compact-targets')).getByRole('button', {
            name: /^Marauder,/,
          }),
        );
        const ordered = useGameplayStore.getState().attackIntent.assignments;
        expect(ordered.length).toBeGreaterThan(0);
        // An order is no shot yet.
        expect(
          host
            .getSession()
            .events.some((e) => e.type === GameEventType.AttackDeclared),
        ).toBe(false);
        {
          expect(
            screen.getByTestId('compact-shot-modifiers'),
          ).not.toBeVisible();
          fireEvent.click(screen.getByTestId('shot-details'));
        }
        expect(screen.getByTestId('compact-shot-modifiers')).toBeVisible();
        fireEvent.click(screen.getByTestId('compact-panel-close'));
        // Only the chosen mount's preview belongs on the board. The full
        // loadout's range and damage badges would cover its target number.
        expect(screen.getByTestId('cover-shot-preview-need')).toBeVisible();
        expect(
          screen.queryAllByTestId(/^hex-combat-(badge|impact-badge)-/),
        ).toHaveLength(0);
        expect(fire()).toBeVisible();
        expect(fire()).toHaveAccessibleName(`Fire ${ordered.length} weapons`);
        expect(fire()).toBeEnabled();
        expect(fire()).toHaveTextContent(String(ordered.length));
        expect(
          screen.getByRole('button', { name: 'Undo last order' }),
        ).toBeEnabled();
        expect(
          screen.queryByRole('button', {
            name: /^(Hold Fire|Pass Activation)$/,
          }),
        ).toBeNull();
        expect(screen.queryByRole('dialog')).toBeNull();
        expect(host.getState().units[id].lockState).not.toBe(LockState.Locked);

        fireEvent.click(fire());
        expect(host.getState().units[id].lockState).toBe(LockState.Locked);
        // One attack on the one enemy, with every ordered weapon in it.
        const attacks = host
          .getSession()
          .events.filter(
            (event) => event.type === GameEventType.AttackDeclared,
          );
        expect(attacks).toHaveLength(1);
        expect(attacks[0].payload).toMatchObject({
          weapons: ordered.map(({ weaponId }) => weaponId),
        });
        expect(screen.queryByTestId('volley-fire-button')).toBeNull();
        expect(screen.queryByRole('dialog')).toBeNull();

        // Once both sides have shot, the same board offers the review.
        expect(host.getActiveUnitId()).toBe('marauder-mad-3r');
        act(() => {
          host.passActivation('marauder-mad-3r');
          host.advancePhase();
          useGameplayStore.getState().setSession(host.getSession());
        });
        expect(host.getState().phase).not.toBe(GamePhase.WeaponAttack);
        const review = screen.getByRole('button', {
          name: `Review ${plural(ordered.length, 'shot')}`,
        });
        expect(controls).toContainElement(review);
        expect(review).toHaveAttribute('aria-expanded', 'false');
        expect(screen.queryByTestId('shot-outcome')).toBeNull();
        fireEvent.click(review);
        expect(review).toHaveAttribute('aria-expanded', 'true');
        const results = screen.getByRole('region', {
          name: 'Shooting Results',
        });
        expect(controls).toContainElement(results);
        expect(within(results).getByTestId('shot-outcome')).toBeVisible();
        expect(
          within(results).getByTestId('shooting-review-position'),
        ).toHaveTextContent(new RegExp(`^1 of ${ordered.length}$`));
        expect(results).toHaveTextContent(/Atlas/);
        expect(screen.queryByRole('dialog')).toBeNull();
        fireEvent.click(review);
        expect(review).toHaveAttribute('aria-expanded', 'false');
        expect(screen.queryByTestId('shot-outcome')).toBeNull();
        expectSharedBattle(width);
      });
    },
  );

  it('advances a fresh Initiative session to Movement through the phase control', () => {
    const interactiveSession = makeInteractiveSession();
    renderAdoptedSession(interactiveSession);

    const advance = screen.getByTestId('sp-advance-phase-button');
    expect(screen.getByTestId('phase-name')).toHaveTextContent('Initiative');
    expect(advance).toBeEnabled();
    expect(advance).toHaveTextContent('Roll Initiative & Begin');

    clickSinglePlayerAdvance();

    const advanced = useGameplayStore.getState().session;
    expect(advanced?.currentState.phase).toBe(GamePhase.Movement);
    expect(advanced?.currentState.initiativeWinner).toBeDefined();
    expect(advanced?.currentState.firstMover).toBeDefined();
    expect(screen.getByTestId('phase-name')).toHaveTextContent('Movement');
    expect(screen.getByTestId('compact-status').title).toMatch(
      /^Round 1\nYour side goes first/,
    );
    expect(screen.getByTestId('rail-unit-atlas-as7-d')).toBeInTheDocument();
    expect(screen.getByTestId('rail-unit-marauder-mad-3r')).toBeInTheDocument();
    // Nothing advances past a unit that still has to act.
    expect(screen.queryByTestId('sp-advance-phase-button')).toBeNull();
    expect(screen.getByTestId('compact-pending')).toHaveTextContent('2 Left');
    expect(screen.getByTestId('compact-controls')).toHaveTextContent(
      'Atlas: movement; Marauder: movement',
    );

    expect(() => walkAtlasNorth(interactiveSession)).not.toThrow();
  });

  it('advances completed movement into the weapon phase in one press', () => {
    const confirm = jest.spyOn(window, 'confirm').mockReturnValue(false);
    const interactiveSession = makeInteractiveSession();
    renderAdoptedSession(interactiveSession);
    clickSinglePlayerAdvance();

    act(() => {
      interactiveSession.runAITurn(GameSide.Opponent);
      walkAtlasNorth(interactiveSession);
      useGameplayStore.getState().setSession(interactiveSession.getSession());
    });
    expect(screen.getByTestId('sp-advance-phase-button')).toBeEnabled();

    clickSinglePlayerAdvance();

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(confirm).not.toHaveBeenCalled();
    expect(interactiveSession.getState().phase).toBe(GamePhase.WeaponAttack);
    expect(screen.getByTestId('phase-name')).toHaveTextContent('Shooting');
    confirm.mockRestore();
  });

  it('preserves Movement phase after reload through the recovery path', async () => {
    const interactiveSession = makeInteractiveSession();
    renderAdoptedSession(interactiveSession);

    clickSinglePlayerAdvance();

    const advancedSession = useGameplayStore.getState().session;
    expect(advancedSession?.currentState.phase).toBe(GamePhase.Movement);
    if (!advancedSession) throw new Error('expected an advanced session');
    await persistSessionLog(advancedSession);

    cleanup();
    useGameplayStore.getState().reset();
    await useGameplayStore.getState().loadSession(advancedSession.id);

    const recovered = useGameplayStore.getState();
    expect(recovered.error).toBeNull();
    expect(recovered.session?.currentState.phase).toBe(GamePhase.Movement);
    expect(recovered.interactiveSession?.getState().phase).toBe(
      GamePhase.Movement,
    );
  });

  it('approves GM phase advance into the live engine before player movement', () => {
    const interactiveSession = makeInteractiveSession();
    renderAdoptedSession(interactiveSession, 'gm');

    expect(interactiveSession.getState().phase).toBe(GamePhase.Initiative);
    const advance = screen.getByTestId('command-btn-gm.advance-phase');
    // The first mover is already known, so this starts movement.
    expect(interactiveSession.getState().firstMover).toBeDefined();
    expect(advance.querySelector('[data-icon-name="movement"]')).toBeVisible();
    fireEvent.click(advance);

    expect(screen.getByTestId('gm-intervention-confirmation')).toBeVisible();
    fireEvent.click(screen.getByTestId('gm-intervention-approve'));

    expect(
      screen.queryByTestId('gm-intervention-confirmation'),
    ).not.toBeInTheDocument();
    expect(interactiveSession.getState().phase).toBe(GamePhase.Movement);
    expect(useGameplayStore.getState().session?.currentState.phase).toBe(
      GamePhase.Movement,
    );
    expect(screen.getByTestId('phase-name')).toHaveTextContent('Movement');

    const phaseChanges = interactiveSession
      .getSession()
      .events.filter((event) => event.type === GameEventType.PhaseChanged);
    expect(phaseChanges).toHaveLength(1);
    expect(phaseChanges[0]?.payload).toMatchObject({
      fromPhase: GamePhase.Initiative,
      toPhase: GamePhase.Movement,
    });

    expect(() => walkAtlasNorth(interactiveSession)).not.toThrow();
  });
});
