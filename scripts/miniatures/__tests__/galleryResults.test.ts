/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import sharp from 'sharp';

import { ChassisSource } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';

import { measureGallery } from '../gallery/batch';
import { galleryEvidence } from '../gallery/evidence';
import { readGalleryJobs } from '../gallery/inputs';
import { placementClear } from '../gallery/prepare';
import { GALLERY_SHEET } from '../gallery/reviewLayout';
import { rosterStatus } from '../gallery/rosters';
import { parseGalleryArgs, runGallery } from '../prepareGallery';

jest.mock('../gallery/batch', () => ({ measureGallery: jest.fn() }));
jest.mock('../gallery/evidence', () => ({ galleryEvidence: jest.fn() }));
jest.mock('../gallery/inputs', () => ({ readGalleryJobs: jest.fn() }));

const id = 'chassis-a';
const model = 'print-a';
const variants = [id, 'chassis-b'];
const input = { sha256: 'a'.repeat(64), bytes: 120, triangles: 4 };
const asset = {
  id: model,
  sourceHash: 'b'.repeat(64),
  name: 'A',
  source: 'artist',
  original: 'model.stl',
  studio: input,
  board: input,
  thumbnail: input,
};
const body = {
  referenceId: id,
  chassis: 'Chassis',
  tonnage: 35,
  defaultModel: model,
  variantIds: variants,
  models: [asset],
};
const config = {
  workers: 2,
  views: false,
  check: false,
  requested: [id],
  out: 'unused',
};
const emit = jest.fn();
const finish = jest.fn();

function result() {
  const table = {
    chassisId: model,
    configuration: 'Biped',
    source: ChassisSource.GALLERY_CANDIDATE,
    hardpoints: [],
  };
  const level = {
    input,
    table,
    removals: [],
    issues: [],
    warnings: [],
    probeIssues: [],
    customIssues: [],
    sectionIssues: [],
    registrationIssues: [],
  };
  const fields = {
    referenceId: id,
    chassis: body.chassis,
    modelId: model,
    stockId: id,
    configuration: table.configuration,
    alignment: [],
    checks: {
      removals: false,
      sections: true,
      registration: true,
      custom: true,
      geometry: false,
      paired: 0,
      requested: 1,
    },
  };
  return {
    record: {
      ...fields,
      version: 1,
      approved: false,
      sourceHash: asset.sourceHash,
      tonnage: body.tonnage,
      defaultModel: model,
      selection: { modelId: model, identified: false, requested: 1, paired: 0 },
      levels: { board: { ...level }, studio: { ...level } },
      variants: variants.map((stockId) => ({
        stockId,
        clear: true,
        weapons: [
          {
            instanceId: 'gun',
            location: MechLocation.LEFT_ARM,
            isRearMounted: false,
            style: 'laser.s2' as const,
          },
        ],
        studio: [] as string[],
        board: [] as string[],
        warnings: [] as string[],
        unresolved: [] as string[],
      })),
      review: [],
    },
    row: {
      ...fields,
      variantIds: [...variants],
      issues: [],
      seats: 0,
      removed: 0,
      views: false,
      variants: 2,
      clear: 2,
    },
    images: {
      board: undefined as Buffer | undefined,
      studio: undefined as Buffer | undefined,
    },
  };
}
type Evidence = ReturnType<typeof result>;
type Receiver = Parameters<typeof measureGallery>[2];
const dispatch = (payload: Evidence, indices = [0]) =>
  jest
    .mocked(measureGallery)
    .mockImplementationOnce(async (_inventory, _options, receive) => {
      for (const index of indices)
        receive(index, payload as unknown as Parameters<Receiver>[1]);
    });

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(galleryEvidence).mockReturnValue({ emit, finish });
  jest.mocked(readGalleryJobs).mockReturnValue({
    jobs: [{ body, asset }],
    recipes: [],
    directory: 'unused',
  });
});

