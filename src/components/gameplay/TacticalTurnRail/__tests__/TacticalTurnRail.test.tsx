import '@testing-library/jest-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';

import type { IPhaseQueueProjection } from '@/hooks/gameplay';
import type { IGameUnit, IUnitGameState } from '@/types/gameplay';
import type { ShellMode } from '@/types/gameplay/TacticalShellInterfaces';

import { GamePhase, GameSide, LockState } from '@/types/gameplay';

import { TacticalTurnRail } from '../TacticalTurnRail';
import { state } from './railUnitState.test-helpers';

const byId = (id: string): HTMLElement => screen.getByTestId(id);
function showSide(name: string) {
  const heading = screen.getByRole('button', {
    name: new RegExp('^' + name + ' [0-9]+$'),
  });
  if (heading.getAttribute('aria-expanded') !== 'true')
    fireEvent.click(heading);
  expect(screen.getByRole('list', { name: name + ' Force' })).toBeVisible();
  return heading;
}

const unit = (id: string, name: string, side: GameSide): IGameUnit =>
  ({ id, name, side, unitRef: id }) as IGameUnit;
const GAME_UNITS = [
  unit('allied-live', 'Atlas', GameSide.Player),
  unit('opposing-live', 'Marauder', GameSide.Opponent),
  unit('allied-destroyed', 'Centurion', GameSide.Player),
  unit('opposing-withdrawn', 'Locust', GameSide.Opponent),
];
const UNIT_STATES = {
  'allied-live': state('allied-live', GameSide.Player),
  'allied-destroyed': state('allied-destroyed', GameSide.Player, {
    destroyed: true,
  }),
  'opposing-live': state('opposing-live', GameSide.Opponent),
  'opposing-withdrawn': state('opposing-withdrawn', GameSide.Opponent, {
    hasRetreated: true,
  }),
};
const projection = (
  activeUnitId: string | null,
  gameUnits: readonly IGameUnit[],
  phase: GamePhase = GamePhase.Movement,
  unresolvedUnits: readonly string[] = ['allied-live', 'opposing-live'],
): IPhaseQueueProjection => ({
  round: 2,
  phase,
  activeSide: GameSide.Player,
  activeUnitId,
  fogTurnInProgress: false,
  initiativeOrder: gameUnits.map((gameUnit) => gameUnit.id),
  unresolvedUnits,
  blockers: [],
});

interface RailFixtureOptions {
  readonly activeUnitId?: string | null;
  readonly shellMode?: ShellMode;
  readonly playerSide?: GameSide;
  readonly gameUnits?: readonly IGameUnit[];
  readonly unitStates?: Record<string, IUnitGameState>;
  readonly phase?: GamePhase;
  readonly unresolvedUnits?: readonly string[];
  readonly isHiddenFromViewer?: (unitId: string) => boolean;
}

function renderRail({
  activeUnitId = 'allied-live',
  shellMode = 'combat',
  playerSide = GameSide.Player,
  gameUnits = GAME_UNITS,
  unitStates = UNIT_STATES,
  phase = GamePhase.Movement,
  unresolvedUnits,
  isHiddenFromViewer = () => false,
}: RailFixtureOptions = {}): void {
  render(
    <TacticalTurnRail
      projection={projection(activeUnitId, gameUnits, phase, unresolvedUnits)}
      gameUnits={gameUnits}
      unitStates={unitStates}
      shellMode={shellMode}
      playerSide={playerSide}
      turn={2}
      phase={phase}
      isHiddenFromViewer={isHiddenFromViewer}
      selectedUnitId={null}
      onUnitSelect={jest.fn()}
    />,
  );
}

