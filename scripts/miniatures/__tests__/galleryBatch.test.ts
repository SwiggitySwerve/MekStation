/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { EventEmitter } from 'node:events';
import { setImmediate } from 'node:timers/promises';
import { runInNewContext } from 'node:vm';

import type { IGalleryJob } from '../gallery/inputs';

import { measureGallery } from '../gallery/batch';
import { prepareBody } from '../gallery/prepare';
import { WARHAMMER_STOCK_IDS } from '../gallery/warhammerHardware';

jest.mock('../gallery/prepare', () => ({ prepareBody: jest.fn() }));
jest.mock('node:worker_threads', () => ({
  Worker: class {
    constructor() {
      return mockStart();
    }
  },
}));

class TestWorker extends EventEmitter {
  readonly postMessage = jest.fn<void, [IGalleryJob]>();
  readonly terminate = jest.fn(async () => 1);
}

const pool: TestWorker[] = [];
function startWorker() {
  const worker = new TestWorker();
  pool.push(worker);
  return worker;
}
const mockStart = jest.fn(startWorker);

beforeEach(() => {
  pool.length = 0;
  mockStart.mockReset().mockImplementation(startWorker);
  jest.mocked(prepareBody).mockReset();
});

afterEach(() => {
  for (const worker of pool) expect(worker.terminate).toHaveBeenCalledTimes(1);
});

