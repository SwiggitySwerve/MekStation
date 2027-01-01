/** Picking woods as a target: the click, the weapons offered and the order. */
import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import type { IHexTerrain } from '@/types/gameplay';

import { catalogBattle } from '@/engine/__tests__/catalogBattle';
import {
  adjacent,
  depot,
  placements,
  roster,
  units,
} from '@/engine/__tests__/damageableCover.test-helpers';
import { InteractiveSession } from '@/engine/GameEngine';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { useGameplayStore } from '@/stores/useGameplayStore';
import { GameEventType, TerrainType } from '@/types/gameplay';
import { INFANTRY_PROTECTED } from '@/utils/gameplay/attackRefusal';
import { previewHexAttack } from '@/utils/gameplay/hexAttack';
import { START_FIRES } from '@/utils/gameplay/hexFireId';
import { coordToKey, hexLine, hexNeighbor } from '@/utils/gameplay/hexMath';
import { createGridFromHexTerrain } from '@/utils/gameplay/sessionTerrain';
import { terrainStringFromFeatures } from '@/utils/gameplay/terrainEncoding';

import { useHexAttackPick } from '../HexAttackDialog';

function battle(
  minRange = 0,
  name?: string,
  binId = 'bin',
  rules: readonly string[] = [],
  tiles: readonly IHexTerrain[] = [],
  weaponCount = 1,
  secondFoe = false,
) {
  const grid = createGridFromHexTerrain(7, [
    ...tiles,
    {
      coordinate: adjacent,
      elevation: 0,
      features: [{ type: TerrainType.LightWoods, level: 1 }],
    },
  ]);
  const [shooter, defender] = units(weaponCount);
  const attacker = {
    ...shooter,
    weapons: shooter.weapons.map((weapon) => ({
      ...weapon,
      minRange,
      ...(name && { name }),
    })),
    ...(name && {
      ammoConstruction: [
        {
          binId,
          weaponType: name,
          location: 'left_torso',
          maxRounds: 5,
          damagePerRound: 5,
          isExplosive: true,
        },
      ],
    }),
  };
  const live = new InteractiveSession(
    7,
    10,
    new SeededRandom(42),
    grid,
    [attacker],
    secondFoe ? [defender, { ...defender, id: 'second' }] : [defender],
    secondFoe
      ? [
          ...roster,
          {
            ...roster.find(({ id }) => id === 'target')!,
            id: 'second',
            name: 'Second Foe',
          },
        ]
      : roster,
    {},
    undefined,
    rules,
  );
  live.advancePhase();
  live.advancePhase();
  useGameplayStore.setState({
    interactiveSession: live,
    session: live.getSession(),
  });
  return { live, grid };
}

function Screen({
  live,
  grid,
  hex,
}: ReturnType<typeof battle> & { hex: { q: number; r: number } }) {
  const pick = useHexAttackPick({
    session: live.getSession(),
    grid,
    attackerId: 'attacker',
    onHexClick: () => undefined,
  });
  return (
    <>
      <button onClick={() => pick.onHexClick?.(hex)}>click hex</button>
      {pick.dialog}
    </>
  );
}

const declared = (live: InteractiveSession) =>
  live
    .getSession()
    .events.filter(({ type }) => type === GameEventType.HexAttackDeclared);

it('offers the woods of a clicked hex and sends the order', () => {
  const { live, grid } = battle();
  render(<Screen live={live} grid={grid} hex={adjacent} />);
  fireEvent.click(screen.getByText('click hex'));

  expect(screen.getByText('Shoot at Woods')).toBeInTheDocument();
  expect(screen.getByRole('checkbox')).toBeChecked();
  expect(screen.getByText(/To hit \d+\+|Always hits/)).toBeInTheDocument();
  fireEvent.click(screen.getByTestId('hex-attack-fire'));

  expect(declared(live)).toHaveLength(1);
  expect(screen.queryByText('Shoot at Woods')).not.toBeInTheDocument();
});