describe('TacticalTurnRail force framing', () => {
  it('groups viewer-relative forces with operational and terminal counts', () => {
    renderRail({ playerSide: GameSide.Opponent });
    expect(showSide('Allied')).toHaveAccessibleDescription(
      /1 operational .*1 withdrawn/,
    );
    expect(byId('rail-force-allied-list')).toHaveTextContent('Marauder');
    expect(showSide('Enemy')).toHaveAccessibleDescription(/1 eliminated/);
    expect(byId('rail-force-opposing-list')).toHaveTextContent('Atlas');
  });

  it('counts a captured unit apart from the withdrawn and operational ones', () => {
    renderRail({
      unitStates: {
        ...UNIT_STATES,
        'opposing-withdrawn': state('opposing-withdrawn', GameSide.Opponent, {
          hasRetreated: true,
          capturedBy: 'allied-live',
        }),
      },
    });
    const force = showSide('Enemy');
    expect(force).toHaveAccessibleDescription(/1 operational .*1 captured/);
    expect(force).not.toHaveAccessibleDescription(/withdrawn/);
  });

  it('shows terminal labels without marking a terminal cursor current', () => {
    renderRail({ activeUnitId: 'allied-destroyed' });
    showSide('Allied');
    const eliminated = byId('rail-unit-allied-destroyed');
    expect(eliminated).toHaveTextContent('Eliminated');
    expect(within(eliminated).getByText('Centurion')).toHaveClass(
      'line-through',
    );
    expect(within(eliminated).getByText('Eliminated')).not.toHaveClass(
      'line-through',
    );
    showSide('Enemy');
    expect(byId('rail-unit-opposing-withdrawn')).toHaveTextContent('Withdrawn');
    expect(screen.queryByRole('button', { current: true })).toBeNull();
  });

  it.each([
    ['allied-live', LockState.Pending],
    ['opposing-live', LockState.Pending],
    ['allied-live', LockState.Resolved],
  ])(
    'shows an ejected unit as skipped with cursor %s and lock %s',
    (activeUnitId, lockState) => {
      renderRail({
        activeUnitId,
        unitStates: {
          ...UNIT_STATES,
          'allied-live': state('allied-live', GameSide.Player, {
            hasEjected: true,
            lockState,
          }),
        },
      });

      const ejected = byId('rail-unit-allied-live');
      expect(ejected).toHaveAttribute('data-status', 'skipped');
      expect(ejected).toHaveAccessibleName('Atlas — Skipped');
      expect(ejected).not.toHaveAttribute('aria-current');
      expect(screen.queryByTestId('rail-unit-allied-live-live')).toBeNull();
    },
  );

  it.each(['gm', 'spectator'] as const)(
    'uses fixed force labels in %s mode',
    (shellMode) => {
      renderRail({ shellMode, playerSide: GameSide.Opponent });
      showSide('Player');
      showSide('Opponent');
    },
  );

  it.each([
    [{ destroyed: true, isWithdrawing: true }, 'destroyed', 'Eliminated'],
    [{ isWithdrawing: true }, 'withdrawn', 'Withdrawn'],
    [{ hasRetreated: true }, 'withdrawn', 'Withdrawn'],
    [
      { hasRetreated: true, capturedBy: 'opposing-live' },
      'captured',
      'Captured',
    ],
  ] as const)(
    'preserves terminal label precedence after ejection: %j',
    (flags, status, label) => {
      renderRail({
        unitStates: {
          ...UNIT_STATES,
          'allied-live': state('allied-live', GameSide.Player, {
            hasEjected: true,
            ...flags,
          }),
        },
      });
      const ejected = byId('rail-unit-allied-live');
      expect(ejected).toHaveAttribute('data-status', status);
      expect(ejected).toHaveTextContent(label);
      expect(ejected).not.toHaveAttribute('aria-current');
    },
  );

  it('keeps missing-side units visible in an Unassigned group', () => {
    const gameUnit = unit(
      'unassigned-live',
      'Unknown Contact',
      GameSide.Player,
    );
    const unitState = state('unassigned-live', GameSide.Player);
    Reflect.deleteProperty(gameUnit, 'side');
    Reflect.deleteProperty(unitState, 'side');

    renderRail({
      activeUnitId: 'unassigned-live',
      gameUnits: [...GAME_UNITS, gameUnit],
      unitStates: { ...UNIT_STATES, 'unassigned-live': unitState },
    });

    showSide('Unassigned');
    expect(
      screen.getByRole('button', { name: 'Unknown Contact — Active' }),
    ).toBeVisible();
    expect(byId('rail-unit-unassigned-live')).toHaveAttribute(
      'data-side',
      'unassigned',
    );
    expect(screen.getAllByRole('button', { current: true })).toEqual([
      byId('rail-unit-unassigned-live'),
    ]);
  });
});

describe('TacticalTurnRail activation-eligible prone units (V211-03)', () => {
  // A fallen (prone) 'Mech still owes its phase action — it may attempt to
  // stand — so the rail must never label it Skipped. Only units that cannot
  // act (shut down / unconscious pilot) are skipped, mirroring the engine's
  // `isPhaseActivationEligible` gate.
  const withAllied = (patch: Partial<IUnitGameState>) => ({
    ...UNIT_STATES,
    'allied-live': state('allied-live', GameSide.Player, patch),
  });

  it('keeps a prone active unit active and prompts a stand attempt', () => {
    renderRail({ unitStates: withAllied({ prone: true }) });
    const token = byId('rail-unit-allied-live');
    expect(token).toHaveAttribute('data-status', 'active');
    expect(token).toHaveAttribute('aria-current', 'true');
    expect(token).toHaveTextContent('Prone');
  });

  it('shows a prone unit that has not activated yet as upcoming', () => {
    renderRail({
      activeUnitId: 'opposing-live',
      unitStates: withAllied({ prone: true }),
    });
    expect(byId('rail-unit-allied-live')).toHaveAttribute(
      'data-status',
      'upcoming',
    );
  });

  it.each([
    ['shut down', { shutdown: true }],
    ['unconscious', { pilotConscious: false }],
  ] as const)('still skips a %s unit', (_label, patch) => {
    renderRail({ unitStates: withAllied({ prone: true, ...patch }) });
    expect(byId('rail-unit-allied-live')).toHaveAttribute(
      'data-status',
      'skipped',
    );
  });
});

