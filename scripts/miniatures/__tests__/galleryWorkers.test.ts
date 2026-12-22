/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import type { IGalleryJob } from '../gallery/inputs';

import { measureGallery } from '../gallery/batch';
import { prepareBody } from '../gallery/prepare';

// Jest replaces this module in the parent only. A worker loads the real one.
jest.mock('../gallery/prepare', () => ({ prepareBody: jest.fn() }));

/** The queue tests mock the threads. This one starts them, because each
 * supported Node version loads TypeScript inside a worker differently. */
it('answers from real worker threads on the running Node version', async () => {
  const jobs = ['not-a-mech-a', 'not-a-mech-b'].map(
    (referenceId) => ({ body: { referenceId } }) as unknown as IGalleryJob,
  );
  const replies: unknown[] = [];
  await measureGallery(
    { jobs, recipes: [], directory: 'unused' },
    { views: false, workers: 2 },
    (index, reply) => {
      replies[index] = reply;
    },
  );
  expect(replies).toEqual(
    jobs.map(({ body }) => ({
      error: expect.stringContaining(body.referenceId),
    })),
  );
  expect(prepareBody).not.toHaveBeenCalled();
}, 180000);
