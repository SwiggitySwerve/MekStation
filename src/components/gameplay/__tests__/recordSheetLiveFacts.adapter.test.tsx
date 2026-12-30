/**
 * One live-facts owner feeds the record sheet and the attack preview.
 *
 * - Heat: the volley forecast and the record sheet both show the
 *   dissipation the heat phase applies (`workingHeatSinkCapacity` over
 *   `heatSinks ?? 10`, as `gameSessionHeat.sources.ts` computes it), not the
 *   raw sink count.
 * - Locations: the sheet lists the unit's real combat locations. A quad's
 *   front legs occupy its arm locations (`hitLocation.ts`, MegaMek 48fcb2f64
 *   QuadMek.java:570-578), a tripod adds its center leg, and a vehicle lists
 *   its own. Aircraft and ProtoMechs are in
 *   `recordSheetLiveFacts.familyRows.test.tsx`.
 */
import '@testing-library/jest-dom';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';

import type { IGameSession, IGameUnit, IUnitGameState } from '@/types/gameplay';

import {
  createDemoMaxArmor,
  createDemoMaxStructure,
  createDemoPilotNames,
  createDemoUnitSpas,
  createDemoWeapons,
} from '@/__fixtures__/gameplay';
import { RecordSheetBody } from '@/components/gameplay/GameplayLayout.sections';
import { vehicleCrewState } from '@/components/gameplay/recordSheetLiveFacts';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { buildDefaultComponentDamageState } from '@/utils/gameplay/componentDamage';
import { heatToCome } from '@/utils/gameplay/heatToCome';
import { createVehicleCombatState } from '@/utils/gameplay/vehicleDamage';

import {
  BATTLE_KINDS,
  GamePhase,
  GameplayLayout,
  createDemoSession,
  createInteractiveSessionStub,
} from './addInteractiveCombatCoreUI.smoke.test-helpers';

const OWN = 'unit-player-1';

function sessionWith(
  unitOverrides: Partial<IGameUnit>,
  stateOverrides: Partial<IUnitGameState>,
) {
  const base = createDemoSession();
  return {
    ...base,
    units: base.units.map((unit) =>
      unit.id === OWN ? { ...unit, ...unitOverrides } : unit,
    ),
    currentState: {
      ...base.currentState,
      phase: GamePhase.WeaponAttack,
      units: {
        ...base.currentState.units,
        [OWN]: { ...base.currentState.units[OWN], ...stateOverrides },
      },
    },
  };
}

function renderPreview(
  session: IGameSession,
  heatSinks: Record<string, number>,
) {
  return render(
    <GameplayLayout
      session={session}
      selectedUnitId={OWN}
      onUnitSelect={jest.fn()}
      onAction={jest.fn()}
      isPlayerTurn={true}
      heatSinks={heatSinks}
      interactiveSession={createInteractiveSessionStub(session)}
    />,
  );
}

/** What the volley forecast takes off the heat before the shots and theirs. */
function forecastDissipation(session: IGameSession): number {
  // The facing is locked before the weapons and their heat are there.
  fireEvent.click(screen.getByRole('button', { name: 'Lock Facing' }));
  const [, shots, end] = /^Weapon heat \+(\d+), end heat (\d+)/.exec(
    screen.getByTestId('volley-commit-heat').getAttribute('aria-label') ?? '',
  )!;
  const before =
    session.currentState.units[OWN].heat + heatToCome(session, OWN);
  return before + Number(shots) - Number(end);
}

function renderSheet(
  session: IGameSession,
  heatSinks: Record<string, number>,
  maxArmor: Record<string, Record<string, number>> = createDemoMaxArmor(),
  maxStructure: Record<
    string,
    Record<string, number>
  > = createDemoMaxStructure(),
) {
  const unit = session.units.find((candidate) => candidate.id === OWN)!;
  return render(
    <RecordSheetBody
      selectedUnitId={OWN}
      selectedUnit={session.currentState.units[OWN]}
      selectedUnitInfo={{ name: unit.name, side: unit.side }}
      selectedUnitFromSession={unit}
      selectedUnitFogContact={null}
      maxArmor={maxArmor}
      maxStructure={maxStructure}
      unitWeapons={createDemoWeapons()}
      pilotNames={createDemoPilotNames()}
      heatSinks={heatSinks}
      unitSpas={createDemoUnitSpas()}
      visibleEvents={[]}
    />,
  );
}