function shutdownGate() {
  let resolve!: (value: number) => void;
  const promise = new Promise<number>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function inventory(...ids: string[]) {
  const digest = { bytes: 3, triangles: 1, sha256: 'test' };
  const jobs = ids.map((referenceId): IGalleryJob => {
    const asset = {
      id: referenceId,
      name: referenceId,
      source: 'test',
      original: 'test',
      sourceHash: 'test',
      board: digest,
      studio: digest,
      thumbnail: digest,
    };
    return {
      body: {
        referenceId,
        chassis: referenceId,
        tonnage: 20,
        variantIds: [referenceId],
        defaultModel: referenceId,
        models: [asset],
      },
      asset,
    };
  });
  return { jobs, recipes: [], directory: 'synthetic' };
}

const options = { views: true, workers: 2 };
const jobs = inventory('a', 'b', 'c', 'd');

function sent() {
  return pool.map((worker) =>
    worker.postMessage.mock.calls.map(([job]) => job.body.referenceId),
  );
}

describe('gallery measurement queue', () => {
  it.each([
    ['rail', null],
    ['rail', false],
    ['armLaunchers', undefined],
    ['spikes', null],
    ['shieldFit', false],
    ['sword', undefined],
    ['lance', null],
    ['stockAdjustment', false],
  ] as const)(
    'replays even a malformed %s claim (%s) on an unrelated print',
    async (key, value) => {
      const input = inventory('a', 'b');
      const canonical = { record: { variants: [{}] } };
      jest
        .mocked(prepareBody)
        .mockResolvedValueOnce(
          canonical as unknown as Awaited<ReturnType<typeof prepareBody>>,
        );
      const receive = jest.fn();
      const done = measureGallery(input, options, receive);
      const reported = { record: { variants: [{ [key]: value }] } };
      pool[0].emit('message', reported);
      pool[1].emit('message', { record: { referenceId: 'b' } });
      await expect(done).rejects.toThrow(/unverified.* on a/i);
      expect(prepareBody).toHaveBeenCalledTimes(1);
      expect(receive).not.toHaveBeenCalledWith(0, reported);
    },
  );
  it.each([
    ['spikes', 'celerity-clr-02-x-d'],
    ['shieldFit', 'centurion-cn9-a'],
    ['sword', 'beowulf-beo-12'],
    ['sword', 'hatamoto-chi-htm-26t'],
    ['lance', 'mantis-sa-mn'],
  ] as const)('rechecks omitted %s evidence on %s', async (key, id) => {
    const input = inventory(id, 'b');
    const canonical = { record: { variants: [{ [key]: { source: id } }] } };
    jest
      .mocked(prepareBody)
      .mockResolvedValueOnce(
        canonical as unknown as Awaited<ReturnType<typeof prepareBody>>,
      );
    const receive = jest.fn();
    const done = measureGallery(input, options, receive);
    const reported = { record: { variants: [{}] } };
    pool[0].emit('message', reported);
    pool[1].emit('message', { record: { referenceId: 'b' } });
    await expect(done).rejects.toThrow(' on ' + id);
    expect(prepareBody).toHaveBeenCalledWith(
      input.jobs[0],
      input.recipes,
      input.directory,
      options.views,
    );
    expect(receive).not.toHaveBeenCalledWith(0, reported);
  });
  it('replays missing stock adjustments on the measured carrier', async () => {
    const input = inventory('warhammer-whm-6r', 'b');
    const job = input.jobs[0];
    input.jobs[0] = {
      ...job,
      body: {
        ...job.body,
        variantIds: ['warhammer-whm-6r', WARHAMMER_STOCK_IDS[0]],
      },
    };
    const canonical = { record: { variants: [{}, { stockAdjustment: {} }] } };
    jest
      .mocked(prepareBody)
      .mockResolvedValueOnce(
        canonical as unknown as Awaited<ReturnType<typeof prepareBody>>,
      );
    const receive = jest.fn();
    const done = measureGallery(input, options, receive);
    const reply = { record: { variants: [{}, {}] } };
    pool[0].emit('message', reply);
    pool[1].emit('message', { record: { variants: [] } });
    await expect(done).rejects.toThrow(/stock adjustment on warhammer-whm-6r/);
    expect(prepareBody).toHaveBeenCalledTimes(1);
    expect(receive).not.toHaveBeenCalledWith(0, reply);
  });
  it.each(['missing', 'altered', 'unexpected', 'valid'])(
    'checks %s alternate arm launcher evidence against the assigned job',
    async (change) => {
      const id = change === 'unexpected' ? 'unrelated' : 'viking-vkg-2f';
      const input = inventory(id, 'b');
      const receive = jest.fn();
      const proof = { armLaunchers: { studio: { bodyHash: 'a'.repeat(64) } } };
      const canonical = {
        record: { variants: [change === 'unexpected' ? {} : proof] },
      };
      jest
        .mocked(prepareBody)
        .mockResolvedValueOnce(
          canonical as unknown as Awaited<ReturnType<typeof prepareBody>>,
        );
      const modified = {
        armLaunchers: { studio: { bodyHash: 'b'.repeat(64) } },
      };
      const reported = {
        record: {
          variants: [
            change === 'missing' ? {} : change === 'altered' ? modified : proof,
          ],
        },
      };
      const done = measureGallery(input, options, receive);
      pool[0].emit('message', reported);
      pool[1].emit('message', { record: { referenceId: 'b' } });
      if (change === 'valid') {
        await done;
        expect(receive).toHaveBeenCalledWith(0, reported);
      } else {
        await expect(done).rejects.toThrow(/unverified.*launcher/i);
        expect(receive).not.toHaveBeenCalledWith(0, reported);
      }
      expect(prepareBody).toHaveBeenCalledTimes(1);
      expect(prepareBody).toHaveBeenCalledWith(
        input.jobs[0],
        input.recipes,
        input.directory,
        options.views,
      );
    },
  );
  it.each(['unchanged', 'lost key', 'changed sign'])(
    'compares transferred records by their exact values even across worker realms (%s)',
    async (alteration) => {
      const canonical = {
        record: {
          variants: [{ rail: { offsets: [-0, 1.5], piece: undefined } }],
        },
        row: { checks: { paired: 1 } },
      };
      const foreign = runInNewContext(
        '({record:{variants:[{rail:{offsets:[-0,1.5],piece:undefined}}]},row:{checks:{paired:1}}})',
      );
      const rail = foreign.record.variants[0].rail;
      if (alteration === 'lost key') delete rail.piece;
      if (alteration === 'changed sign') rail.offsets[0] = 0;
      jest
        .mocked(prepareBody)
        .mockResolvedValueOnce(
          canonical as unknown as Awaited<ReturnType<typeof prepareBody>>,
        );
      const received = jest.fn();
      const done = measureGallery(inventory('a', 'b'), options, received);
      pool[0].emit('message', foreign);
      pool[1].emit('message', { record: { referenceId: 'b' } });
      if (alteration === 'unchanged') {
        await done;
        expect(received).toHaveBeenCalledWith(0, canonical);
      } else await expect(done).rejects.toThrow(/unverified rail.*a/i);
    },
  );

  it.each([
    'omitted rail',
    'inflated removal count',
    'changed row',
    'changed record',
  ])(
    'checks the assigned carrier even with a worker reply containing %s',
    async (alteration) => {
      const id = 'grigori-c-grg-o-invictus';
      const input = inventory(id, 'b');
      const receive = jest.fn();
      const checks = { paired: 5, requested: 6, geometry: false };
      const canonical = {
        record: {
          referenceId: id,
          modelId: 'grigori-c-grg-oa-dominus',
          variants: [
            {
              stockId: id,
              clear: true,
              rail: { donor: id },
              heldTool: 'blade',
            },
          ],
          levels: { board: { surfaceHash: 'a'.repeat(64) } },
          checks,
          selection: { paired: 5 },
          review: ['strip-paired:5/6'],
        },
        row: {
          referenceId: id,
          checks,
          clear: 1,
          review: ['strip-paired:5/6'],
        },
      };
      jest
        .mocked(prepareBody)
        .mockResolvedValueOnce(
          canonical as unknown as Awaited<ReturnType<typeof prepareBody>>,
        );
      const reported = JSON.parse(JSON.stringify(canonical));
      if (alteration === 'omitted rail') {
        delete reported.record.variants[0].rail;
        delete reported.record.variants[0].heldTool;
      } else if (alteration === 'inflated removal count') {
        reported.row.checks = reported.record.checks = {
          paired: 6,
          requested: 6,
          geometry: true,
        };
        reported.record.selection.paired = 6;
        reported.row.review = reported.record.review = [];
      } else if (alteration === 'changed row') {
        reported.row.review = [];
      } else reported.record.review = [];
      const done = measureGallery(input, options, receive);
      pool[0].emit('message', reported);
      pool[1].emit('message', { record: { referenceId: 'b' } });
      await expect(done).rejects.toThrow(/unverified rail.*grigori/i);
      expect(prepareBody).toHaveBeenCalledWith(
        input.jobs[0],
        input.recipes,
        input.directory,
        options.views,
      );
      expect(receive).not.toHaveBeenCalledWith(0, reported);
    },
  );

  it.each([false, true])(
    'replays both source prints before accepting a transferred rail, altered result %s',
    async (altered) => {
      const input = inventory('a', 'b');
      const receive = jest.fn();
      const canonical = {
        record: {
          modelId: 'a',
          variants: [
            {
              stockId: 'a2',
              rail: { board: { bodyHash: 'a'.repeat(64), continuousGap: 2 } },
            },
          ],
          levels: { board: { surfaceHash: 'b'.repeat(64) } },
        },
      };
      jest
        .mocked(prepareBody)
        .mockResolvedValueOnce(
          canonical as unknown as Awaited<ReturnType<typeof prepareBody>>,
        );
      const reported: typeof canonical = JSON.parse(JSON.stringify(canonical));
      if (altered)
        reported.record.variants[0].rail.board.bodyHash = 'c'.repeat(64);
      const done = measureGallery(input, options, receive);
      pool[0].emit('message', reported);
      pool[1].emit('message', { record: { referenceId: 'b' } });
      if (altered) {
        await expect(done).rejects.toThrow(/rail.*a/i);
        expect(receive).not.toHaveBeenCalledWith(0, reported);
      } else {
        await done;
        expect(receive).toHaveBeenCalledWith(0, reported);
      }
      expect(prepareBody).toHaveBeenCalledTimes(1);
      expect(prepareBody).toHaveBeenCalledWith(
        input.jobs[0],
        input.recipes,
        input.directory,
        options.views,
      );
    },
  );

  it('gives the next body to the first available worker and retains the original index on errors', async () => {
    const receive = jest.fn();
    const done = measureGallery(jobs, options, receive);
    expect(sent()).toEqual([['a'], ['b']]);
    const [slow, fast] = pool;
    const invalid = { error: 'bad print' };
    const c = { record: { referenceId: 'c' } };
    const a = { record: { referenceId: 'a' } };
    const d = { record: { referenceId: 'd' } };
    fast.emit('message', invalid);
    expect(sent()).toEqual([['a'], ['b', 'c']]);
    fast.emit('message', c);
    slow.emit('message', a);
    fast.emit('message', d);
    await done;
    expect(sent()).toEqual([['a'], ['b', 'c', 'd']]);
    expect(receive.mock.calls).toEqual([
      [1, invalid],
      [2, c],
      [0, a],
      [3, d],
    ]);
    expect(prepareBody).not.toHaveBeenCalled();
  });

  it('converts serial preparation failures to per-body results and continues', async () => {
    const receive = jest.fn();
    const input = inventory('a', 'b');
    jest
      .mocked(prepareBody)
      .mockRejectedValueOnce(Error('bad input'))
      .mockRejectedValueOnce('unreadable');
    await measureGallery(input, { ...options, workers: 1 }, receive);
    expect(receive.mock.calls).toEqual([
      [0, { error: 'bad input' }],
      [1, { error: 'unreadable' }],
    ]);
    expect(prepareBody).toHaveBeenLastCalledWith(
      input.jobs[1],
      input.recipes,
      input.directory,
      true,
    );
    expect(pool).toHaveLength(0);
  });

  it('discards completions already queued when an evidence write throws', async () => {
    const failure = Error('write failed');
    const receive = jest.fn().mockImplementationOnce(() => {
      throw failure;
    });
    const done = measureGallery(jobs, options, receive);
    const [first, second] = pool;
    first.emit('message', { record: { referenceId: 'a' } });
    second.emit('message', { record: { referenceId: 'b' } });
    await expect(done).rejects.toBe(failure);
    expect(receive).toHaveBeenCalledTimes(1);
    expect(sent()).toEqual([['a'], ['b']]);
  });

  it.each(['error', 'messageerror'])(
    'drains the pool and ignores queued replies after a worker %s',
    async (event) => {
      const receive = jest.fn();
      const fault = Error('thread failed');
      const gate = shutdownGate();
      const done = measureGallery(jobs, options, receive);
      const [first, second] = pool;
      second.terminate.mockReturnValueOnce(gate.promise);
      const settled = jest.fn();
      const observed = done.catch(settled);
      first.emit(event, fault);
      first.emit('exit', 1);
      await setImmediate();
      expect(settled).not.toHaveBeenCalled();
      expect(second.terminate).toHaveBeenCalledTimes(1);
      second.emit('message', { record: { referenceId: 'b' } });
      gate.resolve(1);
      await observed;
      expect(settled).toHaveBeenCalledWith(fault);
      expect(receive).not.toHaveBeenCalled();
      expect(sent()).toEqual([['a'], ['b']]);
    },
  );

  it('reports the current body when a reused worker exits without a reply', async () => {
    const receive = jest.fn();
    const done = measureGallery(jobs, options, receive);
    const [first, second] = pool;
    first.emit('message', { error: 'invalid recipe' });
    first.emit('exit', 0);
    second.emit('message', { record: { referenceId: 'b' } });
    await expect(done).rejects.toThrow(/preparing c .*exit 0/);
    expect(receive.mock.calls).toEqual([[0, { error: 'invalid recipe' }]]);
    expect(sent()).toEqual([['a', 'c'], ['b']]);
  });

  it('preserves the original failure and drains every termination even if one rejects', async () => {
    const fault = Error('disk full');
    const receive = jest.fn(() => {
      throw fault;
    });
    const done = measureGallery(jobs, options, receive);
    const [first, second] = pool;
    const gate = shutdownGate();
    first.terminate.mockRejectedValueOnce(Error('cleanup failed'));
    second.terminate.mockReturnValueOnce(gate.promise);
    const settled = jest.fn();
    const observed = done.catch(settled);
    first.emit('message', { record: { referenceId: 'a' } });
    await setImmediate();
    const returnedEarly = settled.mock.calls.length;
    gate.resolve(1);
    await observed;
    expect(returnedEarly).toBe(0);
    expect(settled).toHaveBeenCalledWith(fault);
  });

  it('continues an active peer after an idle worker has already exited', async () => {
    const receive = jest.fn();
    const done = measureGallery(
      inventory('a', 'b'),
      { ...options, workers: 3 },
      receive,
    );
    expect(pool).toHaveLength(2);
    const [idle, active] = pool;
    idle.emit('message', { error: 'no data' });
    idle.emit('exit', 0);
    active.emit('message', { error: 'missing file' });
    await done;
    expect(receive.mock.calls).toEqual([
      [0, { error: 'no data' }],
      [1, { error: 'missing file' }],
    ]);
  });

  it.each(['constructor', 'postMessage'])(
    'stops startup when the second %s throws',
    async (step) => {
      const fault = Error('could not start job');
      mockStart
        .mockImplementationOnce(startWorker)
        .mockImplementationOnce(() => {
          if (step === 'constructor') throw fault;
          const worker = startWorker();
          worker.postMessage.mockImplementationOnce(() => {
            throw fault;
          });
          return worker;
        });
      const receive = jest.fn();
      const done = measureGallery(jobs, { ...options, workers: 3 }, receive);
      pool[0].emit('message', { record: { referenceId: 'a' } });
      await expect(done).rejects.toBe(fault);
      expect(mockStart).toHaveBeenCalledTimes(2);
      expect(receive).not.toHaveBeenCalled();
      expect(sent()).toEqual(step === 'constructor' ? [['a']] : [['a'], ['b']]);
    },
  );

  it('reports a shutdown error after successful work and still stops every worker', async () => {
    const fault = Error('cannot stop');
    const done = measureGallery(inventory('a', 'b'), options, jest.fn());
    pool[0].terminate.mockImplementationOnce(() => {
      throw fault;
    });
    for (const worker of pool) worker.emit('message', { error: 'no recipe' });
    await expect(done).rejects.toBe(fault);
  });

  it('drops replies from other workers after redispatch throws', async () => {
    const receive = jest.fn();
    const done = measureGallery(jobs, options, receive);
    const [first, second] = pool;
    const fault = Error('cannot send job');
    first.postMessage.mockImplementationOnce(() => {
      throw fault;
    });
    first.emit('message', { error: 'invalid manifest' });
    second.emit('message', { record: { referenceId: 'b' } });
    await expect(done).rejects.toBe(fault);
    expect(receive.mock.calls).toEqual([[0, { error: 'invalid manifest' }]]);
    expect(sent()).toEqual([['a', 'c'], ['b']]);
  });
});
