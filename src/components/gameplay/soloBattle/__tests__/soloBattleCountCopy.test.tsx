/**
 * Solo battle count copy reads "1 hex" / "2 hexes" and "1 weapon" /
 * "2 weapons" through the shared plural owner.
 * @spec openspec/specs/game-engine-orchestration/spec.md
 */
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import type { IMovementRangeHex, IUnitGameState } from '@/types/gameplay';
import type { IGameSession } from '@/types/gameplay';
import type { IMovementCapability } from '@/types/gameplay/HexGridInterfaces';

import { Facing, MovementType } from '@/types/gameplay';

import { MovementControls, WeaponControls } from '../SoloBattleControls';
import { UnitInspector } from '../SoloBattlePanels';

const noop = (): void => undefined;

const unit = {
  id: 'u1',
  facing: Facing.North,
  position: { q: 0, r: 0 },
  armor: {},
  structure: {},
  heat: 0,
  pilotWounds: 0,
  pilotConscious: true,
  movementThisTurn: MovementType.Walk,
} as unknown as IUnitGameState;

const movement = {
  walkMP: 4,
  runMP: 6,
  jumpMP: 0,
} as unknown as IMovementCapability;

function renderMovement(pathLength: number): void {
  const path = Array.from({ length: pathLength }, (_, q) => ({ q, r: 0 }));
  const destination = {
    hex: path[path.length - 1],
    mpCost: pathLength - 1,
    path,
  } as unknown as IMovementRangeHex;
  render(
    <MovementControls
      movement={movement}
      unit={unit}
      movementType={MovementType.Walk}
      destinations={[destination]}
      chosen={destination}
      facing={unit.facing}
      busy={false}
      onMovementType={noop}
      onDestination={noop}
      onFacing={noop}
      onAction={noop}
      order={{
        kind: 'accepted',
        mpCost: pathLength - 1,
        forecast: {
          heatGenerated: 1,
          attackerToHitModifier: 1,
          evasion: 0,
          checks: [],
        },
      }}
    />,
  );
}

function renderWeapons(distance: number, selected: number): void {
  const weapons = ['w1', 'w2'].map((id) => ({
    id,
    name: id,
    heat: 3,
    bracket: 'short',
    available: true,
    note: '',
  }));
  render(
    <WeaponControls
      unitId="u1"
      targets={[{ unitId: 'e1', name: 'Enemy', distance }]}
      targetId="e1"
      weapons={weapons as never}
      weaponIds={weapons.slice(0, selected).map((weapon) => weapon.id)}
      busy={false}
      onTarget={noop}
      onToggleWeapon={noop}
      onAction={noop}
    />,
  );
}

function renderInspector(hexesMovedThisTurn: number): void {
  const session = {
    currentState: { units: { u1: { ...unit, hexesMovedThisTurn } } },
    units: [{ id: 'u1', name: 'Atlas', structureByLocation: {} }],
  } as unknown as IGameSession;
  render(
    <UnitInspector
      session={session}
      names={{ u1: 'Atlas' }}
      unitId="u1"
      mine={false}
      movement={undefined}
    />,
  );
}

it.each([
  [2, '1 hex along path · '],
  [3, '2 hexes along path · '],
])('path of %s hexes reads %s', (pathLength, text) => {
  renderMovement(pathLength);
  expect(screen.getByText(/along path/).textContent).toMatch(
    new RegExp(`^${text}`),
  );
});

it.each([
  [1, '1 hex'],
  [2, '2 hexes'],
])('target at distance %s reads %s', (distance, text) => {
  renderWeapons(distance, 1);
  expect(screen.getByText('Enemy').nextSibling?.textContent).toBe(text);
});

it.each([
  [1, '1 weapon · +3 heat'],
  [2, '2 weapons · +6 heat'],
])('%s selected weapons read %s', (selected, text) => {
  renderWeapons(4, selected);
  expect(screen.getByText(/ heat$/).textContent).toBe(text);
});

it.each([
  [0, 'walk · 0 hexes'],
  [1, 'walk · 1 hex'],
  [2, 'walk · 2 hexes'],
])('inspector moved %s reads %s', (moved, text) => {
  renderInspector(moved);
  expect(screen.getByText('Moved').nextSibling?.textContent).toBe(text);
});