it('counts each completed candidate once in the report', async () => {
  dispatch(result());
  expect(await runGallery(config)).toMatchObject({
    bodies: 1,
    variants: 2,
    clear: 2,
    approved: 0,
  });
  expect(finish).toHaveBeenCalledTimes(1);
});

it('forwards an explicit roster to the inventory before dispatching a worker', async () => {
  const selected = [...variants].reverse();
  const options = parseGalleryArgs([
    '--out',
    'unused',
    '--variants',
    selected.join(','),
  ]);
  dispatch(result());
  const report = await runGallery(options);
  expect(readGalleryJobs).toHaveBeenCalledWith([], selected);
  expect(report.rows[0].variantIds).toEqual(variants);
});

type Variant = Evidence['record']['variants'][number];
const blocked: [string, Partial<Variant>][] = [
  ['blocked studio mount', { studio: ['collision:arm'] }],
  ['blocked board mount', { board: ['blocked:arm'] }],
  ['unresolved location', { unresolved: ['unknown'] }],
  ['unsupported weapon', { warnings: ['missing-style:sword'] }],
  ['estimated weapon', { warnings: ['category-style:gun'] }],
  ['undeclared empty roster', { weapons: [] }],
];

it.each(blocked)(
  'checks worker clearance against the evidence for %s',
  async (_label, change) => {
    const sample = result();
    Object.assign(sample.record.variants[1], change);
    dispatch(sample);
    await expect(runGallery(config)).rejects.toThrow(/chassis-b/);
    expect(emit).not.toHaveBeenCalled();
    sample.record.variants[1].clear = false;
    sample.row.clear = 1;
    dispatch(sample);
    await expect(runGallery(config)).resolves.toMatchObject({ clear: 1 });
  },
);

it.each(['weapons', 'studio', 'board', 'warnings', 'unresolved'] as const)(
  'rejects a clearance claim missing its %s evidence',
  async (field) => {
    const sample = result();
    Reflect.deleteProperty(sample.record.variants[1], field);
    dispatch(sample);
    await expect(runGallery(config)).rejects.toThrow(/chassis-b/);
    expect(emit).not.toHaveBeenCalled();
  },
);

it('rejects a false failure even when the worker lowers its subtotal', async () => {
  const sample = result();
  sample.record.variants[1].clear = false;
  sample.row.clear = 1;
  dispatch(sample);
  await expect(runGallery(config)).rejects.toThrow(/chassis-b/);
  expect(emit).not.toHaveBeenCalled();
});

it('requires a listed unarmed variant to have no weapons and accepts advisory fittings', async () => {
  jest.mocked(readGalleryJobs).mockReturnValue({
    jobs: [{ body: { ...body, emptyRosterIds: [variants[1]] }, asset }],
    recipes: [],
    directory: 'unused',
  });
  const sample = result();
  dispatch(sample);
  await expect(runGallery(config)).rejects.toThrow(/chassis-b/);
  expect(emit).not.toHaveBeenCalled();
  sample.record.variants[1].weapons = [];
  sample.record.variants[1].warnings = ['jet:Left Torso x1', 'fitting:shield'];
  dispatch(sample);
  await expect(runGallery(config)).resolves.toMatchObject({ clear: 2 });
});

it('counts tool-only fits in a reported roster just as in the loaded one', () => {
  const tools = {
    heldTool: 'left-claw',
    secondTool: 'right-claw',
    unresolved: [],
    warnings: [],
  };
  const status = rosterStatus({ ...tools, weapons: [] }, false);
  expect(status).toEqual(rosterStatus({ ...tools, loadout: [] }, false));
  expect(status.requested).toBe(2);
  expect(placementClear(status, [], [])).toBe(true);
  expect(
    placementClear(rosterStatus({ ...tools, weapons: [] }, true), [], []),
  ).toBe(false);
});

