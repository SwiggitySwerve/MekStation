/**
 * Which hexes the play page redraws for one hover and one selection. A hex
 * is redrawn when the page hands its memoized `HexCell` a new prop, so the
 * count here is the count of cells with new props.
 */
import { render } from '@testing-library/react';
import { Profiler } from 'react';
import '@testing-library/jest-dom';
import type {
  IGameSession,
  IHexCoordinate,
  IMovementRangeHex,
} from '@/types/gameplay';

import { withSameHexMovementOptions } from '@/lib/battle-session/planning/movementRangeOptions';
import { MovementType } from '@/types/gameplay';

import type { IGameplayMovementHover } from '../GameplayLayout.types';

import * as H from './addInteractiveCombatCoreUI.smoke.test-helpers';

const mockDrawn: string[] = [];

jest.mock('../HexMapDisplay/HexCell', () => {
  const React = jest.requireActual('react');
  const actual = jest.requireActual('../HexMapDisplay/HexCell');
  return {
    ...actual,
    HexCell: React.memo(function CountedHexCell(props: {
      hex: { q: number; r: number };
    }) {
      mockDrawn.push(`${props.hex.q},${props.hex.r}`);
      return React.createElement(actual.HexCell, props);
    }),
  };
});

const NEAR: IHexCoordinate = { q: 1, r: 0 };
const FAR: IHexCoordinate = { q: 1, r: 1 };
const BLOCKED: IHexCoordinate = { q: 3, r: 0 };
const OUTSIDE: IHexCoordinate = { q: -3, r: 0 };

function row(
  hex: IHexCoordinate,
  movementType: MovementType,
  extra: Partial<IMovementRangeHex> = {},
): IMovementRangeHex {
  return {
    hex,
    mpCost: 2,
    reachable: true,
    movementType,
    movementMode: movementType,
    ...extra,
  };
}

const range = [NEAR, FAR].map((hex) =>
  withSameHexMovementOptions([
    row(hex, MovementType.Walk),
    row(hex, MovementType.Run),
  ]),
);
const blockedRow = row(BLOCKED, MovementType.Walk, {
  reachable: false,
  blockedReason: 'Too steep',
});

function movementHover(
  movementRange: readonly IMovementRangeHex[],
): (hex: IHexCoordinate | null) => IGameplayMovementHover {
  return (hex) => {
    const info = [...movementRange, blockedRow].find(
      (each) => hex && each.hex.q === hex.q && each.hex.r === hex.r,
    );
    return {
      movementRange,
      hoverMovementInfo: info,
      highlightPath: info?.reachable ? [{ q: 0, r: 0 }, info.hex] : [],
      hoverMpCost: info?.reachable ? info.mpCost : undefined,
      hoverUnreachable: Boolean(hex && !info?.reachable),
    };
  };
}

const demo = H.createDemoSession();
const session: IGameSession = {
  ...demo,
  currentState: { ...demo.currentState, phase: H.GamePhase.Movement },
};
const interactiveSession = H.createInteractiveSessionStub(session);
const shared = {
  session,
  interactiveSession,
  onUnitSelect: jest.fn(),
  onAction: jest.fn(),
  isPlayerTurn: true,
  unitWeapons: H.createDemoWeapons(),
  maxArmor: H.createDemoMaxArmor(),
  maxStructure: H.createDemoMaxStructure(),
  pilotNames: H.createDemoPilotNames(),
  heatSinks: H.createDemoHeatSinks(),
  unitSpas: H.createDemoUnitSpas(),
  playerSide: H.GameSide.Player,
};

function hover(hex: IHexCoordinate): readonly string[] {
  mockDrawn.length = 0;
  H.fireEvent.mouseEnter(H.screen.getByTestId(`hex-${hex.q}-${hex.r}`));
  return [...mockDrawn].sort();
}

function leave(hex: IHexCoordinate): readonly string[] {
  mockDrawn.length = 0;
  H.fireEvent.mouseLeave(H.screen.getByTestId(`hex-${hex.q}-${hex.r}`));
  return [...mockDrawn].sort();
}

