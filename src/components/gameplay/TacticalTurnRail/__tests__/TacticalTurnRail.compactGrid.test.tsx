import '@testing-library/jest-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';

import type { IGameUnit, IUnitGameState } from '@/types/gameplay';

import { GamePhase, GameSide } from '@/types/gameplay';

import type { TacticalTurnRailProps } from '../TacticalTurnRail.types';

import { deriveLabelNames } from '../../tabletop/labelNames';
import { TacticalTurnRail } from '../TacticalTurnRail';
import { shortUnitLabels } from '../TacticalTurnRail.labels';
import { state } from './railUnitState.test-helpers';

const unit = (id: string, name: string, side: GameSide): IGameUnit =>
  ({ id, name, side, unitRef: id }) as IGameUnit;

const UNITS = [
  unit('a1', 'Atlas AS7-D', GameSide.Player),
  unit('a2', 'Atlas AS7-K', GameSide.Player),
  unit('a3', 'Centurion CN9-A', GameSide.Player),
  unit('o1', 'Marauder MAD-3R', GameSide.Opponent),
  unit('o2', 'Locust LCT-1V', GameSide.Opponent),
];
const STATES: Record<string, IUnitGameState> = {
  a1: state('a1', GameSide.Player),
  a2: state('a2', GameSide.Player),
  a3: state('a3', GameSide.Player, { destroyed: true }),
  o1: state('o1', GameSide.Opponent),
  o2: state('o2', GameSide.Opponent, { prone: true }),
};

function props(
  overrides: Partial<TacticalTurnRailProps> = {},
): TacticalTurnRailProps {
  return {
    projection: {
      round: 2,
      phase: GamePhase.Movement,
      fogTurnInProgress: false,
      activeSide: GameSide.Player,
      activeUnitId: 'a1',
      initiativeOrder: UNITS.map((u) => u.id),
      // a2 has moved; a1 is moving; the opposing units still owe a move.
      unresolvedUnits: ['a1', 'o1', 'o2'],
      blockers: [],
    },
    gameUnits: UNITS,
    unitStates: STATES,
    shellMode: 'combat',
    playerSide: GameSide.Player,
    turn: 2,
    phase: GamePhase.Movement,
    isHiddenFromViewer: () => false,
    selectedUnitId: 'o1',
    onUnitSelect: jest.fn(),
    ...overrides,
  };
}

/** Text a sighted user sees: everything except screen-reader-only spans. */
function visibleText(element: HTMLElement): string {
  const clone = element.cloneNode(true) as HTMLElement;
  clone.querySelectorAll('.sr-only').forEach((node) => node.remove());
  return (clone.textContent ?? '').trim();
}

const token = (id: string): HTMLElement =>
  screen.getByTestId(`rail-unit-${id}`);

