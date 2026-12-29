import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';

import { wideDemoViewport } from '@/components/gameplay/battleDemo/__tests__/wideDemoViewport';
import { loadModel } from '@/components/gameplay/miniatureAssets/load';
import GuidedBattlePage, { getStaticProps } from '@/pages/gameplay/demo';

import {
  DUEL_MODELS,
  LANCE_MODELS,
} from '../../../../e2e/fixtures/guidedBattleModels';

jest.mock('@/components/gameplay/miniatureAssets/load', () => ({
  loadModel: jest.fn(),
}));

const load = jest.mocked(loadModel);

wideDemoViewport();

it('loads only the cast, cancels old subscriptions and keeps the board usable without a pack', async () => {
  // The second unit fails independently. The guide still lets us seek and change sides.
  load.mockImplementation(async (asset) => {
    if (asset.id === DUEL_MODELS[0]) throw new Error('Unavailable');
    return undefined;
  });
  const { props } = await getStaticProps();
  const view = render(<GuidedBattlePage {...props} />);
  const board = await screen.findByTestId('demo-board');
  const assets = () => load.mock.calls.map(([asset]) => asset.id).sort();
  await waitFor(() => expect(assets()).toEqual(DUEL_MODELS));
  expect(board.querySelectorAll('[data-tactical-marker]')).toHaveLength(2);
  const first = load.mock.calls.slice();
  fireEvent.click(screen.getByRole('button', { name: 'Next Step' }));
  fireEvent.change(screen.getByRole('slider', { name: 'Step Progress' }), {
    target: { value: '0' },
  });
  expect(assets()).toEqual(DUEL_MODELS);
  fireEvent.change(screen.getByRole('combobox', { name: 'Team size' }), {
    target: { value: '4' },
  });
  await waitFor(() =>
    expect(load).toHaveBeenCalledTimes(
      DUEL_MODELS.length + LANCE_MODELS.length,
    ),
  );
  expect(first.every(([, , signal]) => signal?.aborted)).toBe(true);
  const larger = load.mock.calls.slice(DUEL_MODELS.length);
  expect(larger.map(([asset]) => asset.id).sort()).toEqual(LANCE_MODELS);
  expect(
    larger.every(
      ([, level, signal]) => level === 'board' && signal?.aborted === false,
    ),
  ).toBe(true);
  view.unmount();
  expect(larger.every(([, , signal]) => signal?.aborted)).toBe(true);
});
