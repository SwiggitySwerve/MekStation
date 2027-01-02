/** Whoever shows or speaks a facing names it as the board of the battle lies. */
import { fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';

import { correctionSummary } from '@/pages-modules/gameplay/games/gmTacticalValueCorrections';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  type IBudgetOption,
  type IUnitToken,
  MovementType,
  TokenUnitType,
} from '@/types/gameplay';
import {
  hexagonOf,
  recordOfSize,
  type IBoardSize,
} from '@/utils/gameplay/boardShape';

import { BattleSurface } from '../compactBattle/BattleSurface';
import { formatEvent } from '../EventLogDisplay.formatters';
import { FoggedContactPanel } from '../FoggedContactPanel';
import { BoardDirectionsProvider } from '../HexMapDisplay/BoardDirections';
import { LockInSummary } from '../MovementIntentComposer/LockInSummary';
import { FacingPickerOverlay } from '../overlays/FacingPickerOverlay';
import { waypointRouteDescription } from '../overlays/waypointBadge';
import { WaypointMarker } from '../overlays/WaypointLayer';
import { reviewUnitRows } from '../soloReview/soloReviewModel';
import { tabletopLabelAccessibleName } from '../tabletop/TabletopLabels';
import { GmValueEntry } from '../TacticalActionDock/TacticalActionDock.gmValueEntry';
import {
  createDemoSession,
  createInteractiveSessionStub,
  GameplayLayout,
} from './addInteractiveCombatCoreUI.smoke.test-helpers';

const LONG: IBoardSize = { radius: 19, halfWidth: 11 };
const WIDE: IBoardSize = { radius: 10, halfWidth: 20 };
const HEXAGON = hexagonOf(8);

const on = (size: IBoardSize, ui: React.ReactElement) =>
  render(<BoardDirectionsProvider size={size}>{ui}</BoardDirectionsProvider>);

