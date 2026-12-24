/**
 * Camera, selection and depth-sort callers read a token's hex only through
 * `viewerKnownTokenPosition`. A withheld contact (hidden, or last-known with
 * no recorded hex) gives no hex, so nothing centres on, measures from or
 * depth-sorts by its live position.
 */
import { act, fireEvent, renderHook } from '@testing-library/react';

import type { IHexCoordinate, IUnitToken } from '@/types/gameplay';

import { useGameplayLayoutControls } from '@/components/gameplay/GameplayLayout.controls';
import { noopInteraction } from '@/components/gameplay/GameplayLayout.sections';
import { useSelectedToken } from '@/components/gameplay/HexMapDisplay/HexMapDisplay.derivedStateHooks';
import { useOrderedTokens } from '@/components/gameplay/HexMapDisplay/HexMapDisplay.stateHooks';
import { Facing, GameSide, TokenUnitType } from '@/types/gameplay';

const OWN_HEX: IHexCoordinate = { q: 0, r: 2 };
const GHOST_HEX: IHexCoordinate = { q: 2, r: 0 };
const LIVE_HEX: IHexCoordinate = { q: 4, r: -3 };

function mechToken(
  unitId: string,
  overrides: Partial<IUnitToken> = {},
): IUnitToken {
  return {
    unitId,
    name: unitId,
    side: GameSide.Opponent,
    position: LIVE_HEX,
    facing: Facing.Southwest,
    isSelected: false,
    isValidTarget: false,
    isDestroyed: false,
    designation: unitId.toUpperCase(),
    unitType: TokenUnitType.Mech,
    ...overrides,
  } as IUnitToken;
}

const OWN = mechToken('own', { side: GameSide.Player, position: OWN_HEX });
const GHOST = mechToken('ghost', {
  fogStatus: 'lastKnown',
  lastKnownPosition: GHOST_HEX,
});
const HIDDEN = mechToken('hidden', { fogStatus: 'hidden' });
const UNRECORDED = mechToken('unrecorded', { fogStatus: 'lastKnown' });

function renderControls(selectedUnitId: string | null) {
  const centerOn = jest.fn();
  const onUnitSelect = jest.fn();
  const hook = renderHook(() =>
    useGameplayLayoutControls({
      tokens: [OWN, GHOST, HIDDEN, UNRECORDED],
      selectedUnitId,
      mapInteraction: { ...noopInteraction, centerOn },
      onUnitSelect,
    }),
  );
  return { centerOn, onUnitSelect, hook };
}

describe('camera controls on a withheld contact', () => {
  it.each(['hidden', 'unrecorded'])(
    'selects %s on double-click without centring the camera',
    (unitId) => {
      const { centerOn, onUnitSelect, hook } = renderControls(null);

      act(() => hook.result.current.handleTokenDoubleClick(unitId));

      expect(onUnitSelect).toHaveBeenCalledWith(unitId);
      expect(centerOn).not.toHaveBeenCalled();
    },
  );

  it.each(['hidden', 'unrecorded'])(
    'does not centre on %s from the centre hotkey',
    (unitId) => {
      const { centerOn } = renderControls(unitId);

      fireEvent.keyDown(document.body, { key: ' ' });

      expect(centerOn).not.toHaveBeenCalled();
    },
  );

  it('shows the log and the pending count only units with a known hex', () => {
    const { centerOn, hook } = renderControls(null);
    const { locatedUnitIds, centerOnUnit } = hook.result.current;

    expect(Array.from(locatedUnitIds)).toEqual(['own', 'ghost']);
    centerOnUnit('hidden');
    centerOnUnit('unrecorded');
    expect(centerOn).not.toHaveBeenCalled();
    centerOnUnit('ghost');
    expect(centerOn).toHaveBeenCalledWith(GHOST_HEX, expect.anything());
  });

  it('still centres on a known ghost and an own unit', () => {
    const { centerOn, hook } = renderControls('ghost');

    fireEvent.keyDown(document.body, { key: ' ' });
    act(() => hook.result.current.handleTokenDoubleClick('own'));

    expect(centerOn.mock.calls.map(([hex]) => hex)).toEqual([
      GHOST_HEX,
      OWN_HEX,
    ]);
  });
});

describe('selection overlay origin', () => {
  it.each([HIDDEN, UNRECORDED])(
    'gives no position for a selected $unitId contact',
    (token) => {
      const { result } = renderHook(() =>
        useSelectedToken([OWN, { ...token, isSelected: true }]),
      );

      expect(result.current.selectedUnitPosition).toBeNull();
    },
  );

  it('starts a selected last-known contact at its ghost hex', () => {
    const { result } = renderHook(() =>
      useSelectedToken([OWN, { ...GHOST, isSelected: true }]),
    );

    expect(result.current.selectedUnitPosition).toEqual(GHOST_HEX);
  });
});

describe('token depth order', () => {
  function ordered(
    tokens: readonly IUnitToken[],
    isIsometricView: boolean,
  ): string[] {
    const { result } = renderHook(() =>
      useOrderedTokens({
        tokens,
        isIsometricView,
        terrainLookup: new Map(),
        rotationStep: 0,
        movementAnimationsByUnit: new Map(),
      }),
    );
    return result.current.map((token) => token.unitId);
  }

  it.each([true, false])(
    'leaves withheld contacts out (isometric %s)',
    (isIsometricView) => {
      const ids = ordered([HIDDEN, OWN, UNRECORDED, GHOST], isIsometricView);

      expect(ids).not.toContain('hidden');
      expect(ids).not.toContain('unrecorded');
    },
  );

  it('sorts known tokens by their known hex, not the live hex', () => {
    // The ghost's live hex (0,4) would sort it last; its known hex (2,0)
    // sorts it first.
    const ghostLiveBehind = { ...GHOST, position: { q: 0, r: 4 } };
    const behind = mechToken('behind', {
      side: GameSide.Player,
      position: { q: 1, r: 1 },
    });
    expect(ordered([OWN, ghostLiveBehind, behind], true)).toEqual([
      'ghost',
      'behind',
      'own',
    ]);
  });
});