describe('shortUnitLabels', () => {
  it('keeps pilot numbers out of campaign chassis labels and the weapon wheel', () => {
    const units = [
      { id: 'a', name: 'Atlas AS7-D (Pilot 2)' },
      { id: 'b', name: 'Locust LCT-1V (Raider 1)' },
      {
        id: 'c',
        name: 'Vulture Prime (Kim Lee)',
        designName: 'Vulture Prime',
      },
    ];
    for (const mode of ['rail', 'pill'] as const) {
      expect([...shortUnitLabels(units, mode).values()]).toEqual([
        'Atlas',
        'Locust',
        'Vulture',
      ]);
    }
  });
  it('numbers equal designs like the map does', () => {
    const own = ['unit-1', 'unit-2', 'unit-10'].map((id) => ({
      id,
      name: `Hunchback HBK-4G (Pilot ${id})`,
      side: GameSide.Player,
    }));
    const map = deriveLabelNames(
      own.map(({ id, ...unit }) => ({ ...unit, unitId: id, designation: id })),
    );
    const pill = shortUnitLabels(own, 'pill');
    expect(own.map(({ id }) => pill.get(id))).toEqual([
      'Hunchback 1',
      'Hunchback 3',
      'Hunchback 2',
    ]);
    for (const { id } of own) expect(pill.get(id)).toBe(map.get(id)?.full);
  });
  it('keeps the chassis in the wider unit pill and the compact code on the rail', () => {
    const units = [
      { id: 't', name: 'Thunderbolt TDR-5S' },
      { id: 'b', name: 'BattleMaster BLR-1G' },
    ];
    expect(Array.from(shortUnitLabels(units).values())).toEqual([
      'TDR-5S',
      'BLR-1G',
    ]);
    expect(Array.from(shortUnitLabels(units, 'pill').values())).toEqual([
      'Thunderbolt',
      'BattleMaster',
    ]);
  });
  it('uses the chassis when unique, the model code when the chassis repeats', () => {
    const labels = shortUnitLabels(UNITS);
    expect(Object.fromEntries(labels)).toEqual({
      a1: 'AS7-D',
      a2: 'AS7-K',
      a3: 'Centurion',
      o1: 'Marauder',
      o2: 'Locust',
    });
  });

  it('uses a readable variant for long names without bare letters, instance numbers or private ids', () => {
    const labels = shortUnitLabels([
      { id: 't', name: 'Thunderbolt TDR-5S' },
      { id: 'w1', name: 'Wendigo (Prime)' },
      { id: 'w2', name: 'Wendigo-VP A' },
      { id: 'b1', name: 'BattleMaster BLR-1G 1' },
      { id: 'b2', name: 'BattleMaster BLR-1G 2' },
      { id: 'raw-equipment-identifier', name: '' },
    ]);
    expect(Object.fromEntries(labels)).toEqual({
      t: 'TDR-5S',
      w1: 'Wendigo',
      w2: 'Wend-VP',
      b1: 'Battl 1',
      b2: 'Battl 2',
      'raw-equipment-identifier': 'Unit',
    });
  });

  it('keeps abbreviated names unique when long callsigns share a prefix', () => {
    const labels = shortUnitLabels([
      { id: 'a', name: 'Thunderstrike' },
      { id: 'b', name: 'Thunderstorm' },
      { id: 'c', name: 'Thunder' },
    ]);
    expect(new Set(labels.values()).size).toBe(3);
    expect(labels.get('c')).toBe('Thunder');
    for (const name of labels.values())
      expect(name.length).toBeLessThanOrEqual(9);
  });

  it('keeps ordinal suffixes in view for identical names', () => {
    const labels = shortUnitLabels([
      unit('x', 'Atlas AS7-D', GameSide.Player),
      unit('y', 'Atlas AS7-D', GameSide.Opponent),
      unit('z', 'Elemental', GameSide.Opponent),
    ]);
    expect(Object.fromEntries(labels)).toEqual({
      x: 'Atlas 1',
      y: 'Atlas 2',
      z: 'Elemental',
    });
  });
});

// Unit names carry no separate chassis field, so the label owner has to keep
// every chassis word that precedes the model code or configuration.
describe('shortUnitLabels with multiword chassis', () => {
  it('preserves multiword names when no model is available', () => {
    const labels = shortUnitLabels([
      { id: 'one', name: 'Red Fox' },
      { id: 'two', name: 'Red Dawn' },
      { id: 't', name: 'Mad Cat A 2' },
    ]);
    expect(Object.fromEntries(labels)).toEqual({
      one: 'Red Fox',
      two: 'Red Dawn',
      t: 'Mad Cat',
    });
  });

  it('falls back to the model code when a multiword chassis exceeds the cell', () => {
    const labels = shortUnitLabels([
      { id: 'hawk', name: 'Shadow Hawk SHD-2H' },
      { id: 'turtle', name: 'Great Turtle GTR-1' },
    ]);
    // Neither lone first word ("Shadow", "Great") identifies the chassis.
    expect(Object.fromEntries(labels)).toEqual({
      hawk: 'SHD-2H',
      turtle: 'GTR-1',
    });
    for (const name of labels.values())
      expect(name.length).toBeLessThanOrEqual(9);
  });

  it('cuts a long name without a model code at a word', () => {
    const squad = { id: 's', name: 'Elemental Squad' };
    for (const surface of ['rail', 'pill'] as const)
      expect(shortUnitLabels([squad], surface).get('s')).toBe('Elemental');
    const two = [squad, { id: 't', name: 'Elemental Point' }];
    expect([...shortUnitLabels(two, 'pill').values()]).toEqual([
      'Elemental 1',
      'Elemental 2',
    ]);
  });

  it('starts with the name when its brackets hold several words', () => {
    const platoon = { id: 'p', name: 'Foot Platoon (AFFS) (Sappers 2315+)' };
    expect(shortUnitLabels([platoon], 'pill').get('p')).toBe('Foot Platoon');
    expect(shortUnitLabels([platoon]).get('p')).toBe('Foot');
  });

  it.each([
    ['Clan Field Gunners (LBX10)', 'Clan', 'Clan Field'],
    ['Phalanx Battle Armor (B)(Sqd4)', 'Phalanx', 'Phalanx'],
    ['Foot (Rifle 3047+ Early)', 'Foot', 'Foot'],
  ])('ends %s before its brackets', (name, rail, pill) => {
    const units = [{ id: 'p', name }];
    expect(shortUnitLabels(units).get('p')).toBe(rail);
    expect(shortUnitLabels(units, 'pill').get('p')).toBe(pill);
  });

  it('distinguishes repeated multiword chassis by model code', () => {
    const labels = shortUnitLabels([
      { id: 'h1', name: 'Shadow Hawk SHD-2H' },
      { id: 'h2', name: 'Shadow Hawk SHD-5M' },
      { id: 'cat', name: 'Mad Cat Prime' },
    ]);
    expect(Object.fromEntries(labels)).toEqual({
      h1: 'SHD-2H',
      h2: 'SHD-5M',
      cat: 'Mad Cat',
    });
  });
});

