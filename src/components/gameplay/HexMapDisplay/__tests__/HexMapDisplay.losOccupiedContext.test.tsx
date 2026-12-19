/**
 * @spec openspec/changes/immersive-mobile-battle/specs/tactical-map-interface/spec.md
 * Movement sight and shooting traces use the same occupied grid as combat.
 * Grounded DropShips the viewer can currently see block
 * as seven-hex footprints, and the observer and target are excluded by id.
 * Hidden and last-known contacts never contribute a blocker.
 *
 * Pinned MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587:
 * `LosEffects.java:1536-1541` (only the attacker and target are excluded),
 * `Dropship.java:581-589` (seven-hex footprint at altitude 0),
 * `LosEffects.java:486-571,624-628` (best line across both footprints).
 */
import type { IGameState, IUnitToken } from '@/types/gameplay';

import { GamePhase, TokenUnitType } from '@/types/gameplay';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import {
  GameSide,
  HexMapDisplay,
  fireEvent,
  makeCombatState,
  makeToken,
  render,
  screen,
} from './HexMapDisplay.combatProjection.test-helpers';

const OBSERVER = { q: 0, r: 0 };

function stateWith(
  units: Record<
    string,
    {
      readonly side: GameSide;
      readonly position: { readonly q: number; readonly r: number };
      readonly dropShip?: boolean;
    }
  >,
): IGameState {
  const state = makeCombatState(units);
  return {
    ...state,
    phase: GamePhase.Movement,
    units: Object.fromEntries(
      Object.entries(state.units).map(([id, unit]) => [
        id,
        units[id]?.dropShip ? { ...unit, unitType: UnitType.DROPSHIP } : unit,
      ]),
    ),
  };
}

function hoverLos(
  tokens: readonly IUnitToken[],
  combatState: IGameState,
  hovered: { readonly q: number; readonly r: number },
): string | null {
  const board = (state: IGameState) => (
    <HexMapDisplay
      mapId="los-context"
      radius={5}
      tokens={tokens}
      selectedHex={null}
      combatState={state}
    />
  );
  const { rerender } = render(board(combatState));
  fireEvent.click(screen.getByTestId('overlay-toggle-los'));
  expect(screen.queryByTestId('los-line')).toBeNull();
  expect(screen.getByTestId('los-area')).toHaveAttribute('data-origin', '0,0');
  const cell = screen.queryByTestId(`sight-hex-${hovered.q},${hovered.r}`);
  const preview = cell?.getAttribute('data-sight') ?? 'blocked';

  rerender(board({ ...combatState, phase: GamePhase.WeaponAttack }));
  expect(screen.queryByTestId('los-area')).toBeNull();
  fireEvent.mouseEnter(screen.getByTestId(`hex-${hovered.q}-${hovered.r}`));
  const shot = screen.getByTestId('los-line').getAttribute('data-state');
  expect(preview).toBe(shot);
  return shot;
}

const observerToken = makeToken({
  unitId: 'observer',
  side: GameSide.Player,
  position: OBSERVER,
  isSelected: true,
});

function shipToken(
  position: { readonly q: number; readonly r: number },
  fogStatus?: IUnitToken['fogStatus'],
): IUnitToken {
  return makeToken({
    unitId: 'ship',
    side: GameSide.Opponent,
    position,
    unitType: TokenUnitType.Aerospace,
    ...(fogStatus ? { fogStatus, lastKnownPosition: position } : {}),
  });
}

describe('HexMapDisplay LOS overlay occupied context', () => {
  // Ship centred at (2,1): footprint holds (2,0) and (3,0) on the (0,0)->(4,0) line.
  const blockingShip = { q: 2, r: 1 };

  it('blocks an empty hover hex behind a visible grounded DropShip footprint', () => {
    const state = stateWith({
      observer: { side: GameSide.Player, position: OBSERVER },
      ship: { side: GameSide.Opponent, position: blockingShip, dropShip: true },
    });
    expect(
      hoverLos([observerToken, shipToken(blockingShip)], state, { q: 4, r: 0 }),
    ).toBe('blocked');
  });

  it.each(['hidden', 'lastKnown'] as const)(
    'never infers a blocker from a %s DropShip contact',
    (fogStatus) => {
      const state = stateWith({
        observer: { side: GameSide.Player, position: OBSERVER },
        ship: {
          side: GameSide.Opponent,
          position: blockingShip,
          dropShip: true,
        },
      });
      expect(
        hoverLos([observerToken, shipToken(blockingShip, fogStatus)], state, {
          q: 4,
          r: 0,
        }),
      ).toBe('clear');
    },
  );

  it('never infers a blocker from a combat-state unit with no token', () => {
    const state = stateWith({
      observer: { side: GameSide.Player, position: OBSERVER },
      ship: { side: GameSide.Opponent, position: blockingShip, dropShip: true },
    });
    expect(hoverLos([observerToken], state, { q: 4, r: 0 })).toBe('clear');
  });

  it('excludes the hovered target ship from its own footprint', () => {
    // Target ship centred at (3,0): its footprint hex (2,0) lies on the line.
    const target = { q: 3, r: 0 };
    const state = stateWith({
      observer: { side: GameSide.Player, position: OBSERVER },
      ship: { side: GameSide.Opponent, position: target, dropShip: true },
    });
    expect(hoverLos([observerToken, shipToken(target)], state, target)).toBe(
      'clear',
    );
  });

  it('excludes the selected observer ship from its own footprint', () => {
    // Observer ship at (0,0): its footprint hex (1,0) lies on the line.
    const state = stateWith({
      observer: { side: GameSide.Player, position: OBSERVER, dropShip: true },
    });
    const observerShip = makeToken({
      unitId: 'observer',
      side: GameSide.Player,
      position: OBSERVER,
      isSelected: true,
      unitType: TokenUnitType.Aerospace,
    });
    expect(hoverLos([observerShip], state, { q: 3, r: 0 })).toBe('clear');
  });

  it.each([
    { target: { q: 3, r: 0 }, intervening: blockingShip, expected: 'clear' },
    {
      target: { q: 5, r: 0 },
      intervening: { q: 2, r: 0 },
      expected: 'blocked',
    },
  ])(
    'uses the best line to $target with another ship at $intervening',
    ({ target, intervening, expected }) => {
      const state = stateWith({
        observer: { side: GameSide.Player, position: OBSERVER },
        ship: { side: GameSide.Opponent, position: target, dropShip: true },
        other: {
          side: GameSide.Opponent,
          position: intervening,
          dropShip: true,
        },
      });
      const other = makeToken({
        unitId: 'other',
        side: GameSide.Opponent,
        position: intervening,
        unitType: TokenUnitType.Aerospace,
      });
      expect(
        hoverLos([observerToken, shipToken(target), other], state, target),
      ).toBe(expected);
    },
  );
});
