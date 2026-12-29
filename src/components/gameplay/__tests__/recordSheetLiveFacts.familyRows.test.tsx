/**
 * Record sheet rows for aircraft and ProtoMechs, and the armor line of a
 * platoon. Every state is built by the engine's initialisers and damaged by
 * its own damage owners, so the row keys are the ones damage events carry.
 */
import '@testing-library/jest-dom';
import { render, screen, waitFor, within } from '@testing-library/react';

import type {
  IDamageAppliedPayload,
  IGameEvent,
  IGameState,
  IGameUnit,
  IUnitGameState,
} from '@/types/gameplay';

import { createDemoSession } from '@/__fixtures__/gameplay';
import { RecordSheetDisplay } from '@/components/gameplay/RecordSheetDisplay';
import { recordSheetWeaponLocationLabels } from '@/components/gameplay/recordSheetLiveFacts';
import { FiringArc, GameEventType } from '@/types/gameplay';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { InfantryArmorKit } from '@/types/unit/PersonnelInterfaces';
import { ProtoChassis, ProtoLocation } from '@/types/unit/ProtoMechInterfaces';
import {
  POSITION,
  SAMPLE_AERO_INIT,
  SAMPLE_BA_INIT,
  SAMPLE_GROUNDED_DROPSHIP,
  SAMPLE_PROTO_INIT,
  baseGameUnit,
  makeInfantryUnit,
} from '@/utils/gameplay/gameState/__tests__/initialization.combatState.fixtures';
import { applyDamageApplied } from '@/utils/gameplay/gameState/damageResolution';
import { createInitialUnitState } from '@/utils/gameplay/gameState/initialization';
import { trooperLocation } from '@/utils/gameplay/infantry/smallUnitLocations';
import { resolveNativeMeleeHitEvents } from '@/utils/gameplay/nativeAttackHitEvents';

import { QuickView } from './RecordSheetDisplay.quickView.test-helpers';

const ID = 'unit-1';

function unitState(overrides: Partial<IGameUnit>): IUnitGameState {
  return createInitialUnitState(baseGameUnit(overrides), POSITION);
}

const fighter = () =>
  unitState({
    unitType: UnitType.AEROSPACE,
    aerospaceInit: SAMPLE_AERO_INIT,
  });

const proto = (
  init: NonNullable<IGameUnit['protoMechInit']> = SAMPLE_PROTO_INIT,
) => unitState({ unitType: UnitType.PROTOMECH, protoMechInit: init });

/** Die faces for the location and critical rolls, then 1s. */
function dice(...faces: number[]): () => number {
  return () => faces.shift() ?? 1;
}

/** Hit `target` from the front and fold the damage the engine records. */
function hit(
  target: IUnitGameState,
  damage: number,
  ...faces: number[]
): { state: IUnitGameState; events: readonly IGameEvent[] } {
  const events = resolveNativeMeleeHitEvents({
    gameId: 'game',
    turn: 1,
    history: [],
    attackerId: 'attacker',
    attackerPosition: { q: 0, r: -1 },
    targetState: target,
    damage,
    hitArc: FiringArc.Front,
    d6Roller: dice(...faces),
  })!;
  const state = events
    .filter((event) => event.type === GameEventType.DamageApplied)
    .reduce<IGameState>(
      (game, event) =>
        applyDamageApplied(game, event.payload as IDamageAppliedPayload),
      { ...createDemoSession().currentState, units: { [ID]: target } },
    ).units[ID];
  return { state, events };
}

function damagedLocations(events: readonly IGameEvent[]): string[] {
  return events
    .filter((event) => event.type === GameEventType.DamageApplied)
    .map((event) => (event.payload as IDamageAppliedPayload).location);
}

/** The sheet as the battle screens mount it, with no maxima handed in. */
function sheet(
  state: IUnitGameState,
  events: readonly IGameEvent[] = [],
  armorPerTrooper?: number,
) {
  return (
    <RecordSheetDisplay
      unitName="Unit"
      designation="U-1"
      state={state}
      maxArmor={{}}
      maxStructure={{}}
      weapons={[]}
      pilotName="Pilot"
      gunnery={4}
      piloting={5}
      heatSinks={10}
      unitId={ID}
      events={events}
      armorPerTrooper={armorPerTrooper}
    />
  );
}

function rowNames(): (string | null)[] {
  return screen
    .queryAllByTestId(/^location-row-/)
    .map((row) => within(row).getByRole('rowheader').textContent);
}

function cell(testId: string): string | null {
  return screen.getByTestId(testId).textContent;
}

