import { act, render, screen } from '@testing-library/react';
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

function Board({ panel }: { readonly panel: boolean }) {
  const svg = useRef<SVGSVGElement>(null);
  const key = <MapMarkKey svgRef={svg} />;
  return (
    <div data-battle-root="compact">
      <svg ref={svg}>
        <g data-testid="movement-band-walk" />
        <g data-testid="unit-token-a1" />
      </svg>
      {panel ? <section data-battle-panel="equipment">{key}</section> : key}
    </div>
  );
}

/** Everything lies on the same spot. */
beforeEach(() => {
  jest
    .spyOn(Element.prototype, 'getBoundingClientRect')
    .mockReturnValue(at(0, 0));
});
afterEach(() => jest.restoreAllMocks());

it.each([
  ['gives way to a unit it would cover on the map', false, 'hidden'],
  ['stays in an open panel, which covers the map itself', true, ''],
])('%s', async (_, panel, visibility) => {
  render(<Board panel={panel} />);
  await act(async () => {});
  expect(screen.getByTestId('map-mark-key').style.visibility).toBe(visibility);
});
