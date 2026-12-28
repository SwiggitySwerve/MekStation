/**
 * Map "no weapon can engage" markers follow the Attack Intent Composer's
 * legality inputs: roster-typed attacker context (zero-range infantry and
 * battle armor), real-unit range endpoints (grounded DropShip footprints)
 * and only the units the viewer can see. MegaMek 48fcb2f64a1b
 * Compute.java:1538-1548 and 2003-2017,2114-2124.
 */

import '@testing-library/jest-dom';
import { act, render, screen, within } from '@testing-library/react';
import React from 'react';

import type { InteractiveSession } from '@/engine/InteractiveSession';
import type {
  IAttackIntentState,
  IGameSession,
  IHexCoordinate,
  IHexGrid,
  IUnitToken,
  IWeaponStatus,
} from '@/types/gameplay';

import { buildWeaponPaletteRows } from '@/components/gameplay/AttackIntentComposer/AttackIntentComposer.model';
import { GameplayLayout } from '@/components/gameplay/GameplayLayout';
import { createRecoveredGridFromSession } from '@/engine/InteractiveSession.recovery';
import { deriveAttackInfeasibleReasons } from '@/lib/battle-session/planning/attackFeasibility';
import { INITIAL_ATTACK_INTENT_STATE } from '@/lib/battle-session/planning/attackIntent';
import { useGameplayStore } from '@/stores/useGameplayStore';
import {
  Facing,
  FiringArc,
  GamePhase,
  GameSide,
  TerrainType,
} from '@/types/gameplay';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { createGameSession, startGame } from '@/utils/gameplay/gameSession';
import {
  baseGameUnit,
  makeInfantryUnit,
} from '@/utils/gameplay/gameState/__tests__/initialization.combatState.fixtures';
import { coordToKey } from '@/utils/gameplay/hexMath';

import { BATTLE_KINDS } from './addInteractiveCombatCoreUI.smoke.test-helpers';

function status(
  id: string,
  overrides: Partial<IWeaponStatus> = {},
): IWeaponStatus {
  return {
    id,
    name: id,
    location: 'RA',
    mountingArc: FiringArc.Front,
    destroyed: false,
    firedThisTurn: false,
    heat: 0,
    damage: 2,
    ranges: { short: 1, medium: 2, long: 3 },
    ...overrides,
  } as IWeaponStatus;
}

const rifle = status('inf-laser-rifle', {
  name: 'Laser Rifle',
  location: 'TROOPERS',
});
const SAME_HEX = 'Attacker and target occupy the same hex';
const origin = { q: 0, r: 0 };

/** Weapon-attack session; live state carries no unit type (roster does). */
function weaponPhase(
  attackerType: UnitType,
  targetType: UnitType,
  attackerAt: IHexCoordinate,
  targetAt: IHexCoordinate,
  fogOfWar = false,
): IGameSession {
  const started = startGame(
    createGameSession(
      {
        mapRadius: 8,
        turnLimit: 0,
        optionalRules: [],
        victoryConditions: [],
        fogOfWar,
      },
      [
        baseGameUnit({
          id: 'attacker',
          name: 'Attacker',
          unitType: attackerType,
          ...(attackerType === UnitType.INFANTRY
            ? { infantryInit: makeInfantryUnit() }
            : {}),
        }),
        baseGameUnit({
          id: 'target',
          name: 'Target',
          side: GameSide.Opponent,
          unitType: targetType,
          pilotRef: 'pilot-2',
        }),
      ],
    ),
    GameSide.Player,
  );
  const units = started.currentState.units;
  return {
    ...started,
    sideOwners: {
      [GameSide.Player]: 'pid_player',
      [GameSide.Opponent]: 'pid_opponent',
    },
    currentState: {
      ...started.currentState,
      phase: GamePhase.WeaponAttack,
      units: {
        attacker: {
          ...units.attacker,
          unitType: undefined,
          position: attackerAt,
          facing: Facing.North,
        },
        target: {
          ...units.target,
          unitType: undefined,
          position: targetAt,
          facing: Facing.South,
        },
      },
    },
  };
}