// A unit that looks along the recorded south.
describe.each([
  ['a long map', LONG, 'SW', 'Southwest'],
  ['a wide map', WIDE, 'SE', 'Southeast'],
  ['a hexagon', HEXAGON, 'S', 'South'],
] as const)('facing 3 on %s', (_, size, short, long) => {
  it('is named by the picker', () => {
    const onSelect = jest.fn();
    on(
      size,
      <BattleSurface.Provider
        value={
          { desktop: false, turning: true, toggleTurning: jest.fn() } as never
        }
      >
        <FacingPickerOverlay
          anchorHex={{ q: 0, r: 0 }}
          selected={Facing.South}
          onSelect={onSelect}
        />
      </BattleSurface.Provider>,
    );
    expect(screen.getByTestId('facing-picker-selection')).toHaveTextContent(
      new RegExp(`^${short}$`),
    );
    expect(screen.getByTestId('facing-picker-trigger')).toHaveAccessibleName(
      `Final facing ${short}`,
    );
    // The order keeps the recorded number.
    fireEvent.click(screen.getByRole('button', { name: 'Turn right' }));
    expect(onSelect).toHaveBeenCalledWith(Facing.Southwest);
  });

  it.each(['board', 'orders'] as const)('is named by Lock In (%s)', (place) => {
    on(
      size,
      <LockInSummary
        id="s"
        placement={place}
        facing={Facing.South}
        budget={
          {
            mode: MovementType.Walk,
            ledgerMp: 1,
            budgetMp: 4,
            heatGenerated: 1,
          } as IBudgetOption
        }
      />,
    );
    expect(screen.getByTestId('movement-lock-in-summary')).toHaveTextContent(
      new RegExp(`Facing ${short}(?![EW])`),
    );
    expect(screen.getByTestId('movement-lock-in-summary')).toHaveAttribute(
      'data-summary-facing',
      '3',
    );
  });

  it('is named by the position entry of the game master', () => {
    const session = createDemoSession();
    const unit = Object.values(session.currentState.units)[0];
    const onChange = jest.fn();
    on(
      size,
      <GmValueEntry
        request={{
          commandId: 'gm.set-position-facing',
          ctx: { selectedUnitId: unit.id, activeUnitId: null },
        }}
        session={session}
        onChange={onChange}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Facing' }));
    const choice = within(
      screen.getByRole('group', { name: 'Facing choices' }),
    ).getByRole('button', { name: short });
    expect(choice).toHaveAttribute('value', '3');
  });

  it('is named by the card of a contact', () => {
    on(
      size,
      <FoggedContactPanel
        name={null}
        designation={null}
        contact={
          {
            lastKnown: { position: { q: 0, r: 0 }, facing: Facing.South },
          } as never
        }
      />,
    );
    expect(screen.getByTestId('fogged-contact-facing')).toHaveTextContent(
      new RegExp(`^${long}$`),
    );
  });

  it('is spoken at the end of a route', () => {
    on(
      size,
      <svg>
        <WaypointMarker hex={{ q: 1, r: 0 }} isLast facing={Facing.South} />
      </svg>,
    );
    expect(screen.getByTestId('waypoint-marker-1-0')).toHaveAccessibleName(
      `Facing ${long}`,
    );
    expect(
      waypointRouteDescription({
        mode: MovementType.Run,
        mp: 3,
        facing: Facing.South,
        board: size,
      }),
    ).toBe(`Run total 3 MP, facing ${long}`);
  });

  it('is spoken with the name of a unit on the map', () => {
    const token = {
      unitType: TokenUnitType.Mech,
      unitId: 'u',
      side: GameSide.Player,
      facing: Facing.South,
    } as IUnitToken;
    const name = {
      base: 'Wasp',
      full: 'Wasp',
      short: 'Wasp',
      accessible: 'Wasp',
      ordinal: null,
    };
    expect(
      tabletopLabelAccessibleName(
        token,
        name,
        false,
        GameSide.Player,
        [],
        size,
      ),
    ).toBe(`Wasp, allied, facing ${long.toLowerCase()}`);
  });

  it('is named by the log and the solo review', () => {
    const placed = formatEvent(
      {
        id: 'e',
        turn: 1,
        type: GameEventType.GmCorrectionApplied,
        payload: {
          family: 'position-facing',
          unitId: 'u',
          position: { q: 2, r: 1 },
          facing: Facing.South,
        },
      } as never,
      {},
      {},
      { board: size },
    );
    expect(placed.text).toBe(`Placed: 2,1 ${short} (GM)`);

    const { currentState, units } = createDemoSession();
    const [first] = units;
    const state = {
      ...currentState,
      units: {
        [first.id]: { ...currentState.units[first.id], facing: Facing.South },
      },
    };
    expect(reviewUnitRows(state, [first], size)).toMatchObject([
      { facing: short },
    ]);
  });

  it('is named in a battle by the board the battle records', () => {
    const base = createDemoSession();
    const id = 'unit-player-1';
    const session = {
      ...base,
      config: { ...base.config, ...recordOfSize(size) },
      currentState: {
        ...base.currentState,
        phase: GamePhase.Movement,
        units: {
          ...base.currentState.units,
          [id]: { ...base.currentState.units[id], facing: Facing.South },
        },
      },
    };
    const { position } = session.currentState.units[id];
    const at = { q: position.q + 1, r: position.r };
    const props = {
      session,
      selectedUnitId: id,
      onUnitSelect: jest.fn(),
      onAction: jest.fn(),
      isPlayerTurn: true,
      interactiveSession: createInteractiveSessionStub(session),
    };
    const intent = {
      composerActive: true,
      composedLegs: [],
      lastWaypointHex: null,
      finalFacing: Facing.South,
      onPopLastWaypoint: jest.fn(),
      onFacingSelect: jest.fn(),
    };
    const { rerender } = render(
      <GameplayLayout {...props} intentComposer={intent} />,
    );
    expect(
      screen.getByRole('button', { name: `Turn in place ${short}` }),
    ).toBeInTheDocument();
    const label = screen
      .getAllByTestId('tabletop-label')
      .find((each) => each.dataset.unitId === id);
    expect(label?.querySelector('title')).toHaveTextContent(
      new RegExp(`, facing ${long.toLowerCase()}(,|$)`),
    );
    rerender(
      <GameplayLayout
        {...props}
        intentComposer={{
          ...intent,
          composedLegs: [
            { from: { hex: position }, to: { hex: at }, path: [at], mpCost: 1 },
          ] as never,
          previewMode: MovementType.Walk,
          budgetOptions: [
            {
              mode: MovementType.Walk,
              ledgerMp: 1,
              budgetMp: 4,
              heatGenerated: 1,
              affordable: true,
            },
          ] as never,
          lastWaypointHex: at,
        }}
      />,
    );
    expect(screen.getByTestId('waypoint-route-total')).toHaveAccessibleName(
      new RegExp(`facing ${long}$`),
    );
    expect(
      correctionSummary(session, [
        { family: 'position-facing', unitId: id, position: at, facing: 3 },
      ] as never),
    ).toContain(`Placed: ${at.q},${at.r} ${short}`);
  });
});