it('aims artillery at an aircraft over the hex or at the ground', () => {
  const { session: live } = catalogBattle(
    'battlemechs/3-succession-wars/experimental/Atlas C 3',
    8,
    'aerospace/Stuka STU-K5',
  );
  useGameplayStore.setState({
    interactiveSession: live,
    session: live.getSession(),
  });
  const hex = live.getSession().currentState.units.target.position;
  render(<Screen live={live} grid={live.getGrid()} hex={hex} />);
  fireEvent.click(screen.getByText('click hex'));

  const ground = screen.getByRole('button', { name: 'The Ground' });
  const aircraft = screen.getByRole('button', { name: 'target' });
  expect(aircraft).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByText(/To hit 6\+.*Flak -2/)).toBeInTheDocument();
  fireEvent.click(ground);
  expect(screen.queryByText(/Flak/)).not.toBeInTheDocument();
  fireEvent.click(aircraft);
  fireEvent.click(screen.getByTestId('hex-attack-fire'));

  expect(declared(live)[0]?.payload).toMatchObject({
    weaponAttacks: [expect.objectContaining({ flakTargetId: 'target' })],
  });
});

it('drops the bomb of a flying squad on the hex below it', () => {
  const { session: live, attacker } = catalogBattle(
    'battlearmor/Sylph Battle Armor (Sqd4)',
    0,
  );
  useGameplayStore.setState({
    interactiveSession: live,
    session: live.getSession(),
  });
  const hex = live.getSession().currentState.units.target.position;
  render(<Screen live={live} grid={live.getGrid()} hex={hex} />);
  fireEvent.click(screen.getByText('click hex'));

  // Of the squad's weapons only the rack is offered.
  expect(screen.getByRole('checkbox')).toBeChecked();
  expect(screen.getByText(/To hit 4\+/)).toBeInTheDocument();
  expect(screen.getByTestId('artillery-blast')).toHaveTextContent(
    /^targetDamage 10$/,
  );
  fireEvent.click(screen.getByTestId('hex-attack-fire'));

  const rack = attacker.weapons.find(({ id }) => id.includes('microbomb'))!;
  expect(declared(live)[0]?.payload).toMatchObject({
    targetKind: 'micro-bomb',
    hex,
    weaponAttacks: [expect.objectContaining({ weaponId: rack.id })],
  });
});

it('sends nothing once every weapon is unchecked', () => {
  const { live, grid } = battle();
  render(<Screen live={live} grid={grid} hex={adjacent} />);
  fireEvent.click(screen.getByText('click hex'));
  fireEvent.click(screen.getByRole('checkbox'));
  expect(screen.getByTestId('hex-attack-fire')).toBeDisabled();
  expect(declared(live)).toEqual([]);
});

it('strikes a building next door, once the arm holds its fire', () => {
  const hex = hexNeighbor(placements[0].position, placements[0].facing);
  const { live, grid } = battle(
    0,
    undefined,
    undefined,
    [],
    [
      {
        ...depot,
        coordinate: hex,
        features: [{ ...depot.features[0], level: 2 }],
      },
    ],
  );
  render(<Screen live={live} grid={grid} hex={hex} />);
  fireEvent.click(screen.getByText('click hex'));
  fireEvent.click(screen.getByLabelText('Medium Laser'));
  expect(screen.getByTestId('hex-attack-fire')).toBeDisabled();

  fireEvent.click(screen.getByLabelText('Punch (Left Arm)'));
  expect(screen.getByLabelText('Punch (Left Arm)')).toBeChecked();
  fireEvent.click(screen.getByLabelText('Kick (Right Leg)'));
  expect(screen.getByLabelText('Punch (Left Arm)')).not.toBeChecked();
  expect(screen.getByLabelText('Kick (Right Leg)')).toHaveAccessibleDescription(
    'Always hits · Damage 10',
  );
  fireEvent.click(screen.getByRole('button', { name: 'Strike Building' }));
  expect(declared(live)[0]?.payload).toMatchObject({
    weaponAttacks: [{ weaponId: 'strike:kick:rightLeg' }],
  });
});

it('stays closed on a hex with nothing to shoot at', () => {
  const { live, grid } = battle();
  render(<Screen live={live} grid={grid} hex={{ q: 0, r: 0 }} />);
  fireEvent.click(screen.getByText('click hex'));
  expect(screen.queryByTestId('hex-attack-fire')).not.toBeInTheDocument();
});

it('states the chance to hit in percent', () => {
  // Range 9: gunnery 2, immobile -4 and minimum range +6 make 4+.
  const { live, grid } = battle(14);
  render(<Screen live={live} grid={grid} hex={adjacent} />);
  fireEvent.click(screen.getByText('click hex'));
  expect(screen.getByText(/To hit 4\+ \(92%\)/)).toBeInTheDocument();
});

