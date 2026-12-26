/**
 * Compact unit grid in the battle header: one short unique name per cell,
 * fill shows availability, a checked square marks a finished activation and
 * status words stay out of sight (but in the accessible name).
 */
import '@testing-library/jest-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';

import type { IGameUnit, IUnitGameState } from '@/types/gameplay';

import { createMinimalUnitState } from '@/simulation/runner/SimulationRunnerSupport';
import { GamePhase, GameSide } from '@/types/gameplay';

import type { TacticalTurnRailProps } from '../TacticalTurnRail.types';

import { deriveLabelNames } from '../../tabletop/labelNames';
import { TacticalTurnRail } from '../TacticalTurnRail';
import { shortUnitLabels } from '../TacticalTurnRail.labels';

const unit = (id: string, name: string, side: GameSide): IGameUnit =>
  ({ id, name, side, unitRef: id }) as IGameUnit;
const state = (
  id: string,
  side: GameSide,
  patch: Partial<IUnitGameState> = {},
): IUnitGameState => ({
  ...createMinimalUnitState(id, side, { q: 0, r: 0 }),
  ...patch,
});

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

describe('TacticalTurnRail compact unit grid', () => {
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
    expect(visibleText(token('cat'))).toBe('Mad Cat');
    expect(visibleText(token('dog'))).toBe('Mad Dog');
    expect(visibleText(token('hawk'))).toBe('SHD-2H');
    // Unique labels carry no ordinal, so the full name is announced once and
    // the status word appears only once, after the separator.
    expect(token('cat')).toHaveAccessibleName('Mad Cat Prime — Moved');
    expect(token('cat')).toHaveAttribute('title', 'Mad Cat Prime — Moved');
    expect(token('dog')).toHaveAccessibleName('Mad Dog Prime — Active');
    expect(token('hawk')).toHaveAccessibleName('Shadow Hawk SHD-2H — Pending');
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
    const force = screen.getByRole('region', { name: 'Allied Force' });
    expect(visibleText(force)).not.toMatch(
      /operational|eliminated|swipe|withdrawn/i,
    );
    expect(force).toHaveTextContent('1 available');
    expect(force).toHaveTextContent('2 operational');
    // A bare "1/3" beside checked cells reads as a score; say what it counts.
    expect(visibleText(force)).toContain('1 left');
    expect(visibleText(force)).not.toMatch(/\d\/\d/);
    expect(screen.getByTestId('rail-force-allied-count')).toHaveAttribute(
      'aria-hidden',
      'true',
    );
    expect(screen.getByTestId('rail-force-allied-list')).toHaveClass(
      'relative',
    );
  });
  it('shows only a short unique name on each cell, keeping the long name accessible', () => {
    render(<TacticalTurnRail {...props()} />);
    expect(visibleText(token('a1'))).toBe('AS7-D');
    expect(visibleText(token('a2'))).toBe('AS7-K');
    expect(visibleText(token('o1'))).toBe('Marauder');
    expect(visibleText(token('a3'))).toBe('Centurion');
    expect(visibleText(token('o2'))).toBe('Locust');
    expect(token('a1')).toHaveAccessibleName('Atlas AS7-D — Active');
    expect(token('a2')).toHaveAccessibleName('Atlas AS7-K — Moved');
    expect(token('o1')).toHaveAccessibleName('Marauder MAD-3R — Pending');
    expect(token('a3')).toHaveAccessibleName('Centurion CN9-A — Eliminated');
    expect(token('a1')).toHaveAttribute('title', 'Atlas AS7-D — Active');
  });

  it('fills available units and hollows acted units with a checked square', () => {
    render(<TacticalTurnRail {...props()} />);
    for (const id of ['a1', 'o1', 'o2']) {
      expect(token(id)).toHaveAttribute('data-availability', 'available');
      expect(screen.queryByTestId(`rail-unit-${id}-check`)).toBeNull();
    }
    const acted = token('a2');
    expect(acted).toHaveAttribute('data-availability', 'acted');
    expect(acted).toHaveClass('bg-transparent');
    expect(within(acted).getByTestId('rail-unit-a2-check')).toBeVisible();
    expect(token('a1')).not.toHaveClass('bg-transparent');
  });

  it('keeps active, selected and unavailable visually distinct', () => {
    render(<TacticalTurnRail {...props()} />);
    const active = token('a1');
    const selected = token('o1');
    const eliminated = token('a3');
    expect(active).toHaveAttribute('aria-current', 'true');
    expect(active).toHaveAttribute('aria-pressed', 'false');
    expect(active).toHaveClass('ring-1', 'ring-inset', '!font-bold');
    expect(active).not.toHaveClass('outline-tactical-primary');
    expect(selected).toHaveAttribute('aria-pressed', 'true');
    expect(selected).toHaveClass('outline', 'outline-tactical-primary');
    expect(selected).not.toHaveClass('ring-1');
    expect(eliminated).toHaveAttribute('data-availability', 'unavailable');
    expect(eliminated).toHaveClass('border-dashed');
    expect(eliminated).toBeDisabled();
    expect(within(active).getByTestId('rail-unit-a1-live')).toBeVisible();
  });

  it('opens a visible loss only through the read-only inspector', () => {
    const onInspectDestroyed = jest.fn();
    const onUnitSelect = jest.fn();
    const rail = props({ onInspectDestroyed, onUnitSelect });
    const { rerender } = render(<TacticalTurnRail {...rail} />);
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
    expect(label).toHaveTextContent('Marau 2');
    expect(token('o1')).toHaveAccessibleName(/Marau 1.*Marauder MAD-3R/);
    expect(token('o2')).toHaveAccessibleName(/Marau 2.*Marauder MAD-3R/);
    expect(screen.getByTestId('rail-unit-o2-label-stem')).toHaveClass(
      'truncate',
    );
    const suffix = screen.getByTestId('rail-unit-o2-label-suffix');
    expect(suffix).toHaveTextContent('2');
    expect(suffix).toHaveClass('flex-shrink-0');
    expect(suffix).not.toHaveClass('truncate');
    // Unique names have no ordinal to protect.
    expect(screen.queryByTestId('rail-unit-a3-label-suffix')).toBeNull();
    expect(visibleText(token('a3'))).toBe('Centurion');
  });

  it('marks columns scrolled out of view with a count at each edge', () => {
    const many = Array.from({ length: 8 }, (_, i) =>
      unit(`c${i}`, `Chassis${i} M-${i}`, GameSide.Player),
    );
    render(
      <TacticalTurnRail
        {...props({
          gameUnits: many,
          unitStates: Object.fromEntries(
            many.map((u) => [u.id, state(u.id, u.side)]),
          ),
          selectedUnitId: null,
          projection: {
            ...props().projection,
            activeUnitId: null,
            initiativeOrder: many.map((u) => u.id),
            unresolvedUnits: many.map((u) => u.id),
          },
        })}
      />,
    );
    const list = screen.getByTestId('rail-force-allied-list');
    expect(screen.queryByTestId('rail-force-allied-more-after')).toBeNull();
    // Four two-row columns of 88px in a 230px window starting at x=0.
    let scroll = 0;
    Object.defineProperty(list, 'scrollWidth', { value: 352 });
    Object.defineProperty(list, 'clientWidth', { value: 230 });
    list.getBoundingClientRect = () =>
      ({ left: 0, right: 230, top: 0, bottom: 48 }) as DOMRect;
    Array.from(list.children).forEach((item, i) => {
      (item as HTMLElement).getBoundingClientRect = () => {
        const left = Math.floor(i / 2) * 88 - scroll;
        return { left, right: left + 84, top: 0, bottom: 24 } as DOMRect;
      };
    });
    fireEvent.scroll(list);
    const after = screen.getByTestId('rail-force-allied-more-after');
    // The column at 176-260 crosses the cue zone (206+) and the one at 264
    // is off screen: both count as hidden.
    expect(after).toHaveTextContent('+4');
    expect(after).toHaveAttribute('aria-hidden', 'true');
    expect(after).toHaveClass('pointer-events-none', 'absolute');
    // The cue is opaque and widens to cover the whole partial column, from
    // the middle of the gap before it (174) to the edge (230), so no clipped
    // letters show beside the count.
    expect(after).toHaveClass('bg-tactical-surface');
    expect(after.className).not.toMatch(/gradient|via-|\/85/);
    expect(after).toHaveStyle({ width: '56px' });
    expect(screen.queryByTestId('rail-force-allied-more-before')).toBeNull();
    expect(list).toHaveAccessibleDescription(
      '4 more units out of view. Scroll the list to reach them.',
    );

    // Scrolled to the end, the column at -122 and the one at -34..50 that
    // reaches into the cue zone are hidden; the cue covers up to 52.
    scroll = 122;
    fireEvent.scroll(list);
    const before = screen.getByTestId('rail-force-allied-more-before');
    expect(before).toHaveTextContent('+4');
    expect(before).toHaveStyle({ width: '52px' });
    expect(screen.queryByTestId('rail-force-allied-more-after')).toBeNull();
    // Focus scrolling leaves room for the edge cue.
    expect(list).toHaveClass('scroll-px-6');
    // The other force fits and shows no cue.
    expect(screen.queryByTestId('rail-force-opposing-more-after')).toBeNull();
  });

  it('measures the columns again for a unit that joins, not for every new state', () => {
    let measured = 0;
    // Two-row columns of 88px, as many as the unit cells need, in 230px.
    const width = jest
      .spyOn(HTMLElement.prototype, 'scrollWidth', 'get')
      .mockImplementation(function (this: HTMLElement) {
        measured += 1;
        return Math.ceil(this.children.length / 2) * 88;
      });
    const shown = jest
      .spyOn(HTMLElement.prototype, 'clientWidth', 'get')
      .mockReturnValue(230);
    const bounds = jest
      .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockImplementation(function (this: HTMLElement) {
        if (this.getAttribute('role') !== 'listitem')
          return { left: 0, right: 230 } as DOMRect;
        const index = Array.from(this.parentElement!.children).indexOf(this);
        const left = Math.floor(index / 2) * 88;
        return { left, right: left + 84 } as DOMRect;
      });
    const rail = (count: number, patch: Partial<IUnitGameState> = {}) => {
      const units = Array.from({ length: count }, (_, i) =>
        unit(`c${i}`, `Chassis${i} M-${i}`, GameSide.Player),
      );
      return (
        <TacticalTurnRail
          {...props({
            gameUnits: units,
            unitStates: Object.fromEntries(
              units.map((u) => [u.id, state(u.id, u.side, patch)]),
            ),
            projection: {
              ...props().projection,
              activeUnitId: null,
              initiativeOrder: units.map((u) => u.id),
              unresolvedUnits: units.map((u) => u.id),
            },
          })}
        />
      );
    };
    const cue = () => screen.queryByTestId('rail-force-allied-more-after');
    try {
      const { rerender } = render(rail(4));
      expect(cue()).toBeNull();

      measured = 0;
      rerender(rail(4, { prone: true }));
      expect(screen.getByTestId('rail-unit-c0-prone')).toBeInTheDocument();
      expect(measured).toBe(0);

      rerender(rail(6));
      expect(cue()).toHaveTextContent('+2');
      rerender(rail(8));
      expect(cue()).toHaveTextContent('+4');
      rerender(rail(4));
      expect(cue()).toBeNull();
    } finally {
      for (const spy of [width, shown, bounds]) spy.mockRestore();
    }
  });

  it('never lets a tap on an edge cue select the unit hidden beneath it', () => {
    const onUnitSelect = jest.fn();
    const many = Array.from({ length: 8 }, (_, i) =>
      unit(`c${i}`, `Chassis${i} M-${i}`, GameSide.Player),
    );
    render(
      <TacticalTurnRail
        {...props({
          onUnitSelect,
          gameUnits: many,
          unitStates: Object.fromEntries(
            many.map((u) => [u.id, state(u.id, u.side)]),
          ),
          selectedUnitId: null,
          projection: {
            ...props().projection,
            activeUnitId: null,
            initiativeOrder: many.map((u) => u.id),
            unresolvedUnits: many.map((u) => u.id),
          },
        })}
      />,
    );
    const list = screen.getByTestId('rail-force-allied-list');
    Object.defineProperty(list, 'scrollWidth', { value: 352 });
    Object.defineProperty(list, 'clientWidth', { value: 230 });
    list.getBoundingClientRect = () =>
      ({ left: 0, right: 230, top: 0, bottom: 48 }) as DOMRect;
    Array.from(list.children).forEach((item, i) => {
      (item as HTMLElement).getBoundingClientRect = () => {
        const left = Math.floor(i / 2) * 88 - list.scrollLeft;
        return { left, right: left + 84, top: 0, bottom: 24 } as DOMRect;
      };
    });
    fireEvent.scroll(list);
    const items = within(list).getAllByRole('listitem');
    // Cells under the opaque cue take no pointer input, so a tap falls
    // through to the scroller (which still swipes) instead of a hidden unit.
    for (const i of [4, 5, 6, 7]) {
      expect(items[i]).toHaveClass('pointer-events-none');
      expect(items[i]).toHaveAttribute('data-under-cue', 'true');
    }
    for (const i of [0, 1, 2, 3]) {
      expect(items[i]).not.toHaveClass('pointer-events-none');
      expect(items[i]).not.toHaveAttribute('data-under-cue');
    }
    // Keyboard still reaches hidden units: they stay focusable, not inert.
    expect(token('c6')).not.toHaveAttribute('tabindex', '-1');
    expect(items[6]).not.toHaveAttribute('inert');
    token('c6').focus();
    expect(token('c6')).toHaveFocus();

    // A tap on the cue lands on the scroller and reveals the partial column
    // (176-260) clear of the cue zone: 260 - 230 + 24 = 54px.
    fireEvent.click(list, { clientX: 220, clientY: 12 });
    expect(onUnitSelect).not.toHaveBeenCalled();
    expect(list.scrollLeft).toBe(54);
    fireEvent.scroll(list);
    expect(items[4]).not.toHaveClass('pointer-events-none');
    expect(items[0]).toHaveClass('pointer-events-none');

    // A tap on the scroller outside either cue does nothing.
    fireEvent.click(list, { clientX: 115, clientY: 12 });
    expect(list.scrollLeft).toBe(54);

    // The before cue reveals the column it hides the same way.
    fireEvent.click(list, { clientX: 5, clientY: 12 });
    expect(list.scrollLeft).toBe(0);
    expect(onUnitSelect).not.toHaveBeenCalled();
  });
});
