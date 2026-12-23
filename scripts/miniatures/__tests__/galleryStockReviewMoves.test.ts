/**
 * The stock review names each seat which a mech holds somewhere else.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { logger } from '@/utils/logger';

import { prepareCatapultK2 } from '../gallery/catapultK2';
import { reviewStock } from '../reviewStock';

jest.mock('../gallery/catapultK2', () => ({ prepareCatapultK2: jest.fn() }));

it('prints the moved seats of the fit', async () => {
  const info = jest.spyOn(logger, 'info').mockImplementation(() => {});
  const seat = {
    id: 'arm',
    anchor: { kind: 'seat', rest: { origin: [4, 2, 30], scale: 1 } },
  };
  const moved = { from: [4, 2, 29], why: 'centred', was: seat };
  const table = { chassisId: 'probe', hardpoints: [{ ...seat, moved }] };
  jest.mocked(prepareCatapultK2).mockResolvedValueOnce({
    levels: { studio: { table }, board: { table } },
  } as never);
  // The made-up fit has nothing else to review.
  await expect(
    reviewStock([
      '--variant',
      'catapult-cplt-k2',
      '--out',
      join(tmpdir(), 'mek-moved-unused'),
    ]),
  ).rejects.toThrow();
  expect(info).toHaveBeenCalledWith(
    'probe arm: moved from 4.00, 2.00, 29.00 to 4.00, 2.00, 30.00',
  );
  info.mockRestore();
});