describe.each(BATTLE_KINDS)(
  'attack preview and record sheet share working dissipation in %s',
  (_name, kind) => {
    // Hot enough that the forecast ends above zero and shows every sink.
    const damaged = {
      heat: 40,
      componentDamage: {
        ...buildDefaultComponentDamageState(),
        heatSinksDestroyed: 3,
      },
    };

    it('previews double sinks less destroyed sinks, matching the sheet', () => {
      const session = kind(sessionWith({ heatSinkType: 'double' }, damaged));
      const { unmount } = renderPreview(session, { [OWN]: 20 });
      // (20 - 3) double sinks dissipate 34 heat per turn.
      expect(forecastDissipation(session)).toBe(34);
      unmount();

      renderSheet(session, { [OWN]: 20 });
      expect(screen.getByTestId('heat-dissipation')).toHaveTextContent(
        'Dissipation: 34 heat/round',
      );
    });

    it('uses the heat phase default of 10 sinks when the count is unknown', () => {
      const session = kind(sessionWith({}, { heat: 20 }));
      const { unmount } = renderPreview(session, {});
      expect(forecastDissipation(session)).toBe(10);
      unmount();

      renderSheet(session, {});
      expect(screen.getByTestId('heat-dissipation')).toHaveTextContent(
        'Dissipation: 10 heat/round',
      );
    });
  },
);

describe('record sheet lists the unit family real locations', () => {
  it('labels a quad front legs on its arm locations and rear legs on its legs', () => {
    renderSheet(sessionWith({}, { isQuad: true }), { [OWN]: 20 });
    expect(screen.getByTestId('location-row-left_arm')).toHaveTextContent(
      'Front Left Leg',
    );
    expect(screen.getByTestId('location-row-right_arm')).toHaveTextContent(
      'Front Right Leg',
    );
    expect(screen.getByTestId('location-row-left_leg')).toHaveTextContent(
      'Rear Left Leg',
    );
    expect(screen.getByTestId('location-row-right_leg')).toHaveTextContent(
      'Rear Right Leg',
    );
    expect(screen.queryByText('Left Arm')).toBeNull();
    expect(screen.getByTestId('location-row-center_torso')).toHaveTextContent(
      'Center Torso',
    );
    // Torsos keep their rear armor; legs have none.
    expect(
      screen.getByTestId('location-armor-center_torso_rear'),
    ).toHaveTextContent('12/14');
    expect(screen.queryByTestId('location-armor-left_arm_rear')).toBeNull();
  });

  it('adds a tripod center leg from its live state', () => {
    const maxArmor = createDemoMaxArmor();
    const maxStructure = createDemoMaxStructure();
    const session = sessionWith(
      {},
      {
        isTripod: true,
        armor: {
          ...createDemoSession().currentState.units[OWN].armor,
          center_leg: 21,
        },
        structure: {
          ...createDemoSession().currentState.units[OWN].structure,
          center_leg: 11,
        },
      },
    );
    renderSheet(
      session,
      { [OWN]: 20 },
      { ...maxArmor, [OWN]: { ...maxArmor[OWN], center_leg: 30 } },
      { ...maxStructure, [OWN]: { ...maxStructure[OWN], center_leg: 21 } },
    );
    const row = screen.getByTestId('location-row-center_leg');
    expect(row).toHaveTextContent('Center Leg');
    expect(row).toHaveTextContent('21/30');
    expect(row).toHaveTextContent('11/21');
  });

  it('shows an explicit unavailable state when maxima are absent', () => {
    renderSheet(sessionWith({}, {}), { [OWN]: 20 }, {}, {});
    const section = screen.getByTestId('armor-structure-section');
    expect(
      within(section).getByTestId('armor-structure-unavailable'),
    ).toHaveAttribute('data-reason', 'missing-facts');
    expect(within(section).queryAllByTestId(/^location-row-/)).toHaveLength(0);
  });
});

/** Renders a vehicle built with `max`, whose live numbers are `live`. */
function renderVehicle(
  max: Record<string, number>,
  live: Record<string, number> = max,
  destroyed: readonly string[] = [],
) {
  const structure = Object.fromEntries(
    Object.keys(max).map((location) => [location, 5]),
  );
  const state = createVehicleCombatState({
    unitId: OWN,
    motionType: GroundMotionType.TRACKED,
    originalCruiseMP: 4,
    armor: live,
    structure,
  });
  renderSheet(
    sessionWith(
      {},
      {
        combatState: {
          kind: 'vehicle',
          state: { ...state, destroyedLocations: destroyed as never },
        },
      },
    ),
    {},
    { [OWN]: max },
    { [OWN]: structure },
  );
  return screen
    .queryAllByTestId(/^location-row-/)
    .map((row) => within(row).getByRole('rowheader').textContent);
}

