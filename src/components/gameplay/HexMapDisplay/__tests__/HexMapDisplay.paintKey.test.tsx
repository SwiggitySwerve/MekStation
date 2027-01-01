import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React, { useRef } from 'react';

import { MAP_FILL_STRENGTHS } from '@/constants/mapOverlays';
import { buildMovementBands } from '@/lib/battle-session/planning/movementBands';
import { useAccessibilityStore } from '@/stores/useAccessibilityStore';
import {
  Facing,
  GameSide,
  MovementType,
  TokenUnitType,
  type IMovementRangeHex,
  type IUnitToken,
} from '@/types/gameplay';
import { hexagonOf } from '@/utils/gameplay/boardShape';

import {
  BattleSurface,
  type IBattleSurface,
} from '../../compactBattle/BattleSurface';
import { MovementBands } from '../../turnSequence/MovementBandsLayer';
import { HexMapDisplay } from '../HexMapDisplay';
import { MapMarkKey } from '../HexMapDisplay.markKey';
import { mapKeyEntries } from '../mapPaintEntries';

const actor: IUnitToken = {
  unitId: 'actor',
  unitType: TokenUnitType.Mech,
  name: 'Actor',
  designation: 'ACT-1',
  side: GameSide.Player,
  position: { q: 0, r: 0 },
  facing: Facing.North,
  isSelected: true,
  isValidTarget: false,
  isDestroyed: false,
} as IUnitToken;

const walk: IMovementRangeHex = {
  hex: { q: 1, r: 0 },
  mpCost: 2,
  movementType: MovementType.Walk,
  reachable: true,
};

function mount(
  props: Partial<React.ComponentProps<typeof HexMapDisplay>> = {},
) {
  return render(
    <HexMapDisplay
      size={hexagonOf(2)}
      tokens={[actor]}
      selectedHex={null}
      {...props}
    />,
  );
}

const flush = () => act(async () => {});

const toggleArcs = async () => {
  fireEvent.click(screen.getByTestId('overlay-toggle-arcs'));
  await flush();
};

const keyLabels = () =>
  within(screen.getByRole('group', { name: 'Map Key' }))
    .queryAllByRole('listitem')
    .map((item) => item.textContent);

afterEach(() => useAccessibilityStore.setState({ highContrast: false }));

