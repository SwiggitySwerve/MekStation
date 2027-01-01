/**
 * The weapon-range projection behind the hover badge and tooltip reads the
 * same viewer-known units as the hover LOS line: a grounded DropShip the
 * viewer can see blocks as a seven-hex footprint, but a hidden, last-known
 * or token-less ship never changes the projected LOS. Full-information views
 * (no fog statuses) keep the authoritative state unchanged.
 *
 * Pinned MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587:
 * `TWGameManager.java:25996-26045` (a blind-game client only receives the
 * entities it can see, so no client-side preview can trace an unseen ship),
 * `LosEffects.java:1536-1541` (only attacker and target are excluded),
 * `Dropship.java:581-589` (seven-hex footprint at altitude 0).
 */
import type { IGameState, IUnitToken } from '@/types/gameplay';

import { TokenUnitType } from '@/types/gameplay';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { hexagonOf } from '@/utils/gameplay/boardShape';
import { createHexGrid } from '@/utils/gameplay/hexGrid';

import { buildGameplayTacticalProjectionFrame } from '../../GameplayLayout.tacticalProjection';
import {
  GameSide,
  HexMapDisplay,
  fireEvent,
  makeCombatState,
  makeToken,
  makeWeapon,
  render,
  screen,
} from './HexMapDisplay.combatProjection.test-helpers';

const OBSERVER = { q: 0, r: 0 };
// Ship centred at (2,1): footprint holds (2,0) and (3,0) on the (0,0)->(4,0) line.
const SHIP = { q: 2, r: 1 };
const HOVER = { q: 4, r: 0 };

function stateWithShip(): IGameState {
  const state = makeCombatState({
    observer: { side: GameSide.Player, position: OBSERVER },
    ship: { side: GameSide.Opponent, position: SHIP },
  });
  return {
    ...state,
    units: {
      ...state.units,
      ship: { ...state.units.ship, unitType: UnitType.DROPSHIP },
    },
  };
}

const observerToken = makeToken({
  unitId: 'observer',
  side: GameSide.Player,
  position: OBSERVER,
  isSelected: true,
});

function shipToken(fogStatus?: IUnitToken['fogStatus']): IUnitToken {
  return makeToken({
    unitId: 'ship',
    side: GameSide.Opponent,
    position: SHIP,
    unitType: TokenUnitType.Aerospace,
    ...(fogStatus ? { fogStatus, lastKnownPosition: SHIP } : {}),
  });
}

function renderProjection(tokens: readonly IUnitToken[]): HTMLElement {
  render(
    <HexMapDisplay
      mapId="projection-fog"
      size={hexagonOf(5)}
      tokens={tokens}
      selectedHex={null}
      combatState={stateWithShip()}
      unitWeapons={{
        observer: [makeWeapon({ ranges: { short: 3, medium: 6, long: 9 } })],
      }}
    />,
  );
  const hex = screen.getByTestId(`hex-${HOVER.q}-${HOVER.r}`);
  fireEvent.mouseEnter(hex);
  return hex;
}

function tooltipText(): string {
  return screen.getByTestId('hex-combat-tooltip').textContent ?? '';
}

describe('HexMapDisplay combat projection fog', () => {
  it('projects a visible grounded DropShip footprint as a blocker', () => {
    const hex = renderProjection([observerToken, shipToken('visible')]);
    expect(hex).toHaveAttribute('data-combat-los-state', 'blocked');
  });

  it('keeps the full-information view unfiltered (no fog statuses)', () => {
    const hex = renderProjection([observerToken, shipToken()]);
    expect(hex).toHaveAttribute('data-combat-los-state', 'blocked');
  });

  it.each(['hidden', 'lastKnown'] as const)(
    'never projects a blocker, badge or tooltip from a %s DropShip',
    (fogStatus) => {
      const hex = renderProjection([
        { ...observerToken, fogStatus: 'visible' },
        shipToken(fogStatus),
      ]);
      expect(hex).toHaveAttribute('data-combat-los-state', 'clear');
      expect(screen.queryByTestId('hex-combat-los-badge-4-0')).toBeNull();
      expect(tooltipText()).not.toMatch(/blocked|2,0|3,0/i);
    },
  );

  it('never projects a blocker from a combat-state ship with no token under fog', () => {
    const hex = renderProjection([{ ...observerToken, fogStatus: 'visible' }]);
    expect(hex).toHaveAttribute('data-combat-los-state', 'clear');
    expect(screen.queryByTestId('hex-combat-los-badge-4-0')).toBeNull();
  });
});

describe('GameplayLayout tactical projection frame fog', () => {
  function frameLosState(tokens: readonly IUnitToken[]): string | undefined {
    const frame = buildGameplayTacticalProjectionFrame({
      sessionId: 'projection-fog',
      boardSize: hexagonOf(5),
      currentState: stateWithShip(),
      selectedUnitId: 'observer',
      activeTargetId: null,
      playerSide: GameSide.Player,
      tokens,
      hexTerrain: [],
      movementRange: [],
      grid: createHexGrid({ radius: 5 }),
      unitWeapons: {
        observer: [makeWeapon({ ranges: { short: 3, medium: 6, long: 9 } })],
      },
    });
    return frame.lookup.get(`${HOVER.q},${HOVER.r}`)?.combat?.losState;
  }

  it('blocks on a visible ship and in full-information views', () => {
    expect(frameLosState([observerToken, shipToken('visible')])).toBe(
      'blocked',
    );
    expect(frameLosState([observerToken, shipToken()])).toBe('blocked');
  });

  it.each(['hidden', 'lastKnown', 'absent'] as const)(
    'never blocks on a %s ship',
    (fogStatus) => {
      const visibleObserver = {
        ...observerToken,
        fogStatus: 'visible' as const,
      };
      const tokens =
        fogStatus === 'absent'
          ? [visibleObserver]
          : [visibleObserver, shipToken(fogStatus)];
      expect(frameLosState(tokens)).toBe('clear');
    },
  );
});
