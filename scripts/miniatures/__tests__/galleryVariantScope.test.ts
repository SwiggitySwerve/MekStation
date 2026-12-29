import { readGalleryJobs } from '../gallery/inputs';
import { parseGalleryArgs } from '../prepareGallery';

const locust = 'locust-lct-1v';
const jenner = 'jenner-jr7-d';
const clint = 'clint-clnt-2-3t';
const base = ['--out', 'unused'];

describe('limit gallery preparation to named stock variants', () => {
  it('narrows both the stock roster and candidate prints before any measurement', () => {
    const { requested, variants } = parseGalleryArgs([
      ...base,
      '--variants',
      [locust, 'jenner-jr7-f', jenner, clint, 'locust-lct-1e'].join(', '),
    ]);
    const { jobs } = readGalleryJobs(requested, variants);
    expect(
      jobs.map(({ body }) => [
        body.referenceId,
        body.variantIds,
        body.models.map((m) => m.id),
      ]),
    ).toEqual([
      ['clint-clnt-1-2r', [clint], [clint]],
      [jenner, [jenner, 'jenner-jr7-f'], [jenner, 'jenner-jr7-f']],
      [locust, ['locust-lct-1e', locust], ['locust-primitive']],
    ]);
    expect(jobs.every(({ body, asset }) => body.models.includes(asset))).toBe(
      true,
    );
    const full = readGalleryJobs([jenner]).jobs[0].body;
    expect(full.variantIds).toContain('jenner-jr10-x');
    expect(full.models.some((m) => m.designId === 'jenner-jr10-x')).toBe(true);
  });

  it('prevents a later donor, unknown ID or prepared group from entering the queue', () => {
    // The unarmed default leaves the reference design as the print donor.
    expect(
      readGalleryJobs([], ['anubis-abs-3l']).jobs[0].body.models.map(
        (m) => m.id,
      ),
    ).toEqual(['anubis-abs-3l']);
    expect(() => readGalleryJobs([], ['anubis-abs-3t'])).toThrow(
      /anubis-abs-3l/,
    );
    expect(() => readGalleryJobs([], ['locust-lct-1e'])).toThrow(
      /locust-lct-1v/,
    );
    expect(() => readGalleryJobs([], [jenner, 'unknown'])).toThrow(/unknown/);
    expect(() => readGalleryJobs([], [jenner, 'catapult-cplt-a1'])).toThrow(
      /catapult-cplt-a1/,
    );
  });

  it('rejects empty, repeated and mixed lists instead of widening the selection', () => {
    for (const list of ['', ' ', 'a,', ',b', 'a, a']) {
      expect(() => parseGalleryArgs([...base, '--variants=' + list])).toThrow(
        /variants/,
      );
    }
    expect(() =>
      parseGalleryArgs([...base, '--bodies', jenner, '--variants', jenner]),
    ).toThrow(/--bodies.*--variants/);
    expect(() => readGalleryJobs([], [])).toThrow(/empty/i);
    expect(() => readGalleryJobs([], [jenner, jenner])).toThrow(/duplicate/i);
    expect(() => readGalleryJobs([jenner], [jenner])).toThrow(
      /--bodies.*--variants/,
    );
  });
});
