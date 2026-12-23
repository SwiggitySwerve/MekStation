/**
 * The hanging backs of a real print: each detail level gives its seats their
 * own heels, and names the stock guns which no short heel can close.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';

import * as lengths from '../gallery/coveredLengths';
import { hangingBacks } from '../gallery/gunBacks';
import { readGalleryJobs } from '../gallery/inputs';
import { prepareBody } from '../gallery/prepare';
import { atStudioSeats } from '../gallery/refine';
import { expectListedGaps } from './listedGaps.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);
jest.mock('../gallery/coveredLengths', () => {
  const real = jest.requireActual<typeof lengths>('../gallery/coveredLengths');
  return { ...real, settleLengths: jest.fn(real.settleLengths) };
});
jest.mock('../gallery/gunBacks', () => {
  const real = jest.requireActual<typeof import('../gallery/gunBacks')>(
    '../gallery/gunBacks',
  );
  return { ...real, hangingBacks: jest.fn(real.hangingBacks) };
});
jest.mock('../gallery/refine', () => {
  const real =
    jest.requireActual<typeof import('../gallery/refine')>('../gallery/refine');
  return { ...real, atStudioSeats: jest.fn(real.atStudioSeats) };
});

itWithModels(
  'heels each level of the Lament by itself and names what still hangs',
  async () => {
    const {
      jobs: [job],
      recipes,
      directory,
    } = readGalleryJobs(['lament-lmt-2r']);
    const { record } = await prepareBody(job, recipes, directory, false);
    const heel = (level: 'studio' | 'board') =>
      record.levels[level].table.hardpoints.find((s) => s.id === 'rt-front')!
        .heelDepth;
    // Armor is close behind the studio gun, but not behind the board's.
    expect(heel('studio')).toBeCloseTo(1.184, 2);
    expect(heel('board')).toBeUndefined();
    // The board takes seats from the studio, never their heels.
    const taken = jest.mocked(atStudioSeats).mock.calls;
    expect(taken.length).toBeGreaterThan(0);
    for (const [, studio] of taken)
      expect(studio.filter((s) => s.heelDepth !== undefined)).toEqual([]);
    const [studio, board] = jest
      .mocked(hangingBacks)
      .mock.results.map((result) =>
        (result.value as { seat: string }[][]).flat().map((h) => h.seat),
      );
    expect(studio).toContain('lt-front');
    expect(studio).not.toContain('rt-front');
    expect(board).toContain('rt-front');
    // They are recorded with the variant, and are none of its issues.
    for (const { hanging, studio: issues, board: low } of record.variants) {
      expect(hanging.studio.map((h) => h.seat)).toContain('lt-front');
      expect(hanging.board.map((h) => h.seat)).toContain('rt-front');
      expect([...issues, ...low].filter((x) => x.includes('back'))).toEqual([]);
    }
    await expectListedGaps(record);
  },
  60_000,
);

// No known print has such a fault, so one is planted on the board.
itWithModels(
  'takes the lens from a gun of the Mantis which it brings a fault on the board',
  async () => {
    const {
      jobs: [job],
      recipes,
      directory,
    } = readGalleryJobs(['mantis-sa-mn']);
    const { settleLengths } = jest.requireActual<typeof lengths>(
      '../gallery/coveredLengths',
    );
    const settled = jest.mocked(lengths.settleLengths).mockClear();
    settled
      .mockImplementationOnce(settleLengths)
      .mockImplementationOnce((...args) => ({
        ...settleLengths(...args),
        lensFaults: ['hd-front'],
      }));
    const { record } = await prepareBody(job, recipes, directory, false);
    const lens = settled.mock.results.map(
      ({ value }) =>
        (value as ReturnType<typeof settleLengths>).table.hardpoints.find(
          (s) => s.id === 'hd-front',
        )!.lensLengths,
    );
    const taken = { 'lt-front': ['laser.er.s2'] };
    expect(lens).toEqual([taken, taken, undefined, undefined]);
    for (const { table } of Object.values(record.levels))
      expect(table.hardpoints.filter((s) => s.lensLengths)).toEqual([]);
  },
  60_000,
);
