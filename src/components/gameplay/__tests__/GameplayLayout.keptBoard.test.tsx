/**
 * The board draws a hex again only when something about it changed, and all
 * hexes share one click handler. Here a page that lives through many random
 * changes is compared with one opened anew in the same state: every hex must
 * look the same, and a click must act on the state of that moment.
 */
import { render } from '@testing-library/react';

import type {
  IGameSession,
  IGameState,
  IHexCoordinate,
  IHexGrid,
  IMovementRangeHex,
} from '@/types/gameplay';

import { createMinimalGrid } from '@/engine/GameEngine.helpers';
import { withSameHexMovementOptions } from '@/lib/battle-session/planning/movementRangeOptions';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { MovementType } from '@/types/gameplay';

import type { IGameplayMovementHover } from '../GameplayLayout.types';

import * as H from './addInteractiveCombatCoreUI.smoke.test-helpers';

type Overrides = NonNullable<IGameState['terrainOverrides']>;

interface IPageState {
  readonly phase: H.IGameSession['currentState']['phase'];
  readonly selected: string | null;
  readonly mode: MovementType;
  readonly open: boolean;
  readonly range: readonly IHexCoordinate[];
  readonly overrides: Overrides | undefined;
  readonly grid: IHexGrid;
}

const demo = H.createDemoSession();
const RADIUS = 3;
const shared = {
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

function hoverOf({
  range,
  mode,
}: IPageState): (hex: IHexCoordinate | null) => IGameplayMovementHover {
  const movementRange: readonly IMovementRangeHex[] = range.map((hex) =>
    withSameHexMovementOptions([
      {
        hex,
        mpCost: 1 + Math.abs(hex.q) + Math.abs(hex.r),
        reachable: true,
        movementType: mode,
        movementMode: mode,
      },
    ]),
  );
  return (hex) => {
    const info = movementRange.find(
      (each) => hex && each.hex.q === hex.q && each.hex.r === hex.r,
    );
    return {
      movementRange,
      hoverMovementInfo: info,
      highlightPath: info ? [{ q: 0, r: 0 }, info.hex] : [],
      hoverMpCost: info?.mpCost,
      hoverUnreachable: Boolean(hex && !info),
    };
  };
}

function page(state: IPageState, clicks: string[]) {
  const session: IGameSession = {
    ...demo,
    config: { ...demo.config, mapRadius: RADIUS },
    currentState: {
      ...demo.currentState,
      phase: state.phase,
      terrainOverrides: state.overrides,
    },
  };
  return (
    <H.GameplayLayout
      {...shared}
      session={session}
      interactiveSession={H.createInteractiveSessionStub(session, state.grid)}
      selectedUnitId={state.selected}
      resolveMovementHover={hoverOf(state)}
      onHexClick={
        state.open
          ? ({ q, r }) =>
              clicks.push(
                [state.selected, state.phase, state.mode, q, r].join('|'),
              )
          : undefined
      }
    />
  );
}

const cells = (container: HTMLElement) =>
  new Map(
    [...container.querySelectorAll('[data-testid^="hex-"]')]
      .filter((cell) => /^hex--?\d+--?\d+$/.test(testId(cell)))
      .map((cell) => [testId(cell), cell]),
  );
const testId = (cell: Element) => cell.getAttribute('data-testid')!;

it.each([1, 2, 3])(
  'looks and acts like a page opened anew, after random changes (%i)',
  (seed) => {
    const random = new SeededRandom(seed);
    const pick = <T,>(list: readonly T[]): T =>
      list[random.nextInt(list.length)];
    const base = createMinimalGrid(RADIUS);
    const hexes = [...base.hexes.values()].map(({ coord }) => coord);
    const { Movement, WeaponAttack, Heat } = H.GamePhase;
    let state: IPageState = {
      phase: Movement,
      selected: 'unit-player-1',
      mode: MovementType.Walk,
      open: true,
      range: hexes.slice(0, 6),
      overrides: undefined,
      grid: base,
    };
    const history = [state.overrides];
    const clicks: string[] = [];
    const kept = render(page(state, clicks));
    let acted = 0;

    for (let step = 0; step < 10; step += 1) {
      const hex = pick(hexes);
      const at = `${hex.q},${hex.r}`;
      const changes: (() => Partial<IPageState>)[] = [
        () => ({ phase: pick([Movement, WeaponAttack, Heat]) }),
        () => ({
          selected: pick(['unit-player-1', 'unit-opponent-1', null]),
        }),
        () => ({ mode: pick([MovementType.Walk, MovementType.Run]) }),
        () => ({ range: hexes.filter(() => random.nextInt(3) === 0) }),
        () => ({
          // A server battle brings a new grid with each event.
          grid: { ...base, hexes: new Map(base.hexes) },
          overrides: {
            ...state.overrides,
            [at]: {
              hex,
              terrain: pick(['light_woods,fire', 'light_woods', 'rubble']),
              elevation: random.nextInt(4),
            },
          },
        }),
        () => ({ overrides: pick(history) }),
      ];
      for (let n = 1 + random.nextInt(2); n > 0; n -= 1)
        state = { ...state, ...pick(changes)() };
      state = { ...state, open: random.nextInt(4) > 0 };
      history.push(state.overrides);
      kept.rerender(page(state, clicks));

      const anew = render(page(state, []));
      const drawn = cells(kept.container);
      const wanted = cells(anew.container);
      expect(drawn.size).toBe(hexes.length);
      const stale = [...wanted].filter(
        ([id, cell]) => !drawn.get(id)?.isEqualNode(cell),
      );
      expect(stale.map(([id]) => `${step}: ${id}`)).toEqual([]);
      anew.unmount();

      clicks.length = 0;
      const target = pick(hexes);
      const cell = drawn.get(`hex-${target.q}-${target.r}`)!;
      H.fireEvent.mouseEnter(cell);
      H.fireEvent.click(cell);
      H.fireEvent.mouseLeave(cell);
      const { selected, phase, mode } = state;
      const order = [selected, phase, mode, target.q, target.r].join('|');
      expect(clicks).toEqual(state.open ? [order] : []);
      acted += clicks.length;
    }
    expect(acted).toBeGreaterThan(3);
  },
  120_000,
);
