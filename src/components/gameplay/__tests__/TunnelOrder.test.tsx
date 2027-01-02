/** Going into a tunnel from the movement bar: the order, the map and the log. */
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  within,
} from '@testing-library/react';

import { place } from '@/engine/__tests__/catalogBattle';
import {
  collapse,
  eventsOf,
  FOOT,
  MECH,
  stateOf,
  toMoveOf,
  toTurn,
  tunnelBattle,
  type ITunnelSetting,
} from '@/engine/__tests__/tunnelBattle.test-helpers';
import { useGameplayStore } from '@/stores/useGameplayStore';
import { GameEventType, GamePhase, GameSide } from '@/types/gameplay';
import { bunkerAt } from '@/types/gameplay/Bunker';
import { TerrainType } from '@/types/gameplay/TerrainTypes';

import { BattleSurface } from '../compactBattle/BattleSurface';
import { withoutEnemySecrets } from '../GameplayLayout.fogEvents';
import {
  MapTunnelsLayer,
  TunnelRow,
  TunnelsProvider,
} from '../HexMapDisplay/MapTunnels';
import { TunnelExitLayer } from '../HexMapDisplay/TunnelExitLayer';
import { MovementIntentComposer } from '../MovementIntentComposer/MovementIntentComposer';
import { leaveTunnelChoice, useTunnelPick } from '../tunnelChoice';
import { TunnelOrder } from '../TunnelOrder';
import { UnitsBelow } from '../UnitsBelow';

type Battle = ReturnType<typeof tunnelBattle>['battle'];

/** The movement bar of a unit, and the exits on the map. */
function show(battle: Battle, unitId = 'mole'): void {
  cleanup();
  const session = battle.getSession();
  useGameplayStore.getState().resetComposition();
  useGameplayStore.setState((store) => ({
    interactiveSession: battle,
    session,
    ui: { ...store.ui, selectedUnitId: unitId },
  }));
  const capability = battle.getMovementCapability(unitId);
  render(
    <>
      <MovementIntentComposer
        context={{
          active: true,
          capability,
          capabilityOf: (id) => battle.getMovementCapability(id),
          unit: session.currentState.units[unitId],
          commandContext: {
            activeUnitId: unitId,
            selectedUnitId: unitId,
            targetUnitId: null,
            hoveredHex: null,
            phase: GamePhase.Movement,
            canAct: true,
            movementCapability: capability,
          },
          movementHeatProfile: undefined,
          session,
        }}
      />
      <svg>
        <TunnelExitLayer session={session} playerSide={GameSide.Player} />
      </svg>
      <UnitsBelow session={session} side={GameSide.Player} />
    </>,
  );
}

const ready = (setting?: ITunnelSetting) => {
  const made = tunnelBattle(setting);
  toMoveOf(made.battle);
  return made;
};
const THREE: ITunnelSetting = {
  exits: [
    { q: 0, r: -8 },
    { q: 4, r: -8 },
  ],
};
const order = () => screen.getByRole('button', { name: 'Enter Tunnel' });
const exitChosen = (battle: Battle) =>
  eventsOf(battle, GameEventType.TunnelExitChosen);

afterEach(leaveTunnelChoice);

it('offers each exit with its turns below and above ground, and goes in', () => {
  const { battle, exits } = ready(THREE);
  show(battle);
  fireEvent.click(order());
  expect(screen.getByTestId('tunnel-exit-2')).toHaveTextContent(
    /^Entrance 22 Turns · 8 above ground$/,
  );
  // On the map as well, with the round of coming up.
  expect(screen.getByTestId('tunnel-exit-hex-2')).toHaveTextContent('R2');
  expect(screen.getByTestId('tunnel-exit-hex-3')).toBeInTheDocument();
  expect(order()).toBeDisabled();

  fireEvent.click(screen.getByTestId('tunnel-exit-3'));
  expect(screen.getByTestId('tunnel-due')).toHaveTextContent(
    'Up at the End of Round 2',
  );
  expect(exitChosen(battle)).toEqual([]);
  fireEvent.click(order());
  expect(exitChosen(battle)).toMatchObject([
    { payload: { unitId: 'mole', exit: exits[1], due: 2 } },
  ]);

  show(battle, 'friend');
  expect(screen.getByTestId('unit-below-mole')).toHaveTextContent(
    'Up at the End of Round 2',
  );
  expect(screen.getByTestId('tunnel-exit-of-mole')).toHaveTextContent('R2');
});

it('brings an exit picked in the list into view, and none tapped on the map', () => {
  const { battle, exits } = ready(THREE);
  show(battle);
  fireEvent.click(order());
  const { result } = renderHook(() => useTunnelPick(battle.getSession().id));
  act(() => result.current!.place(exits[0]!));
  expect(screen.getByTestId('tunnel-exit-2')).toBeChecked();
  expect(result.current).not.toHaveProperty('show');
  fireEvent.click(screen.getByTestId('tunnel-exit-3'));
  expect(result.current).toMatchObject({ show: exits[1] });
});