describe('record sheet lists a vehicle armor and structure', () => {
  const tank = { Front: 30, Left: 20, Right: 20, Rear: 15, Turret: 25 };

  it('shows the live numbers of each location a four-sided tank has', () => {
    expect(renderVehicle(tank, { ...tank, Front: 4 }, ['Left'])).toEqual([
      'Front',
      'Left SideDESTROYED',
      'Right Side',
      'Rear',
      'Turret',
    ]);
    expect(screen.getByTestId('location-armor-Front')).toHaveTextContent(
      '4/30',
    );
    expect(screen.getByTestId('location-structure-Front')).toHaveTextContent(
      /^5$/,
    );
    // No vehicle has rear armor apart from its Rear location.
    expect(screen.queryByRole('columnheader', { name: 'Rear' })).toBeNull();
  });

  it('shows a VTOL rotor and no turret it lacks', () => {
    expect(
      renderVehicle({ Front: 8, Left: 6, Right: 6, Rear: 5, Rotor: 2 }),
    ).toEqual(['Front', 'Left Side', 'Right Side', 'Rear', 'Rotor']);
  });

  it('shows the corners and both turrets of a large vehicle', () => {
    expect(
      renderVehicle({
        Front: 9,
        'Front Left': 8,
        'Front Right': 8,
        'Rear Left': 7,
        'Rear Right': 7,
        Rear: 6,
        Turret: 9,
        'Turret 2': 9,
      }),
    ).toEqual([
      'Front',
      'Front Left',
      'Front Right',
      'Rear Left',
      'Rear Right',
      'Rear',
      'Turret',
      'Front Turret',
    ]);
  });

  it('leaves out the heat block, which a BattleMech keeps', () => {
    renderVehicle(tank);
    expect(screen.queryByTestId('record-sheet-heat-sinks')).toBeNull();
    expect(screen.queryByTestId('heat-dissipation')).toBeNull();
    cleanup();

    renderSheet(sessionWith({}, {}), { [OWN]: 20 });
    expect(screen.getByTestId('record-sheet-heat-sinks')).toHaveTextContent(
      '20 sinks',
    );
    expect(screen.getByTestId('heat-dissipation')).toBeInTheDocument();
  });

  it('shows its crew in place of pilot wounds, which a BattleMech keeps', () => {
    renderVehicle(tank);
    expect(screen.getByTestId('crew-state')).toHaveTextContent('State Unhurt');
    expect(screen.queryByTestId('pilot-wounds')).toBeNull();
    cleanup();

    renderSheet(sessionWith({}, {}), { [OWN]: 20 });
    expect(screen.getByTestId('pilot-wounds')).toBeInTheDocument();
    expect(screen.queryByTestId('crew-state')).toBeNull();
  });

  it.each([
    [
      GroundMotionType.TRACKED,
      { driverHits: 1, commanderHits: 1, crewStunnedPhases: 2 },
      undefined,
      ['Driver Hit', 'Commander Hit', 'Stunned, 2 Rounds'],
    ],
    [
      GroundMotionType.VTOL,
      { driverHits: 1, commanderHits: 1, crewStunnedPhases: 1 },
      undefined,
      ['Pilot Hit', 'Copilot Hit', 'Stunned, 1 Round'],
    ],
    [GroundMotionType.TRACKED, { driverHits: 2 }, 'crew_killed', ['Killed']],
  ] as const)(
    'names what happened to the crew (%s, %j)',
    (motionType, hits, destructionCause, expected) => {
      const state = createVehicleCombatState({
        unitId: OWN,
        motionType,
        originalCruiseMP: 4,
        armor: tank as Record<string, number>,
        structure: tank as Record<string, number>,
      });
      const session = sessionWith(
        {},
        {
          combatState: {
            kind: 'vehicle',
            state: {
              ...state,
              destructionCause,
              motive: { ...state.motive, ...hits },
            },
          },
        },
      );
      expect(vehicleCrewState(session.currentState.units[OWN])).toEqual(
        expected,
      );
    },
  );

  it('keeps a fogged vehicle to the contact panel', () => {
    const session = sessionWith({}, {});
    render(
      <RecordSheetBody
        selectedUnitId={OWN}
        selectedUnit={null}
        selectedUnitInfo={{ name: 'Contact', side: session.units[0].side }}
        selectedUnitFromSession={session.units[0]}
        selectedUnitFogContact={{ status: 'unknown' } as never}
        maxArmor={{ [OWN]: tank }}
        maxStructure={{ [OWN]: tank }}
        unitWeapons={{}}
        pilotNames={{}}
        heatSinks={{}}
        unitSpas={{}}
        visibleEvents={[]}
      />,
    );
    expect(screen.queryByTestId('record-sheet')).toBeNull();
    expect(screen.queryAllByTestId(/^location-/)).toHaveLength(0);
  });
});