function reasons(
  game: IGameSession,
  weapons: readonly IWeaponStatus[],
  isVisibleToViewer: (unitId: string) => boolean = () => true,
): Record<string, string> {
  return deriveAttackInfeasibleReasons({
    attackerId: 'attacker',
    currentState: game.currentState,
    roster: game.units,
    weapons,
    grid: createRecoveredGridFromSession(game),
    playerSide: GameSide.Player,
    composedTwist: null,
    isVisibleToViewer,
  });
}

/** The real composer's palette verdict for the same attacker and target. */
function composerReason(
  game: IGameSession,
  weapons: readonly IWeaponStatus[],
  viewerTokens?: readonly IUnitToken[],
): string | undefined {
  const intent: IAttackIntentState = {
    focusedTargetId: 'target',
    composedTwist: null,
    assignments: [],
  };
  const rows = buildWeaponPaletteRows(intent, {
    active: true,
    unit: game.currentState.units.attacker,
    attackerId: 'attacker',
    weapons,
    session: game,
    grid: createRecoveredGridFromSession(game),
    gunnery: 4,
    heatDissipation: 10,
    movementHeat: 0,
    ...(viewerTokens ? { viewerTokens } : {}),
  });
  return rows.every((row) => row.toggleDisabled)
    ? rows[0].toggleDisabledReason
    : undefined;
}

/** Heavy woods on the given hexes of the session's open board. */
function wooded(
  game: IGameSession,
  coords: readonly IHexCoordinate[],
): IHexGrid {
  const grid = createRecoveredGridFromSession(game);
  const hexes = new Map(grid.hexes);
  for (const coord of coords) {
    const key = coordToKey(coord);
    hexes.set(key, { ...hexes.get(key)!, terrain: TerrainType.HeavyWoods });
  }
  return { ...grid, hexes };
}

function renderLayout(
  game: IGameSession,
  weapons: readonly IWeaponStatus[],
  grid: IHexGrid = createRecoveredGridFromSession(game),
): void {
  render(
    <GameplayLayout
      session={game}
      selectedUnitId="attacker"
      onUnitSelect={jest.fn()}
      onAction={jest.fn()}
      isPlayerTurn={true}
      unitWeapons={{ attacker: [...weapons] }}
      interactiveSession={
        {
          getGrid: () => grid,
          isGameOver: () => false,
          getMovementCapability: () => null,
          getSession: () => game,
        } as unknown as InteractiveSession
      }
      playerSide={GameSide.Player}
    />,
  );
}

function targetToken(): HTMLElement {
  return screen.getByTestId('unit-token-target');
}

afterEach(() => {
  act(() => {
    useGameplayStore.setState({ attackIntent: INITIAL_ATTACK_INTENT_STATE });
  });
});

