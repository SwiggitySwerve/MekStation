/** @jest-environment node */
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { sha256Hex } from '../fetch/contract';
import { resumeBundle, BundleIntegrityError } from '../fetch/resumeBundle';

const data = Buffer.from('1234567890');
const entry = {
  sha256: sha256Hex(data),
  bytes: data.length,
  name: 'thumb.bin.br',
  files: [],
  rawBytes: 10,
};
const full = (value = '1234567890') =>
  new Response(value, { headers: { 'content-length': String(value.length) } });
const part = (start: number, value: string, total = 10) =>
  new Response(value, {
    status: 206,
    headers: {
      'content-range': 'bytes ' + start + '-' + (total - 1) + '/' + total,
    },
  });
let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'resume-'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));
const path = () => join(dir, entry.sha256 + '.part');
function run(fetchImpl: jest.Mock, tries = 3) {
  return resumeBundle(dir, 'https://example.invalid', entry, {
    fetchImpl,
    tries,
    sleep: async () => {},
  });
}
test.each(['206', '200', 'wrong total', '416', 'bad hash'])(
  'continues a partial by digest with %s',
  async (mode) => {
    writeFileSync(path(), '1234');
    const fetchImpl = jest
      .fn()
      .mockResolvedValueOnce(
        mode === '200'
          ? full()
          : mode === '416'
            ? new Response(null, { status: 416 })
            : part(
                4,
                mode === 'bad hash' ? '000000' : '567890',
                mode === 'wrong total' ? 12 : 10,
              ),
      )
      .mockResolvedValue(full());
    expect(await run(fetchImpl)).toEqual(data);
    expect(fetchImpl.mock.calls[0][1].headers).toEqual({ Range: 'bytes=4-' });
    expect(fetchImpl).toHaveBeenCalledTimes(
      ['206', '200'].includes(mode) ? 1 : 2,
    );
    expect(await run(fetchImpl)).toEqual(data);
    expect(fetchImpl).toHaveBeenCalledTimes(
      ['206', '200'].includes(mode) ? 1 : 2,
    );
  },
);
test('a captive portal cannot discard a partial', async () => {
  writeFileSync(path(), '1234');
  await expect(
    run(jest.fn().mockResolvedValue(full('Login')), 1),
  ).rejects.toThrow();
  expect(readFileSync(path(), 'utf8')).toBe('1234');
});
test('one clean retry on digest failure, separate from an offline error', async () => {
  const fetchImpl = jest.fn().mockImplementation(() => full('abcdefghij'));
  await expect(run(fetchImpl)).rejects.toBeInstanceOf(BundleIntegrityError);
  expect(fetchImpl).toHaveBeenCalledTimes(2);
});
test('progress resets the stall budget and the next try continues the partial', async () => {
  const fetchImpl = jest
    .fn()
    .mockResolvedValueOnce(
      new Response('12', { headers: { 'content-length': '10' } }),
    )
    .mockResolvedValueOnce(part(2, '345'))
    .mockResolvedValueOnce(part(5, '67890'));
  expect(await run(fetchImpl, 1)).toEqual(data);
  expect(fetchImpl.mock.calls.map(([, init]) => init.headers?.Range)).toEqual([
    undefined,
    'bytes=2-',
    'bytes=5-',
  ]);
});

test('a missing release is final and never retried', async () => {
  const fetchImpl = jest
    .fn()
    .mockResolvedValue(new Response(null, { status: 404 }));
  await expect(run(fetchImpl)).rejects.toThrow(
    'This model pack is not available.',
  );
  expect(fetchImpl).toHaveBeenCalledTimes(1);
});