describe('aircraft rows', () => {
  it('keeps Structural Integrity as the final reading in the compact arc table', () => {
    const { state } = hit(fighter(), 22, 3, 4);
    const { rerender } = render(<QuickView state={state} />);
    const table = screen.getByRole('table', { name: 'Armor by location' });
    const row = within(table).getByTestId('structural-integrity');
    expect(within(table).getAllByRole('row').at(-1)).toBe(row);
    expect(within(row).getByRole('rowheader')).toHaveTextContent(
      'Structural Integrity',
    );
    const reading = within(row).getByRole('cell', { name: '7/8' });
    expect(reading).toHaveTextContent(/^7\/8$/);
    expect(reading).toHaveAttribute('title', '7/8');
    expect(within(reading).getByText('7/8')).toHaveClass(
      'text-tactical-primary',
    );
    rerender(<QuickView state={hit(fighter(), 200, 3, 4).state} />);
    const stripped = within(table).getByTestId('structural-integrity');
    const zero = within(stripped).getByRole('cell', { name: '0/8' });
    expect(zero).toHaveTextContent(/^0\/8$/);
    expect(zero).toHaveAttribute('title', '0/8');
    expect(within(zero).getByText('0/8')).toHaveClass('text-tactical-danger');
    expect(stripped.querySelector('[data-points-left]')).toBeNull();
  });

  it('lists a fighter armor arcs and one Structural Integrity', () => {
    // 2d6 of 7 from the front strikes the nose.
    const { state, events } = hit(fighter(), 22, 3, 4);
    expect(damagedLocations(events)).toEqual(['Nose']);
    render(sheet(state));

    expect(rowNames()).toEqual(['Nose', 'Left Wing', 'Right Wing', 'Aft']);
    expect(cell('location-armor-Nose')).toBe('0/20');
    expect(cell('location-armor-LeftWing')).toBe('15');
    // Half of the 2 points past the armor: 1 SI (Structural Integrity).
    expect(screen.getByTestId('structural-integrity')).toHaveTextContent(
      'Structural Integrity7/8',
    );
    expect(
      screen.queryByRole('columnheader', { name: 'Structure' }),
    ).toBeNull();
    expect(screen.queryByRole('columnheader', { name: 'Rear' })).toBeNull();
    expect(screen.queryAllByTestId(/^location-structure-/)).toHaveLength(0);
  });

  it('names the place of a weapon', () => {
    const name = (location: string) =>
      recordSheetWeaponLocationLabels(location).full;
    expect(
      ['nose', 'left_wing', 'right_side', 'aft', 'fuselage'].map(name),
    ).toEqual(['Nose', 'Left Wing', 'Right Side', 'Aft', 'Fuselage']);
  });

  it('does not mark one arc destroyed when the craft is', () => {
    const { state } = hit(fighter(), 200, 3, 4);
    expect(state.destroyed).toBe(true);
    render(sheet(state));
    expect(screen.queryByTestId('location-destroyed-Nose')).toBeNull();
    expect(screen.getByTestId('structural-integrity')).toHaveTextContent('0/8');
  });

  it('lists a small craft sides in place of wings', () => {
    render(
      sheet(
        unitState({
          unitType: UnitType.SMALL_CRAFT,
          aerospaceInit: SAMPLE_GROUNDED_DROPSHIP.aerospaceInit,
        }),
      ),
    );
    expect(rowNames()).toEqual(['Nose', 'Left Side', 'Right Side', 'Aft']);
    expect(cell('location-armor-RightSide')).toBe('15');
  });
});

describe('ProtoMech rows', () => {
  it('shows live armor and structure where damage events put them', () => {
    // 2d6 of 7 strikes the torso: 6 armor, then 2 of 5 structure.
    const { state, events } = hit(proto(), 8, 3, 4);
    expect(damagedLocations(events)).toEqual([ProtoLocation.TORSO]);
    render(sheet(state));

    expect(rowNames()).toEqual([
      'Head',
      'Torso',
      'Left Arm',
      'Right Arm',
      'Legs',
      'Main Gun',
    ]);
    expect(cell('location-armor-Torso')).toBe('0/6');
    expect(cell('location-structure-Torso')).toBe('3/5');
    expect(cell('location-armor-Legs')).toBe('4');
    expect(cell('location-structure-Main Gun')).toBe('1');
    expect(screen.queryByTestId('structural-integrity')).toBeNull();
  });

  it('marks a location the damage destroyed', () => {
    // 2d6 of 4 strikes the right arm: 2 armor and 1 structure.
    const { state } = hit(proto(), 3, 2, 2);
    render(sheet(state));
    // The name is struck through, the word that says why is not.
    const mark = screen.getByTestId('location-destroyed-Right Arm');
    expect(mark.closest('.line-through')).toBeNull();
    expect(screen.getByText('Right Arm')).toHaveClass('line-through');
    expect(cell('location-structure-Right Arm')).toBe('0/1');
  });

  it('leaves out the arms of a quad and the main gun it lacks', () => {
    const { HEAD, TORSO, LEGS } = ProtoLocation;
    render(
      sheet(
        proto({
          chassisType: ProtoChassis.QUAD,
          hasMainGun: false,
          armorByLocation: { [HEAD]: 2, [TORSO]: 6, [LEGS]: 4 },
          structureByLocation: { [HEAD]: 1, [TORSO]: 5, [LEGS]: 3 },
        }),
      ),
    );
    expect(rowNames()).toEqual(['Head', 'Torso', 'Legs']);
  });

  it('says the maximums are unknown when a location has none', () => {
    const { [ProtoLocation.LEGS]: _legs, ...armorByLocation } =
      SAMPLE_PROTO_INIT.armorByLocation;
    render(sheet(proto({ ...SAMPLE_PROTO_INIT, armorByLocation })));
    expect(screen.getByTestId('armor-structure-unavailable')).toHaveAttribute(
      'data-reason',
      'missing-facts',
    );
    expect(rowNames()).toEqual([]);
  });
});

