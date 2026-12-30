import { act, render, screen, within } from '@testing-library/react';
import React, { useRef } from 'react';

import { MapMarkKey } from '../HexMapDisplay.markKey';

const at = (x: number, y: number): DOMRect =>
  ({
    left: x,
    top: y,
    right: x + 50,
    bottom: y + 20,
    width: 50,
    height: 20,
  }) as DOMRect;

function Board({ prices }: { readonly prices: readonly string[] }) {
  const svg = useRef<SVGSVGElement>(null);
  return (
    <div data-battle-root="compact">
      <svg ref={svg}>
        <g data-testid="movement-band-walk" />
        <g data-testid="movement-band-run" />
        <g data-testid="movement-band-mark" data-evasion="1" />
        {prices.map((type) => (
          <g key={type} data-movement-badge-type={type} />
        ))}
        <g data-testid="unit-token-a1" />
      </svg>
      <section data-battle-panel="map">
        <MapMarkKey
          svgRef={svg}
          legend={{
            active: 'walk',
            jumpAvailable: true,
            walkMP: 3,
            runMP: 5,
            jumpMP: 4,
          }}
        />
      </section>
    </div>
  );
}

const show = async (prices: readonly string[]) => {
  render(<Board prices={prices} />);
  await act(async () => {});
};
const line = (kind: string) => screen.getByTestId(`mp-legend-${kind}`);
const listed = () =>
  within(screen.getByRole('list', { name: 'Map Marks' }))
    .getAllByRole('listitem')
    .map((item) => item.textContent?.trim());

/** Everything lies on the same spot. */
beforeEach(() => {
  jest
    .spyOn(Element.prototype, 'getBoundingClientRect')
    .mockReturnValue(at(0, 0));
});
afterEach(() => jest.restoreAllMocks());

it('keeps the requested key visible when a unit lies behind the panel', async () => {
  await show(['walk']);
  expect(screen.getByTestId('map-mark-key')).toBeVisible();
});

it('gives each gait one line with its map mark and MP', async () => {
  await show(['walk', 'run']);
  expect(line('walk')).toHaveTextContent(/^W Walk 3$/);
  expect(line('run')).toHaveTextContent(/^R Run 5$/);
  expect(line('jump')).toHaveTextContent(/^Jump 4$/);
  expect(screen.getAllByText(/Walk/)).toHaveLength(1);
  expect(screen.getAllByText(/Run/)).toHaveLength(1);
  for (const [kind, chevrons] of [
    ['walk', 1],
    ['run', 2],
  ] as const) {
    expect(line(kind).querySelectorAll('svg')).toHaveLength(1);
    const swatch = line(kind).querySelector(`[data-zone="${kind}"]`)!;
    expect(swatch.querySelectorAll('[data-chevron]')).toHaveLength(chevrons);
  }
  expect(listed()).toEqual(['+1 You Are Harder to Hit']);
});

it('keeps each route sample and its name together in the open map key on phones', async () => {
  await show(['walk']);
  for (const label of ['Pending', 'Locked']) {
    const sample = line('route-' + label.toLowerCase());
    expect(sample.querySelector('svg')).not.toBeNull();
    expect(sample).toHaveTextContent(label);
  }
  for (const name of ['route', 'evasion'])
    expect(line(name)).not.toHaveClass('sr-only');
});

it('keys the line without the +N of the mark listed beside it', async () => {
  await show([]);
  const evasion = screen.getByTestId('mp-legend-evasion');
  expect(evasion).toHaveTextContent(/^Evasion Line From Start$/);
  expect(evasion.querySelector('[data-contour]')).not.toBeNull();
});

it('puts a jump price on the jump line and lists the gaits without MP', async () => {
  await show(['jump', 'sprint', 'evade']);
  expect(line('jump')).toHaveTextContent(/^J Jump 4$/);
  expect(listed()).toEqual([
    'SPR Sprint',
    'EVD Evade',
    '+1 You Are Harder to Hit',
  ]);
});