describe('map key', () => {
  afterEach(() => jest.restoreAllMocks());

  it('keeps one guided key in View with the other icon controls and returns focus on Escape', async () => {
    const user = userEvent.setup();
    jest
      .spyOn(SVGElement.prototype, 'getBoundingClientRect')
      .mockReturnValue(new DOMRect(0, 0, 568, 320));
    mount({
      edgeControls: 'guided',
      projectionMode: 'tabletop',
      movementRange: [walk],
    });
    await flush();
    expect(screen.queryByTestId('map-paint-key')).toBeNull();
    const trigger = screen.getByTestId('map-view-toggle');
    trigger.focus();
    await user.keyboard('{Enter}');
    const view = screen.getByRole('group', { name: 'View options' });
    expect(view).toHaveAttribute('data-camera-view');
    expect(trigger.closest('[data-camera-cluster]')).toContainElement(view);
    expect(screen.queryByTestId('map-layers-toggle')).toBeNull();
    expect(screen.queryByTestId('overlay-toggles')).toBeNull();
    for (const id of [
      'projection-tabletop',
      'projection-toggle',
      'zoom-in-btn',
      'zoom-out-btn',
      'projection-rotate-left',
      'projection-rotate-right',
      'reset-view-btn',
      'tabletop-details-toggle',
    ]) {
      const button = within(view).getByTestId(id);
      await user.tab();
      expect(button).toHaveFocus();
      expect(button).toHaveAccessibleName();
      expect(button.querySelector('[data-icon-name]')).toBeTruthy();
    }
    const key = screen.getByTestId('map-paint-key');
    expect(view).toContainElement(key);
    expect(key).not.toHaveAttribute('data-map-label-inset');
    const button = within(key).getByRole('button', { name: 'Map Key' });
    expect(button).toHaveAttribute('data-battle-action', 'quiet');
    expect(button.querySelector('[data-icon-name="map-key"]')).toBeTruthy();
    expect(button.textContent).toBe('');
    expect(button).toHaveAttribute('aria-expanded', 'false');
    await user.tab();
    expect(button).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(keyLabels()).toContain('Walk Reach');
    await user.tab();
    expect(within(key).getByRole('list')).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(trigger).toHaveFocus();
    expect(screen.queryByTestId('map-view-options')).toBeNull();
    expect(screen.queryByTestId('map-paint-key')).toBeNull();
  });

  it('omits the guided key when the board has no painted marks', async () => {
    mount({ edgeControls: 'guided', tokens: [] });
    fireEvent.click(screen.getByTestId('map-view-toggle'));
    await flush();
    expect(screen.getByTestId('map-view-options')).toBeVisible();
    expect(screen.queryByTestId('map-paint-key')).toBeNull();
  });

  it('keeps the wide replay key open outside its camera menu', async () => {
    jest
      .spyOn(SVGElement.prototype, 'getBoundingClientRect')
      .mockReturnValue(new DOMRect(0, 0, 1200, 800));
    mount({ edgeControls: 'camera', movementRange: [walk] });
    await flush();
    const button = screen.getByRole('button', { name: 'Map Key' });
    expect(button).toHaveTextContent('Map Key');
    expect(button).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(screen.getByTestId('map-view-toggle'));
    const view = screen.getByTestId('map-view-options');
    expect(view).toHaveAttribute('data-camera-view', 'camera');
    expect(view).not.toContainElement(button);
    expect(
      within(view).getByRole('button', { name: 'Reset map view' }),
    ).toBeVisible();
    expect(keyLabels()).toContain('Walk Reach');
  });

  it('explains the round numbers on the artillery and reinforcement marks', () => {
    const labels = mapKeyEntries(MAP_FILL_STRENGTHS.standard).map(
      ({ label }) => label,
    );
    expect(labels).toEqual(
      expect.arrayContaining([
        'Your Artillery, Round It Lands',
        'Your Reinforcement, Round It Arrives',
      ]),
    );
  });

  it('lists the arcs only while the arc layer paints them', async () => {
    mount();
    await flush();
    if (screen.queryAllByTestId(/^firing-arc-fill-/).length > 0)
      await toggleArcs();
    expect(screen.queryByText('Front Arc')).toBeNull();

    await toggleArcs();
    expect(keyLabels()).toEqual(
      expect.arrayContaining(['Front Arc', 'Left and Right Arcs', 'Rear Arc']),
    );

    await toggleArcs();
    expect(screen.queryByText('Front Arc')).toBeNull();
    expect(screen.queryByText('Rear Arc')).toBeNull();
  });

  it('lists nothing and shows no key when nothing paints the map', async () => {
    mount({ tokens: [] });
    await flush();
    expect(screen.queryByRole('group', { name: 'Map Key' })).toBeNull();
  });

  it('draws each swatch from the colours of the overlay it names', async () => {
    mount({ movementRange: [walk] });
    if (screen.queryAllByTestId(/^firing-arc-fill-/).length === 0)
      await toggleArcs();
    await flush();
    const key = screen.getByRole('group', { name: 'Map Key' });
    const swatch = (label: string) =>
      within(key)
        .getByText(label)
        .closest('li')!
        .querySelector('[data-swatch]')!;
    const pairs: ReadonlyArray<readonly [string, Element]> = [
      ['Walk Reach', screen.getByTestId('hex-overlay-1-0')],
      ['Front Arc', screen.getByTestId('firing-arc-fill-0,-1')],
    ];
    for (const [label, painted] of pairs) {
      for (const attribute of ['fill', 'stroke', 'fill-opacity'])
        expect(swatch(label).getAttribute(attribute)).toBe(
          painted.getAttribute(attribute),
        );
      expect(painted.getAttribute('stroke')).toBeTruthy();
    }
  });

  it('collapses from the keyboard and names its button', async () => {
    mount({ movementRange: [walk] });
    await flush();
    const button = screen.getByRole('button', { name: 'Map Key' });
    expect(button.tagName).toBe('BUTTON');
    expect(button).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('Walk Reach')).toBeNull();
  });

  it('joins the movement legend without repeating its bands', async () => {
    mount({
      movementRange: [walk],
      mpLegend: {
        active: 'walk',
        jumpAvailable: true,
        keyOnly: true,
        walkMP: 5,
      },
    });
    if (screen.queryAllByTestId(/^firing-arc-fill-/).length === 0)
      await toggleArcs();
    await flush();
    const legend = screen.getByTestId('mp-legend');
    expect(
      within(legend).getByRole('group', { name: 'Map Key' }),
    ).toBeInTheDocument();
    expect(screen.queryByText('Walk Reach')).toBeNull();
    expect(screen.getAllByRole('group', { name: 'Map Key' })).toHaveLength(1);
  });

  it('starts folded in the movement panel that lies over the board', async () => {
    mount({
      movementRange: [walk],
      mpLegend: { active: 'walk', jumpAvailable: true, walkMP: 5 },
    });
    if (screen.queryAllByTestId(/^firing-arc-fill-/).length === 0)
      await toggleArcs();
    await flush();
    expect(screen.getByRole('button', { name: 'Map Key' })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
  });
});