describe('a damage event flashes its own row', () => {
  it.each([
    ['aircraft', fighter, 5, 'Nose'],
    ['ProtoMech', proto, 2, 'Torso'],
  ] as const)('on an %s', async (_family, build, damage, location) => {
    const { state, events } = hit(build(), damage, 3, 4);
    const view = render(sheet(build()));
    view.rerender(sheet(state, events));
    const flashing = () =>
      screen
        .queryAllByTestId(/^location-armor-/)
        .filter((armor) => armor.querySelector('[data-flashing]'));
    await waitFor(() =>
      expect(flashing()).toEqual([
        screen.getByTestId(`location-armor-${location}`),
      ]),
    );
  });
});

describe('small unit armor', () => {
  const platoon = (armorKit: InfantryArmorKit, damageDivisor?: number) =>
    unitState({
      unitType: UnitType.INFANTRY,
      infantryInit: { ...makeInfantryUnit(), armorKit, damageDivisor },
    });

  it('names a platoon armor kit and damage divisor', () => {
    render(sheet(platoon(InfantryArmorKit.FLAK, 2)));
    expect(screen.getByTestId('small-unit-armor')).toHaveTextContent(
      'Armor Kit: Flak · Damage Divisor: 2',
    );
  });

  it('says nothing for a platoon with neither', () => {
    render(sheet(platoon(InfantryArmorKit.NONE)));
    expect(screen.queryByTestId('small-unit-armor')).toBeNull();
  });

  it('shows a damaged battle armor trooper against full armor', () => {
    // A die of 3 names the third trooper.
    const perTrooper = (points: number) =>
      Object.fromEntries(
        Array.from({ length: SAMPLE_BA_INIT.squadSize }, (_, index) => [
          trooperLocation(index),
          points,
        ]),
      );
    const squad = unitState({
      unitType: UnitType.BATTLE_ARMOR,
      battleArmorInit: SAMPLE_BA_INIT,
      armorByLocation: perTrooper(SAMPLE_BA_INIT.armorPointsPerTrooper),
      structureByLocation: perTrooper(1),
    });
    const { state } = hit(squad, 3, 3);
    const { rerender } = render(
      sheet(state, [], SAMPLE_BA_INIT.armorPointsPerTrooper),
    );
    expect(screen.getByTestId('trooper-row-3')).toHaveTextContent(/5\/8$/);
    expect(screen.getByTestId('trooper-row-1')).toHaveTextContent(
      /^Trooper 18$/,
    );
    rerender(
      <QuickView
        state={state}
        maxArmor={perTrooper(SAMPLE_BA_INIT.armorPointsPerTrooper)}
      />,
    );
    const table = screen.getByRole('table', { name: 'Armor by trooper' });
    expect(within(table).getAllByRole('rowheader')).toHaveLength(5);
    const damaged = within(table).getByRole('cell', { name: '5/8' });
    expect(damaged).toHaveTextContent(/^5\/8$/);
    expect(damaged).toHaveAttribute('title', '5/8');
    rerender(
      <QuickView
        state={hit(squad, 8, 3).state}
        maxArmor={perTrooper(SAMPLE_BA_INIT.armorPointsPerTrooper)}
      />,
    );
    const stripped = within(table).getByTestId('trooper-row-3');
    expect(stripped).not.toHaveAttribute('data-lost');
    const zero = within(stripped).getByRole('cell', { name: '0/8' });
    expect(zero).toHaveTextContent(/^0\/8$/);
    expect(zero).toHaveAttribute('title', '0/8');
  });
});