/** The first hex one of the attacker's weapons can put these rounds on. */
function firstShotHex(
  live: ReturnType<typeof battle>['live'],
  grid: ReturnType<typeof battle>['grid'],
  rounds: Pick<Parameters<typeof previewHexAttack>[0], 'homing' | 'round'>,
) {
  const weapons = useGameplayStore.getState().hexAttackWeapons('attacker');
  const hex = [...grid.hexes.values()]
    .map(({ coord }) => coord)
    .find((coord) =>
      previewHexAttack({
        session: live.getSession(),
        grid,
        attackerId: 'attacker',
        hex: coord,
        targetKind: 'artillery',
        ...rounds,
        unitWeapons: weapons,
      }).weapons.some(({ shot }) => shot),
    );
  if (!hex) throw new Error('No hex can be fired on');
  return hex;
}

it('fires homing rounds when the player picks them', () => {
  const { live, grid } = battle(0, 'Arrow IV', 'arrowivhomingammo');
  const hex = firstShotHex(live, grid, { homing: true });
  render(<Screen live={live} grid={grid} hex={hex} />);
  fireEvent.click(screen.getByText('click hex'));

  // The only bin holds homing rounds.
  expect(screen.getByText('Out of ammunition')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Homing' }));
  // A chosen answer never looks like the button that fires.
  const filled = (name: string) =>
    screen.getByRole('button', { name }).getAttribute('data-battle-action') ===
    'primary';
  expect(screen.getByRole('button', { name: 'Homing' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  expect(filled('Homing')).toBe(false);
  expect(filled('Fire at Hex')).toBe(true);
  expect(screen.getByText(/To hit 4\+/)).toBeInTheDocument();
  expect(screen.getByText(/marked by TAG this round/)).toBeInTheDocument();
  expect(screen.queryByTestId('artillery-blast')).toBeNull();
  fireEvent.click(screen.getByTestId('hex-attack-fire'));
  expect(declared(live)[0]?.payload).toMatchObject({
    weaponAttacks: [{ homing: true, toHitNumber: 4 }],
  });
});

it.each([
  ['fascam', 'FASCAM Mines', /lays mines in the hex/, 0],
  ['smoke', 'Smoke', /six around it in heavy smoke for three more rounds/, 0],
  ['flechette', 'Flechette', /hurts infantry/, 2],
] as const)(
  'fires %s rounds without showing a blast',
  (round, name, hint, damage) => {
    const { live, grid } = battle(0, 'Sniper', `${round}-sniper-ammo`);
    const hex = firstShotHex(live, grid, { round });
    render(<Screen live={live} grid={grid} hex={hex} />);
    fireEvent.click(screen.getByText('click hex'));
    expect(screen.getByText('Out of ammunition')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Homing' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name }));
    expect(screen.getByText(hint)).toBeInTheDocument();
    expect(screen.queryByTestId('artillery-blast')).toBeNull();
    fireEvent.click(screen.getByTestId('hex-attack-fire'));
    expect(declared(live)[0]?.payload).toMatchObject({
      weaponAttacks: [{ round, damage }],
    });
  },
);

it('names the damage of cluster rounds, 5 less than the standard shell', () => {
  const { live, grid } = battle(0, 'Sniper', 'cluster-sniper-ammo');
  const { target } = live.getSession().currentState.units;
  render(<Screen live={live} grid={grid} hex={target.position} />);
  fireEvent.click(screen.getByText('click hex'));
  fireEvent.click(screen.getByRole('button', { name: 'Cluster' }));
  expect(screen.getByTestId('artillery-blast')).toHaveTextContent(/Damage 15/);
});

it('lets the player choose which of several marks a homing round follows', () => {
  const { live, grid } = battle(
    0,
    'Arrow IV',
    'arrowivhomingammo',
    [],
    [],
    1,
    true,
  );
  const { target } = live.getSession().currentState.units;
  render(<Screen live={live} grid={grid} hex={target.position} />);
  fireEvent.click(screen.getByText('click hex'));
  expect(screen.queryByRole('group', { name: 'Unit to Follow' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Homing' }));
  expect(
    screen.getByRole('button', { name: 'Nearest to This Hex' }),
  ).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(screen.getByRole('button', { name: 'Second Foe' }));
  fireEvent.click(screen.getByTestId('hex-attack-fire'));
  expect(declared(live)[0]?.payload).toMatchObject({
    weaponAttacks: [{ homing: true, homingTargetId: 'second' }],
  });
});

it('offers artillery any hex and names everyone in the blast', () => {
  const { live, grid } = battle(0, 'Thumper Cannon');
  const { attacker, target } = live.getSession().currentState.units;
  render(<Screen live={live} grid={grid} hex={target.position} />);
  fireEvent.click(screen.getByText('click hex'));

  expect(screen.getByText('Shoot at Hex')).toBeInTheDocument();
  expect(screen.getByTestId('artillery-blast')).toHaveTextContent(/Damage 5/);
  expect(screen.getByTestId('artillery-blast')).not.toHaveTextContent(
    /Your Side/,
  );
  fireEvent.click(screen.getByTestId('hex-attack-fire'));
  expect(declared(live)[0]?.payload).toMatchObject({
    targetKind: 'artillery',
    hex: target.position,
  });
  // The rest of the unit's guns may still fire.
  expect(live.getSession().currentState.units.attacker.lockState).toBe(
    attacker.lockState,
  );
});

it('offers to set the hex on fire with Starting Fires', () => {
  const { live, grid } = battle(0, undefined, 'bin', [START_FIRES]);
  render(<Screen live={live} grid={grid} hex={adjacent} />);
  fireEvent.click(screen.getByText('click hex'));
  fireEvent.click(screen.getByRole('button', { name: 'Set on Fire' }));
  expect(screen.getByText('Set Hex on Fire')).toBeInTheDocument();
  expect(screen.getByText(/A hit lights it on 7\+/)).toBeInTheDocument();
  fireEvent.click(screen.getByTestId('hex-attack-fire'));
  expect(declared(live)[0].payload).toMatchObject({ targetKind: 'ignite' });
});

it('keeps the unit firing when a weapon is left for another target', () => {
  const { live, grid } = battle(0, undefined, undefined, [], [], 2);
  useGameplayStore.getState().selectUnit('attacker');
  render(<Screen live={live} grid={grid} hex={adjacent} />);
  fireEvent.click(screen.getByText('click hex'));
  expect(
    screen.queryByRole('button', { name: 'Fire and Keep Shooting' }),
  ).not.toBeInTheDocument();
  fireEvent.click(screen.getAllByRole('checkbox')[1]);
  fireEvent.click(
    screen.getByRole('button', { name: 'Fire and Keep Shooting' }),
  );
  expect(declared(live)).toHaveLength(1);
  expect(live.getSession().events.at(-1)).toBe(declared(live)[0]);
  expect(useGameplayStore.getState().ui.selectedUnitId).toBe('attacker');
});

it.each([
  ['says why the platoon the player sees inside is no target', true],
  ['says nothing about a platoon the player has not seen', false],
])('%s', (_, seen) => {
  const { session: live } = catalogBattle(
    'battlemechs/2-star-league/standard/Atlas AS7-D',
    3,
    'infantry/foot-platoon-rifle',
  );
  const { units } = live.getSession().currentState;
  const hex = units.target.position;
  const grid = live.getGrid();
  const board = new Map(grid.hexes);
  board.set(coordToKey(hex), {
    ...board.get(coordToKey(hex))!,
    terrain: terrainStringFromFeatures([
      { type: TerrainType.Building, level: 1, constructionFactor: 40 },
    ]),
  });
  useGameplayStore.setState({
    interactiveSession: live,
    session: live.getSession(),
  });
  // Hidden Information, and a hill between them for the one not seen.
  const between = coordToKey(hexLine(units.attacker.position, hex)[1]);
  if (!seen) board.set(between, { ...board.get(between)!, elevation: 9 });
  const session = live.getSession();
  const fogged = {
    ...session,
    config: { ...session.config, fogOfWar: true },
  };
  render(
    <Screen
      live={{ getSession: () => fogged } as InteractiveSession}
      grid={{ ...grid, hexes: board }}
      hex={hex}
    />,
  );
  fireEvent.click(screen.getByText('click hex'));
  expect(screen.getByText('Shoot at Building')).toBeInTheDocument();
  expect(screen.queryAllByText(INFANTRY_PROTECTED)).toHaveLength(seen ? 1 : 0);
});