it('stands with the map tools in a battle, folded behind its icon, and keeps the choice from phase to phase', async () => {
  const map = document.body.appendChild(document.createElement('div'));
  const board = (moving: boolean, mapSection = 'View') => (
    <BattleSurface.Provider
      value={{ map, mapSection } as unknown as IBattleSurface}
    >
      <HexMapDisplay
        size={hexagonOf(2)}
        tokens={[actor]}
        selectedHex={null}
        movementRange={[walk]}
        {...(!moving && {
          mpLegend: {
            active: 'walk',
            jumpAvailable: true,
            keyOnly: true,
            walkMP: 5,
          },
        })}
      />
    </BattleSurface.Provider>
  );
  const { rerender } = render(board(true));
  await flush();
  // The only one on the screen, and never over the board.
  const button = () => screen.getByRole('button', { name: 'Map Key' });
  const body = () => map.querySelector<HTMLElement>('[data-key-body]')!;
  const stands = (open: boolean) => {
    expect(map.contains(button())).toBe(true);
    expect(button().querySelector('[data-icon-name="map-key"]')).not.toBeNull();
    expect(button().textContent).toBe('');
    expect(button().getAttribute('aria-expanded')).toBe(String(open));
    expect(body().hidden).toBe(!open);
  };
  stands(false);
  rerender(board(false));
  await flush();
  stands(false);
  fireEvent.click(button());
  stands(true);
  expect(within(body()).getByTestId('mp-legend')).toBeTruthy();
  rerender(board(true));
  await flush();
  stands(true);
  expect(within(body()).getByText('Walk Reach')).toBeTruthy();
  rerender(board(true, 'Terrain'));
  await flush();
  expect(screen.queryByRole('button', { name: 'Map Key' })).toBeNull();
  rerender(board(true));
  await flush();
  stands(true);
  map.remove();
});

