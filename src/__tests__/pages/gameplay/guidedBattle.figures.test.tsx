/** @spec openspec/changes/add-guided-battle-demo/specs/tactical-map-interface/spec.md */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';

import { wideDemoViewport } from '@/components/gameplay/battleDemo/__tests__/wideDemoViewport';
import { loadModel } from '@/components/gameplay/miniatureAssets/load';
import GuidedBattlePage, { getStaticProps } from '@/pages/gameplay/demo';

jest.mock('@/components/gameplay/miniatureAssets/load', () => ({
  loadModel: jest.fn(),
}));

const load = jest.mocked(loadModel);
const duel = ['urbanmech-metro-1', 'uziel-uzl-2s'];

wideDemoViewport();

it('loads only the cast, cancels old subscriptions and keeps the board usable without a pack', async () => {
  // The second unit fails independently. The guide still lets us seek and change sides.
  load.mockImplementation(async (asset) => {
    if (asset.id === duel[0]) throw new Error('Unavailable');
    return undefined;
  });
  const { props } = await getStaticProps();
  const view = render(<GuidedBattlePage {...props} />);
  const board = await screen.findByTestId('demo-board');
  const assets = () => load.mock.calls.map(([asset]) => asset.id).sort();
  await waitFor(() => expect(assets()).toEqual(duel));
  expect(board.querySelectorAll('[data-tactical-marker]')).toHaveLength(2);
  const first = load.mock.calls.slice();
  fireEvent.click(screen.getByRole('button', { name: 'Next step' }));
  fireEvent.change(screen.getByRole('slider', { name: 'Step progress' }), {
    target: { value: '0' },
  });
  expect(assets()).toEqual(duel);
  fireEvent.click(screen.getByRole('button', { name: '4 vs 4' }));
  await waitFor(() => expect(load).toHaveBeenCalledTimes(10));
  expect(first.every(([, , signal]) => signal?.aborted)).toBe(true);
  const larger = load.mock.calls.slice(2);
  expect(larger.map(([asset]) => asset.id).sort()).toEqual([
    'beowulf-beo-12',
    'bishamon-bsn-3k',
    'catapult-cplt-c1',
    'cyllaros-walker-configuration',
    'scorpion-scp-1n',
    ...duel,
    'victor-vtr-9b',
  ]);
  expect(
    larger.every(
      ([, level, signal]) => level === 'board' && signal?.aborted === false,
    ),
  ).toBe(true);
  view.unmount();
  expect(larger.every(([, , signal]) => signal?.aborted)).toBe(true);
});