describe('TacticalTurnRail unit list', () => {
  const showAllies = () =>
    fireEvent.click(screen.getByRole('button', { name: /^Allied / }));
  it('shows a whole multiword chassis on the cell with one status word in its name', () => {
    const units = [
      unit('cat', 'Mad Cat Prime', GameSide.Player),
      unit('dog', 'Mad Dog Prime', GameSide.Player),
      unit('hawk', 'Shadow Hawk SHD-2H', GameSide.Opponent),
    ];
    render(
      <TacticalTurnRail
        {...props({
          gameUnits: units,
          unitStates: Object.fromEntries(
            units.map((u) => [u.id, state(u.id, u.side)]),
          ),
          selectedUnitId: null,
          projection: {
            ...props().projection,
            activeUnitId: 'dog',
            initiativeOrder: units.map((u) => u.id),
            // cat has moved; dog is moving; hawk still owes a move.
            unresolvedUnits: ['dog', 'hawk'],
          },
        })}
      />,
    );
    expect(visibleText(token('hawk'))).toBe('Shadow Hawk');
    expect(token('hawk')).toHaveAccessibleName('Shadow Hawk SHD-2H — Pending');
    showAllies();
    expect(visibleText(token('cat'))).toBe('Mad Cat');
    expect(visibleText(token('dog'))).toBe('Mad Dog');
    // Unique labels carry no ordinal, so the full name is announced once and
    // the status word appears only once, after the separator.
    expect(token('cat')).toHaveAccessibleName('Mad Cat Prime — Moved');
    expect(token('cat')).toHaveAttribute('title', 'Mad Cat Prime — Moved');
    expect(token('dog')).toHaveAccessibleName('Mad Dog Prime — Active');
    expect(screen.queryByTestId('rail-unit-cat-label-suffix')).toBeNull();
    expect(visibleText(token('cat'))).not.toContain('Moved');
  });

  it('resolves collisions between one unit’s model code and another unit’s short name', () => {
    const labels = shortUnitLabels([
      unit('p1', 'Atlas AS7-D', GameSide.Player),
      unit('p2', 'Atlas AS7-K', GameSide.Player),
      unit('e', 'AS7-D Bolt', GameSide.Opponent),
    ]);
    expect(new Set(labels.values()).size).toBe(3);
  });
  it('keeps detailed counts out of the visible force labels', () => {
    render(<TacticalTurnRail {...props()} />);
    const force = screen.getByRole('button', { name: 'Allied 3' });
    expect(visibleText(force)).toBe('Allied 3');
    expect(force).toHaveAccessibleDescription(
      /1 available .*2 operational .*1 eliminated/,
    );
  });
  it('shows only a short unique name on each cell, keeping the long name accessible', () => {
    render(<TacticalTurnRail {...props()} />);
    expect(visibleText(token('o1'))).toBe('Marauder');
    expect(visibleText(token('o2'))).toBe('Locust');
    expect(token('o1')).toHaveAccessibleName('Marauder MAD-3R — Pending');
    showAllies();
    expect(visibleText(token('a1'))).toBe('AS7-D');
    expect(visibleText(token('a2'))).toBe('AS7-K');
    expect(visibleText(token('a3'))).toBe('Centurion');
    expect(token('a1')).toHaveAccessibleName('Atlas AS7-D — Active');
    expect(token('a2')).toHaveAccessibleName('Atlas AS7-K — Moved');
    expect(token('a3')).toHaveAccessibleName('Centurion CN9-A — Eliminated');
    expect(token('a1')).toHaveAttribute('title', 'Atlas AS7-D — Active');
  });

  it('fills available units and hollows acted units with a checked square', () => {
    render(<TacticalTurnRail {...props()} />);
    for (const id of ['a1', 'o1', 'o2']) {
      expect(token(id)).toHaveAttribute('data-availability', 'available');
      expect(screen.queryByTestId(`rail-unit-${id}-check`)).toBeNull();
    }
    showAllies();
    const acted = token('a2');
    expect(acted).toHaveAttribute('data-availability', 'acted');
    expect(within(acted).getByTestId('rail-unit-a2-check')).toBeVisible();
  });

  it('keeps active, selected and unavailable visually distinct', () => {
    render(<TacticalTurnRail {...props()} />);
    const active = token('a1');
    const selected = token('o1');
    expect(active).toHaveAttribute('aria-current', 'true');
    expect(active).toHaveAttribute('aria-pressed', 'false');
    expect(selected).toHaveAttribute('aria-pressed', 'true');
    expect(within(active).getByTestId('rail-unit-a1-live')).toBeVisible();
    showAllies();
    const eliminated = token('a3');
    expect(eliminated).toHaveAttribute('data-availability', 'unavailable');
    expect(eliminated).toBeDisabled();
  });

  it('opens a visible loss only through the read-only inspector', () => {
    const onInspectDestroyed = jest.fn();
    const onUnitSelect = jest.fn();
    const rail = props({ onInspectDestroyed, onUnitSelect });
    const { rerender } = render(<TacticalTurnRail {...rail} />);
    showAllies();
    expect(token('a3')).toBeEnabled();
    expect(within(token('a3')).getByText('Wreck')).toBeVisible();
    expect(screen.getByTestId('rail-unit-a3-label-stem')).not.toHaveClass(
      'line-through',
    );
    fireEvent.click(token('a3'));
    expect(onInspectDestroyed).toHaveBeenCalledWith('a3');
    expect(onUnitSelect).not.toHaveBeenCalled();

    rerender(
      <TacticalTurnRail {...rail} isHiddenFromViewer={(id) => id === 'a3'} />,
    );
    expect(token('a3')).not.toHaveAttribute('data-status', 'destroyed');
    expect(within(token('a3')).queryByText('Wreck')).toBeNull();
    fireEvent.click(token('a3'));
    expect(onInspectDestroyed).toHaveBeenCalledTimes(1);
  });

  it('flags a prone unit with a compact glyph while its name stays short', () => {
    render(<TacticalTurnRail {...props()} />);
    expect(within(token('o2')).getByTestId('rail-unit-o2-prone')).toBeVisible();
    expect(token('o2')).toHaveAccessibleName('Locust LCT-1V — Pending · Prone');
  });

  it('selects through the button with mouse and keyboard', () => {
    const onUnitSelect = jest.fn();
    render(<TacticalTurnRail {...props({ onUnitSelect })} />);
    fireEvent.click(token('o2'));
    showAllies();
    token('a2').focus();
    expect(token('a2')).toHaveFocus();
    expect(onUnitSelect).toHaveBeenCalledWith('o2');
    expect(token('a2').tagName).toBe('BUTTON');
  });

  it('keeps a duplicate ordinal visible while only the stem truncates', () => {
    render(
      <TacticalTurnRail
        {...props({
          gameUnits: [
            ...UNITS.slice(0, 3),
            unit('o1', 'Marauder MAD-3R', GameSide.Opponent),
            unit('o2', 'Marauder MAD-3R', GameSide.Opponent),
          ],
        })}
      />,
    );
    const label = screen.getByTestId('rail-unit-o2-label');
    expect(label).toHaveTextContent('Marauder 2');
    expect(token('o1')).toHaveAccessibleName(/Marauder 1.*Marauder MAD-3R/);
    expect(token('o2')).toHaveAccessibleName(/Marauder 2.*Marauder MAD-3R/);
    expect(screen.getByTestId('rail-unit-o2-label-stem')).toHaveClass(
      'truncate',
    );
    const suffix = screen.getByTestId('rail-unit-o2-label-suffix');
    expect(suffix).toHaveTextContent('2');
    expect(suffix).toHaveClass('flex-shrink-0');
    expect(suffix).not.toHaveClass('truncate');
    showAllies();
    // Unique names have no ordinal to protect.
    expect(screen.queryByTestId('rail-unit-a3-label-suffix')).toBeNull();
    expect(visibleText(token('a3'))).toBe('Centurion');
  });
});