describe('movement key and map key over a small map', () => {
  /** The board with both keys, as wide as a phone or a desktop shows it. */
  const mountAt = async (width: number) => {
    jest
      .spyOn(SVGElement.prototype, 'getBoundingClientRect')
      .mockReturnValue(new DOMRect(0, 0, width, 250));
    mount({
      movementRange: [walk],
      mpLegend: {
        active: 'walk',
        jumpAvailable: true,
        keyOnly: true,
        walkMP: 5,
      },
    });
    if (screen.queryAllByTestId(/^firing-arc-fill-/).length === 0)
      await toggleArcs();
    await flush();
  };
  afterEach(() => jest.restoreAllMocks());

  it('opens both with one tap on a phone', async () => {
    await mountAt(390);
    expect(screen.queryByTestId('mp-legend')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Map Key' }));
    expect(screen.getByTestId('mp-legend')).toHaveTextContent('Walk 5');
    expect(screen.getByText('Front Arc')).toBeInTheDocument();
    expect(screen.queryByText('Walk Reach')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Map Key' }));
    expect(screen.queryByTestId('mp-legend')).toBeNull();
  });

  it('shows both at once on a wide map', async () => {
    await mountAt(900);
    expect(screen.getByTestId('mp-legend')).toHaveTextContent('Walk 5');
    expect(screen.getByText('Front Arc')).toBeInTheDocument();
  });
});

describe('overlay strength', () => {
  const read = async () => {
    mount({ movementRange: [walk] });
    if (screen.queryAllByTestId(/^firing-arc-fill-/).length === 0)
      await toggleArcs();
    return {
      reach: screen.getByTestId('hex-overlay-1-0'),
      arc: screen.getByTestId('firing-arc-fill-0,-1'),
    };
  };

  it('fills lightly and keeps a full-strength edge', async () => {
    const { reach, arc } = await read();
    expect(Number(reach.getAttribute('fill-opacity'))).toBeLessThan(0.5);
    expect(Number(arc.getAttribute('fill-opacity'))).toBeLessThan(0.25);
    for (const painted of [reach, arc]) {
      expect(painted).not.toHaveAttribute('opacity');
      expect(painted).not.toHaveAttribute('stroke-opacity');
      expect(painted.getAttribute('stroke')).toMatch(/^#/);
    }
  });

  it('keeps the earlier fill strengths in high contrast', async () => {
    useAccessibilityStore.setState({ highContrast: true });
    const { reach, arc } = await read();
    expect(reach).toHaveAttribute('fill-opacity', '0.5');
    expect(arc).toHaveAttribute('fill-opacity', '0.25');
    expect(MAP_FILL_STRENGTHS.highContrast).toMatchObject({
      selected: 0.7,
      path: 0.6,
      attackBlocked: 0.45,
      arcSide: 0.2,
      sight: 0.48,
    });
  });
});

describe('the marks of the battle map', () => {
  const at = (
    q: number,
    r: number,
    movementType: MovementType,
  ): IMovementRangeHex => ({
    hex: { q, r },
    mpCost: 1,
    movementType,
    reachable: true,
  });
  let marks: HTMLElement;
  beforeEach(() => {
    marks = document.body.appendChild(document.createElement('div'));
  });
  afterEach(() => {
    marks.remove();
    jest.restoreAllMocks();
  });
  const board = (movementRange: readonly IMovementRangeHex[]) => (
    <BattleSurface.Provider
      value={{ map: marks, mapSection: 'View' } as unknown as IBattleSurface}
    >
      <HexMapDisplay
        size={hexagonOf(2)}
        tokens={[actor]}
        selectedHex={null}
        movementRange={movementRange}
        mpLegend={{ active: 'walk', jumpAvailable: true, keyOnly: true }}
      />
    </BattleSurface.Provider>
  );
  const words = () =>
    within(screen.getByRole('list', { name: 'Map Marks' }))
      .queryAllByRole('listitem')
      .map((item) => item.textContent?.trim());
  const line = (kind: string) => screen.getByTestId(`mp-legend-${kind}`);

  it('names every movement letter that stands there now', async () => {
    const { rerender } = render(board([walk]));
    fireEvent.click(screen.getByRole('button', { name: 'Map Key' }));
    await flush();
    expect(line('walk')).toHaveTextContent(/^W Walk$/);
    expect(line('jump')).toHaveTextContent(/^Jump$/);
    expect(screen.queryByRole('list', { name: 'Map Marks' })).toBeNull();
    rerender(board([walk, at(0, 1, MovementType.Jump)]));
    await flush();
    expect(line('walk')).toHaveTextContent(/^W Walk$/);
    expect(line('jump')).toHaveTextContent(/^J Jump$/);
    rerender(
      board([at(0, 1, MovementType.Sprint), at(1, 1, MovementType.Evade)]),
    );
    await flush();
    expect(words()).toEqual(['SPR Sprint', 'EVD Evade']);
    expect(line('walk')).toHaveTextContent(/^Walk$/);
    rerender(board([]));
    await flush();
    expect(screen.queryByRole('list', { name: 'Map Marks' })).toBeNull();
  });

  it('shows the line of each zone and the lowest of several + marks', async () => {
    const range = Array.from({ length: 7 }, (_, step) =>
      at(step + 1, 0, step < 4 ? MovementType.Walk : MovementType.Run),
    );
    const Map = () => {
      const svg = useRef<SVGSVGElement>(null);
      return (
        <>
          <svg ref={svg}>
            <MovementBands
              cells={buildMovementBands(range, { q: 0, r: 0 }).toReversed()}
            />
          </svg>
          <MapMarkKey
            svgRef={svg}
            legend={{ active: 'walk', jumpAvailable: true }}
          />
        </>
      );
    };
    render(<Map />, { container: marks });
    await flush();
    const evasions = screen
      .getAllByTestId('movement-band-mark')
      .map((mark) => Number(mark.dataset.evasion));
    expect(new Set(evasions).size).toBeGreaterThan(1);
    expect(words()).toEqual([
      `+${Math.min(...evasions)} You Are Harder to Hit`,
    ]);
    for (const zone of ['walk', 'run'])
      expect(
        line(zone).querySelector(`[data-zone="${zone}"] [data-band]`),
      ).toHaveAttribute(
        'stroke',
        screen.getByTestId(`movement-band-${zone}`).getAttribute('stroke'),
      );
  });
});