describe('GameplayLayout attack-infeasible markers', () => {
  it('leaves no marker when a platoon shares a hex with an enemy Mek', () => {
    renderLayout(
      weaponPhase(UnitType.INFANTRY, UnitType.BATTLEMECH, origin, origin),
      [rifle],
    );
    expect(
      within(targetToken()).queryByTestId('unit-attack-infeasible'),
    ).toBeNull();
  });

  it('still marks an enemy sharing a Mek attacker hex', () => {
    renderLayout(
      weaponPhase(UnitType.BATTLEMECH, UnitType.BATTLEMECH, origin, origin),
      [status('w1')],
    );
    expect(
      within(targetToken()).getByTestId('unit-attack-infeasible'),
    ).toHaveTextContent(SAME_HEX);
  });

  it.each(BATTLE_KINDS)(
    'marks the working target of %s before assignment even when the legacy plan is empty',
    (_name, kind) => {
      const game = kind(
        weaponPhase(UnitType.BATTLEMECH, UnitType.BATTLEMECH, origin, {
          q: 0,
          r: -2,
        }),
      );
      renderLayout(game, [status('w1')]);
      expect(screen.queryByTestId('compact-target-reticle')).toBeNull();
      act(() => useGameplayStore.getState().focusAttackTarget('target'));
      const marker = screen.getByTestId('compact-target-reticle');
      expect(marker).toHaveAttribute(
        'data-hex',
        coordToKey(game.currentState.units.target.position),
      );
      expect(useGameplayStore.getState().attackPlan.targetUnitId).toBeNull();
      expect(useGameplayStore.getState().attackIntent.assignments).toHaveLength(
        0,
      );
      act(() => useGameplayStore.getState().focusAttackTarget(null));
      expect(screen.queryByTestId('compact-target-reticle')).toBeNull();
    },
  );

  it('hands the docked composer the viewer tokens under fog', () => {
    // An enemy three hexes ahead behind two heavy woods hexes: hidden from
    // the viewer, yet in range and arc by its live position.
    const game = weaponPhase(
      UnitType.BATTLEMECH,
      UnitType.BATTLEMECH,
      origin,
      { q: 0, r: -3 },
      true,
    );
    const grid = wooded(game, [
      { q: 0, r: -1 },
      { q: 0, r: -2 },
    ]);
    expect(composerReason(game, [status('w1')])).toBeUndefined();
    act(() => {
      useGameplayStore.setState({
        attackIntent: {
          ...INITIAL_ATTACK_INTENT_STATE,
          focusedTargetId: 'target',
        },
      });
    });
    renderLayout(game, [status('w1')], grid);
    expect(screen.queryByTestId('unit-token-target')).toBeNull();
    // The menu neither lists the hidden enemy nor offers a shot at it.
    expect(screen.getByTestId('attack-weapon-palette')).toHaveAttribute(
      'data-wheel-side',
      'enemies',
    );
    expect(document.querySelector('[data-target-unit]')).toBeNull();
    expect(screen.getByTestId('volley-fire-button')).toBeDisabled();
    expect(screen.queryByTestId('compact-target-reticle')).toBeNull();
  });
});

describe('deriveAttackInfeasibleReasons matches the composer palette', () => {
  const cases: readonly [string, IGameSession, readonly IWeaponStatus[]][] = [
    [
      'platoon rifle in its own hex',
      weaponPhase(UnitType.INFANTRY, UnitType.BATTLEMECH, origin, origin),
      [rifle],
    ],
    [
      'Mek in the same hex',
      weaponPhase(UnitType.BATTLEMECH, UnitType.BATTLEMECH, origin, origin),
      [status('w1')],
    ],
    [
      'DropShip footprint in range at centre distance 4',
      weaponPhase(UnitType.BATTLEMECH, UnitType.DROPSHIP, origin, {
        q: 0,
        r: -4,
      }),
      [status('w1')],
    ],
    [
      'DropShip footprint out of range at centre distance 5',
      weaponPhase(UnitType.BATTLEMECH, UnitType.DROPSHIP, origin, {
        q: 0,
        r: -5,
      }),
      [status('w1')],
    ],
  ];

  it.each(cases)('%s', (_label, game, weapons) => {
    expect(reasons(game, weapons).target).toBe(composerReason(game, weapons));
  });

  it('accepts the platoon rifle and the DropShip footprint shot', () => {
    expect(reasons(cases[0][1], cases[0][2])).toEqual({});
    expect(reasons(cases[2][1], cases[2][2])).toEqual({});
    expect(reasons(cases[1][1], cases[1][2])).toEqual({ target: SAME_HEX });
    expect(reasons(cases[3][1], cases[3][2]).target).toBeDefined();
  });

  it('identifies the platoon from the roster when live state lacks a type', () => {
    const game = cases[0][1];
    const units = game.currentState.units;
    const untyped: IGameSession = {
      ...game,
      currentState: {
        ...game.currentState,
        units: {
          ...units,
          attacker: { ...units.attacker, combatState: undefined },
        },
      },
    };
    expect(reasons(untyped, [rifle])).toEqual({});
    expect(composerReason(untyped, [rifle])).toBeUndefined();
  });

  it('judges no enemy the viewer cannot see', () => {
    const game = weaponPhase(UnitType.BATTLEMECH, UnitType.BATTLEMECH, origin, {
      q: 0,
      r: 6,
    });
    expect(reasons(game, [status('w1')]).target).toBeDefined();
    expect(
      reasons(game, [status('w1')], (unitId) => unitId !== 'target'),
    ).toEqual({});
  });
});