const faults: [string, (r: Evidence) => void][] = [
  [
    'wrong body',
    (r) => {
      r.record.referenceId = 'other';
    },
  ],
  [
    'wrong row',
    (r) => {
      r.row.referenceId = 'other';
    },
  ],
  [
    'wrong source',
    (r) => {
      r.record.sourceHash = 'other';
    },
  ],
  [
    'wrong stock',
    (r) => {
      r.record.stockId = r.row.stockId = 'other';
    },
  ],
  [
    'wrong print',
    (r) => {
      r.record.modelId = r.row.modelId = 'other';
    },
  ],
  [
    'unlabeled print reported as identified',
    (r) => {
      r.record.selection.identified = true;
    },
  ],
  [
    'different number of paired sockets',
    (r) => {
      r.record.selection.paired = 1;
    },
  ],
  [
    'different weapon request',
    (r) => {
      r.record.selection.requested = 2;
    },
  ],
  [
    'wrong input',
    (r) => {
      r.record.levels.studio.input = { ...input, bytes: 55 };
    },
  ],
  [
    'wrong source table',
    (r) => {
      r.record.levels.board.table = {
        ...r.record.levels.board.table,
        source: ChassisSource.PREPARED_BODY,
      };
    },
  ],
  [
    'approved',
    (r) => {
      r.record.approved = true;
    },
  ],
  [
    'missing variant',
    (r) => {
      r.record.variants.pop();
    },
  ],
  [
    'duplicate variant',
    (r) => {
      r.record.variants[1].stockId = id;
    },
  ],
  [
    'out-of-date summary',
    (r) => {
      r.record.variants[1].clear = false;
    },
  ],
  [
    'wrong variant list',
    (r) => {
      r.row.variantIds[1] = 'other';
    },
  ],
  [
    'spurious image',
    (r) => {
      r.images.studio = Buffer.of(1);
    },
  ],
];

it.each(faults)(
  'rejects inconsistent worker output before writing a candidate (%s)',
  async (_label, change) => {
    const sample = result();
    change(sample);
    dispatch(sample);
    await expect(runGallery(config)).rejects.toThrow(/chassis-a/);
    expect(emit).not.toHaveBeenCalled();
  },
);

it('checks the complete sheet envelope after worker transfer, including an offset view', async () => {
  const { width, height } = GALLERY_SHEET;
  const png = await sharp({
    create: { width, height, channels: 3, background: '#111' },
  })
    .png()
    .toBuffer();
  const view = Buffer.concat([Buffer.alloc(7), png, Buffer.alloc(3)]).subarray(
    7,
    7 + png.length,
  );
  const sample = result();
  sample.row.views = true;
  sample.images.studio = png;
  sample.images.board = view;
  dispatch(sample);
  await expect(runGallery({ ...config, views: true })).resolves.toMatchObject({
    bodies: 1,
    failed: 0,
  });
  expect(emit).toHaveBeenCalledTimes(5);
  for (const bad of [
    view.subarray(0, 24),
    view.subarray(0, -1),
    view.subarray(1),
    Buffer.from(view),
  ]) {
    if (bad.length === view.length) bad.writeUInt32BE(width + 1, 16);
    emit.mockClear();
    sample.images.board = bad;
    dispatch(sample);
    await expect(runGallery({ ...config, views: true })).rejects.toThrow(
      /chassis-a board/,
    );
    expect(emit).not.toHaveBeenCalled();
  }
});

it.each([[], [0, 0], [1]].map((indices) => ({ indices })))(
  'rejects invalid reply indices $indices',
  async ({ indices }) => {
    dispatch(result(), indices);
    await expect(runGallery(config)).rejects.toThrow(/result/i);
    expect(finish).not.toHaveBeenCalled();
  },
);

it.each([false, true])(
  'requires both PNGs for a successful job with views (check %s)',
  async (check) => {
    const sample = result();
    sample.row.views = true;
    sample.images.studio = Buffer.alloc(0);
    dispatch(sample);
    await expect(runGallery({ ...config, views: true, check })).rejects.toThrow(
      /chassis-a/,
    );
    expect(emit).not.toHaveBeenCalled();
  },
);
