import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import React from 'react';

import type { ISelectedUnitProjection } from '@/lib/battle-session/planning/selectedUnit';

import { Facing, GameSide, LockState, MovementType } from '@/types/gameplay';
import * as ammoOwner from '@/utils/gameplay/ammoTracking/weapons';

import * as sections from '../CombatPlanningPanel.sections';
import { lrm10 } from './lrm10.fixtures';

const { MovementPlanningSection, PhysicalAttackPlanningSection } = sections;

// Count calls while running the real owner; SWC exports cannot be spied on in place.
jest.mock('@/utils/gameplay/ammoTracking/weapons', () => {
  const actual = jest.requireActual<
    typeof import('@/utils/gameplay/ammoTracking/weapons')
  >('@/utils/gameplay/ammoTracking/weapons');
  return { ...actual, ammoFromWeapons: jest.fn(actual.ammoFromWeapons) };
});

const selected: ISelectedUnitProjection = {
  id: 'attacker',
  unit: {
    id: 'attacker',
    name: 'Attacker',
    side: GameSide.Player,
    unitRef: 'attacker-ref',
    pilotRef: 'attacker-pilot',
    gunnery: 4,
    piloting: 5,
  },
  state: {
    id: 'attacker',
    side: GameSide.Player,
    position: { q: 0, r: 0 },
    facing: Facing.Southeast,
    heat: 0,
    movementThisTurn: MovementType.Stationary,
    hexesMovedThisTurn: 0,
    armor: {},
    structure: {},
    destroyedLocations: [],
    destroyedEquipment: [],
    ammo: {},
    pilotWounds: 0,
    pilotConscious: true,
    destroyed: false,
    lockState: LockState.Pending,
  },
};

describe('planning sections', () => {
  it('offers movement and physical planning only; weapon attacks belong to the composer', () => {
    expect(Object.keys(sections).sort()).toEqual([
      'MovementPlanningSection',
      'PhysicalAttackPlanningSection',
    ]);
  });
});

describe('MovementPlanningSection command surface', () => {
  it('uses a readout instead of duplicating the movement mode buttons', () => {
    render(
      <MovementPlanningSection
        className=""
        movementType={MovementType.Run}
        walkMP={4}
        runMP={6}
        jumpMP={0}
        plannedMovement={null}
        planReady={false}
        mpCost={0}
        onTypeChange={jest.fn()}
        onFacingSelect={jest.fn()}
        onCommit={jest.fn()}
      />,
    );

    expect(screen.queryByTestId('movement-type-switcher')).toBeNull();
    expect(screen.getByTestId('movement-mode-readout')).toHaveTextContent(
      'Mode: Run',
    );
    expect(screen.getByTestId('movement-mode-readout')).toHaveTextContent(
      'Walk 4 MP / Run 6 MP / Jump 0 MP',
    );
  });
});

function selectedWithRounds(rounds: number): ISelectedUnitProjection {
  return {
    ...selected,
    state: {
      ...selected.state,
      ammoState: {
        bin: {
          binId: 'bin',
          weaponType: 'lrm-10',
          location: 'right_torso',
          remainingRounds: rounds,
          maxRounds: 12,
          isExplosive: true,
        },
      },
    },
  };
}

describe('planning-section ammunition memoization', () => {
  beforeEach(() => jest.clearAllMocks());

  it('keeps the live Physical Attack weapon list locked and shows current ammo badges', () => {
    const projection = jest.mocked(ammoOwner.ammoFromWeapons);
    const onIntentChange = jest.fn();
    const props: React.ComponentProps<typeof PhysicalAttackPlanningSection> = {
      className: '',
      selected: selectedWithRounds(2),
      attackPlan: {
        targetUnitId: 'target',
        selectedWeapons: [],
        weaponModeError: null,
      },
      weapons: [lrm10],
      onIntentChange,
    };
    const { rerender } = render(<PhysicalAttackPlanningSection {...props} />);
    expect(screen.getByTestId('weapon-list-locked')).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    expect(screen.getByText('Ammo: 2')).toBeInTheDocument();
    // No target distance: no range is marked and no minimum-range warning.
    expect(screen.queryByTestId(/^weapon-min-range-/)).toBeNull();
    expect(projection).toHaveBeenCalledTimes(1);
    rerender(
      <PhysicalAttackPlanningSection {...props} className="unrelated" />,
    );
    expect(projection).toHaveBeenCalledTimes(1);
    rerender(
      <PhysicalAttackPlanningSection
        {...props}
        selected={selectedWithRounds(0)}
      />,
    );
    expect(screen.getByText('No Ammo')).toBeInTheDocument();
    expect(projection).toHaveBeenCalledTimes(2);
    expect(onIntentChange).not.toHaveBeenCalled();
  });
});