// Live solo: a committed move leaves the unit Locked (not Resolved). The
// phase queue already counts it done (0 pending, End Phase open), so the
// rail must read the same queue rather than its own lock-state guess.
describe('TacticalTurnRail per-unit phase progress', () => {
  const locked = {
    'allied-live': state('allied-live', GameSide.Player, {
      lockState: LockState.Locked,
    }),
    'opposing-live': state('opposing-live', GameSide.Opponent, {
      lockState: LockState.Locked,
    }),
  };

  it('shows committed movers as Moved once the queue has no pending units', () => {
    renderRail({
      activeUnitId: null,
      unitStates: { ...UNIT_STATES, ...locked },
      unresolvedUnits: [],
    });
    const atlas = byId('rail-unit-allied-live');
    expect(atlas).toHaveAttribute('data-status', 'completed');
    expect(atlas).toHaveAccessibleName('Atlas — Moved');
    showSide('Enemy');
    expect(byId('rail-unit-opposing-live')).toHaveAccessibleName(
      'Marauder — Moved',
    );
    showSide('Allied');
    expect(byId('rail-unit-allied-destroyed')).toHaveTextContent('Eliminated');
    showSide('Enemy');
    expect(byId('rail-unit-opposing-withdrawn')).toHaveTextContent('Withdrawn');
  });

  it('labels units the queue still waits on as Pending', () => {
    renderRail({ activeUnitId: 'allied-live' });
    expect(byId('rail-unit-allied-live')).toHaveAccessibleName(
      'Atlas — Active',
    );
    const waiting = byId('rail-unit-opposing-live');
    expect(waiting).toHaveAttribute('data-status', 'upcoming');
    expect(waiting).toHaveAccessibleName('Marauder — Pending');
  });

  it.each([GamePhase.WeaponAttack, GamePhase.PhysicalAttack])(
    'shows finished units as Done in %s',
    (phase) => {
      renderRail({
        phase,
        activeUnitId: 'opposing-live',
        unresolvedUnits: ['opposing-live'],
        unitStates: { ...UNIT_STATES, ...locked },
      });
      showSide('Allied');
      expect(byId('rail-unit-allied-live')).toHaveAccessibleName(
        'Atlas — Done',
      );
    },
  );

  it.each([GamePhase.Initiative, GamePhase.Heat, GamePhase.End])(
    'uses a neutral label outside activation phases (%s)',
    (phase) => {
      renderRail({
        phase,
        activeUnitId: null,
        unresolvedUnits: [],
        unitStates: {
          ...UNIT_STATES,
          'allied-live': state('allied-live', GameSide.Player, {
            lockState: LockState.Resolved,
          }),
        },
      });
      for (const id of ['allied-live', 'opposing-live']) {
        showSide(id === 'allied-live' ? 'Allied' : 'Enemy');
        expect(byId(`rail-unit-${id}`)).toHaveAttribute(
          'data-status',
          'standby',
        );
        expect(byId(`rail-unit-${id}`)).toHaveTextContent('Standby');
      }
      showSide('Allied');
      expect(byId('rail-unit-allied-destroyed')).toHaveTextContent(
        'Eliminated',
      );
    },
  );

  it('keeps a hidden exit pending while the phase still needs orders', () => {
    renderRail({
      activeUnitId: 'allied-live',
      unresolvedUnits: ['allied-live'],
      unitStates: { ...UNIT_STATES, 'opposing-live': locked['opposing-live'] },
      isHiddenFromViewer: (id) => id.startsWith('opposing-'),
    });
    expect(
      screen.getByRole('list', { name: 'Units left to act' }),
    ).toHaveTextContent('Locust');
    expect(screen.queryByTestId('rail-unit-opposing-live')).toBeNull();
  });

  it('closes the queue without revealing an unseen exit on the enemy side', () => {
    renderRail({
      activeUnitId: null,
      unresolvedUnits: [],
      unitStates: { ...UNIT_STATES, ...locked },
      isHiddenFromViewer: (id) => id.startsWith('opposing-'),
    });
    expect(
      screen.queryByRole('list', { name: 'Units left to act' }),
    ).toBeNull();
    showSide('Enemy');
    expect(byId('rail-unit-opposing-live')).toHaveAccessibleName(
      'Marauder — Moved',
    );
    // Left the queue without acting: reads like any unit yet to act, so fog
    // still hides the withdrawal itself.
    const exited = byId('rail-unit-opposing-withdrawn');
    expect(exited).toHaveAttribute('data-status', 'upcoming');
    expect(exited).toHaveAccessibleName('Locust — Pending');
  });

  it('keeps a hidden unit the queue waits on visibly pending', () => {
    renderRail({
      activeUnitId: 'allied-live',
      isHiddenFromViewer: (id) => id === 'opposing-live',
    });
    expect(byId('rail-unit-opposing-live')).toHaveAccessibleName(
      'Marauder — Pending',
    );
  });
});