describe('hexes redrawn by the play page in the movement phase', () => {
  it('redraws the hex the pointer left and the hex it entered', () => {
    render(
      <H.GameplayLayout
        {...shared}
        selectedUnitId="unit-player-1"
        resolveMovementHover={movementHover(range)}
      />,
    );

    expect(hover(NEAR)).toEqual(['1,0']);
    expect(hover(FAR)).toEqual(['1,0', '1,1']);
    expect(hover(BLOCKED)).toEqual(['1,1', '3,0']);
    // The reason is drawn on the blocked hex while it is hovered, only then.
    const blocked = H.screen.getByTestId('hex-3-0');
    const reasons = 'data-tactical-projection-blocked-reasons';
    expect(blocked.getAttribute(reasons)).toContain('Too steep');
    expect(hover(OUTSIDE)).toEqual(['-3,0', '3,0']);
    expect(blocked.getAttribute(reasons) ?? '').not.toContain('Too steep');
    expect(leave(OUTSIDE)).toEqual(['-3,0']);
  });

  it('redraws the hexes whose range changed when another unit is selected', () => {
    const clicks: string[] = [];
    const page = (unitId: string, rows: readonly IMovementRangeHex[]) => (
      <H.GameplayLayout
        {...shared}
        selectedUnitId={unitId}
        resolveMovementHover={movementHover(rows)}
        onHexClick={(hex) => clicks.push(`${unitId}:${hex.q},${hex.r}`)}
      />
    );
    const position = (id: string) => {
      const { q, r } = session.currentState.units[id]!.position;
      return `${q},${r}`;
    };
    const { rerender } = render(page('unit-player-1', range));

    mockDrawn.length = 0;
    rerender(page('unit-opponent-1', [row(OUTSIDE, MovementType.Walk)]));

    expect([...new Set(mockDrawn)].sort()).toEqual(
      [
        '-3,0',
        '1,0',
        '1,1',
        position('unit-player-1'),
        position('unit-opponent-1'),
      ].sort(),
    );
    // Neither hex below was redrawn; both must act for the new selection.
    H.fireEvent.click(H.screen.getByTestId('hex-0-3'));
    H.fireEvent.click(H.screen.getByTestId('hex-3-0'));
    expect(clicks).toEqual(['unit-opponent-1:0,3', 'unit-opponent-1:3,0']);
  });

  it('acts on the current phase and mode in a hex that was not redrawn', () => {
    const clicks: string[] = [];
    const page = (
      phase: H.IGameSession['currentState']['phase'],
      mode: string,
    ) => (
      <H.GameplayLayout
        {...shared}
        session={{
          ...session,
          currentState: { ...session.currentState, phase },
        }}
        selectedUnitId="unit-player-1"
        resolveMovementHover={movementHover([])}
        onHexClick={
          mode === 'closed' ? undefined : () => clicks.push(`${phase}:${mode}`)
        }
      />
    );
    const { Movement, Heat } = H.GamePhase;
    const { rerender } = render(page(Movement, 'walk'));
    for (const [phase, mode] of [
      [Movement, 'jump'],
      [Heat, 'jump'],
      [Movement, 'closed'],
      [Movement, 'walk'],
    ] as const) {
      mockDrawn.length = 0;
      rerender(page(phase, mode));
      expect(mockDrawn).not.toContain('0,3');
      H.fireEvent.click(H.screen.getByTestId('hex-0-3'));
    }
    expect(clicks).toEqual([
      `${Movement}:jump`,
      `${Heat}:jump`,
      `${Movement}:walk`,
    ]);
  });

  it('redraws nothing in the weapon phase for a page that passes no range', () => {
    const weaponSession = H.createWeaponPhaseSession(2);
    const page = (className: string) => (
      <H.GameplayLayout
        {...shared}
        session={weaponSession}
        interactiveSession={weaponInteractiveSession}
        unitWeapons={weapons}
        selectedUnitId="unit-player-1"
        className={className}
      />
    );
    const weaponInteractiveSession =
      H.createInteractiveSessionStub(weaponSession);
    const weapons = {
      ...H.createDemoWeapons(),
      'unit-player-1': [H.createSmallLaser()],
    };
    const { rerender } = render(page('first'));
    mockDrawn.length = 0;
    rerender(page('second'));
    expect(mockDrawn).toEqual([]);
  });
});

describe('the play page and the camera', () => {
  it('draws once for a zoom, and the minimap follows in the same draw', () => {
    let commits = 0;
    render(
      <Profiler id="page" onRender={() => (commits += 1)}>
        <H.GameplayLayout {...shared} selectedUnitId="unit-player-1" />
      </Profiler>,
    );
    H.fireEvent.click(H.screen.getByTestId('compact-map'));
    H.fireEvent.click(H.screen.getByRole('button', { name: 'Show minimap' }));
    H.fireEvent.click(H.screen.getByTestId('compact-map'));
    const frame = () =>
      H.screen.getByTestId('minimap-viewport-rect').getAttribute('width');
    const before = frame();
    commits = 0;
    H.fireEvent.click(H.screen.getByRole('button', { name: /^zoom in$/i }));
    expect(frame()).not.toBe(before);
    expect(commits).toBe(1);
  });
});
