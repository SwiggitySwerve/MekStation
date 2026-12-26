import { act, fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';

import { MAP_FILL_STRENGTHS } from '@/constants/mapOverlays';
import { useAccessibilityStore } from '@/stores/useAccessibilityStore';
import {
  Facing,
  GameSide,
  MovementType,
  TokenUnitType,
  type IMovementRangeHex,
  type IUnitToken,
} from '@/types/gameplay';

import {
  BattleSurface,
  type IBattleSurface,
} from '../../compactBattle/BattleSurface';
import { HexMapDisplay } from '../HexMapDisplay';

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
    <HexMapDisplay radius={2} tokens={[actor]} selectedHex={null} {...props} />,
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

it('starts folded in a battle and keeps the choice from phase to phase', async () => {
  const board = (moving: boolean) => (
    <BattleSurface.Provider value={{} as IBattleSurface}>
      <HexMapDisplay
        radius={2}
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
  const button = () => screen.getByRole('button', { name: 'Map Key' });
  expect(button()).toHaveAttribute('aria-expanded', 'false');
  fireEvent.click(button());
  rerender(board(false));
  await flush();
  rerender(board(true));
  await flush();
  expect(button()).toHaveAttribute('aria-expanded', 'true');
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

it('names only the movement letters the battle map shows now', async () => {
  const marks = document.body.appendChild(document.createElement('div'));
  const jump: IMovementRangeHex = {
    hex: { q: 0, r: 1 },
    mpCost: 1,
    movementType: MovementType.Jump,
    reachable: true,
  };
  const board = (...movementRange: IMovementRangeHex[]) => (
    <BattleSurface.Provider value={{ marks } as unknown as IBattleSurface}>
      <HexMapDisplay
        radius={2}
        tokens={[actor]}
        selectedHex={null}
        movementRange={movementRange}
        mpLegend={{ active: 'walk', jumpAvailable: true, keyOnly: true }}
      />
    </BattleSurface.Provider>
  );
  const words = () =>
    within(marks)
      .queryAllByRole('listitem')
      .map((item) => item.textContent);
  const { rerender } = render(board(walk));
  await flush();
  expect(words()).toEqual(['W Walk']);
  rerender(board(walk, jump));
  await flush();
  expect(words()).toEqual(['W Walk', 'J Jump']);
  rerender(board());
  await flush();
  expect(within(marks).queryByRole('list')).toBeNull();
  marks.remove();
});