it('stands beside the unit on a phone only while it can be given', () => {
  const { battle, exits } = ready();
  const [shortcut, systems] = [
    document.createElement('div'),
    document.createElement('div'),
  ];
  const showPanel = jest.fn();
  const draw = () =>
    render(
      <BattleSurface.Provider
        value={{ phone: true, shortcut, systems, showPanel } as never}
      >
        <TunnelOrder
          session={battle.getSession()}
          unitId="mole"
          capability={battle.getMovementCapability('mole')}
          onEnter={jest.fn()}
        />
      </BattleSurface.Provider>,
    );
  const { unmount } = draw();
  const button = within(shortcut).getByRole('button', { name: 'Enter Tunnel' });
  fireEvent.click(button);
  expect(showPanel).toHaveBeenCalledWith('equipment', button);
  expect(within(systems).getByTestId('tunnel-exits')).toBeTruthy();
  unmount();
  collapse(battle, exits[0]!);
  draw();
  expect(shortcut).toBeEmptyDOMElement();
  expect(within(systems).getByTestId('tunnel-refusal')).toBeTruthy();
});

it('records nothing when the choice is taken back', () => {
  const { battle } = ready(THREE);
  const before = battle.getSession();
  show(battle);
  fireEvent.click(order());
  fireEvent.click(screen.getByTestId('tunnel-exit-2'));
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(screen.queryByTestId('tunnel-exits')).toBeNull();
  expect(order()).toBeEnabled();
  expect(battle.getSession()).toBe(before);
  expect(stateOf(battle).units['mole']).toBeDefined();
});

it('takes the only exit at once and says who can work it out', () => {
  const { battle } = ready();
  show(battle);
  fireEvent.click(order());
  expect(screen.getByRole('radio')).toBeChecked();
  expect(
    screen.getByTitle(/whoever sees the unit go in knows where it comes up/),
  ).toBeInTheDocument();
});

it('is greyed out with its reason', () => {
  const { battle, exits } = ready();
  collapse(battle, exits[0]!);
  show(battle);
  expect(order()).toBeDisabled();
  expect(screen.getByTestId('tunnel-refusal')).toHaveTextContent(
    'No other entrance of this tunnel stands',
  );
});

it("is no order of a 'Mech, nor of a platoon beside the entrance", () => {
  const { battle, home } = ready({ player: { mole: FOOT, friend: MECH } });
  show(battle, 'friend');
  expect(screen.queryByRole('button', { name: 'Enter Tunnel' })).toBeNull();
  place(battle, { mole: { q: home.q + 1, r: home.r } });
  show(battle);
  expect(screen.queryByRole('button', { name: 'Enter Tunnel' })).toBeNull();
});

it('names an entrance on the map and in its tooltip, collapsed or not', () => {
  const tunnels = [
    {
      id: 'north',
      name: 'Tunnel North',
      size: 'hatch' as const,
      entrances: [
        { q: 1, r: 2 },
        { q: 3, r: 4 },
        { q: 5, r: 6 },
      ],
    },
  ];
  const standing = {
    coordinate: { q: 1, r: 2 },
    elevation: 0,
    features: [bunkerAt(1, 2)],
  };
  const fallen = {
    coordinate: { q: 3, r: 4 },
    elevation: 0,
    features: [{ type: TerrainType.Rubble, level: 1 }],
  };
  render(
    <TunnelsProvider value={tunnels}>
      <svg>
        <MapTunnelsLayer hexTerrain={[standing, fallen]} />
      </svg>
      <TunnelRow terrain={standing} />
      <TunnelRow terrain={fallen} />
      <TunnelRow terrain={{ ...fallen, coordinate: { q: 0, r: 0 } }} />
    </TunnelsProvider>,
  );
  const mark = screen.getByTestId('map-tunnel-1,2');
  expect(mark).toHaveAccessibleName('Tunnel North: Entrance 1 of 3');
  expect(mark.querySelector('[data-icon-name="tunnel"]')).not.toBeNull();
  expect(screen.queryByTestId('map-tunnel-3,4')).toBeNull();
  expect(
    screen.getAllByTestId('terrain-tunnel').map((row) => row.textContent),
  ).toEqual([
    'Tunnel North: Entrance 1 of 3',
    'Tunnel North: Entrance 2 of 3, Collapsed',
  ]);
});

it('keeps the exit out of the log the other side reads', () => {
  const { battle, home, exits } = ready(THREE);
  battle.enterTunnel('mole', exits[0]!);
  toTurn(battle, 2);
  const { events, units } = battle.getSession();
  const read = (side: GameSide) =>
    withoutEnemySecrets(events, units, side)
      .filter(({ type }) =>
        [GameEventType.UnitWentBelow, GameEventType.TunnelExitChosen].includes(
          type,
        ),
      )
      .map(({ payload }) => payload);
  const seen = { unitId: 'mole', tunnelId: 'north', entrance: home };
  const secret = { unitId: 'mole', exit: exits[0], due: 2 };
  expect(read(GameSide.Player)).toEqual([seen, secret]);
  expect(read(GameSide.Opponent)).toEqual([seen]);
});

it('shows no exit to a screen that was not told one', () => {
  const { battle, exits } = ready();
  battle.enterTunnel('mole', exits[0]!);
  const session = battle.getSession();
  const { comesUp: _, ...untold } = stateOf(battle).below!['mole']!;
  const told = {
    ...session,
    currentState: { ...session.currentState, below: { mole: untold } },
  };
  render(
    <>
      <svg>
        <TunnelExitLayer session={told} playerSide={GameSide.Player} />
      </svg>
      <UnitsBelow session={told} side={undefined} />
    </>,
  );
  expect(screen.queryByTestId('tunnel-exit-layer')).toBeNull();
  expect(screen.getByTestId('unit-below-mole')).not.toHaveTextContent('Round');
});
