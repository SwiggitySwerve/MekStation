import { writeAtomic, removeWithRetry } from '../fetch/disk';

const mockCalls: string[] = [];
let mockLocked = true;
jest.mock('node:fs/promises', () => ({
  mkdir: async () => {},
  open: async () => ({
    writeFile: async () => mockCalls.push('write'),
    sync: async () => mockCalls.push('sync'),
    close: async () => mockCalls.push('close'),
  }),
  rename: async () => {
    mockCalls.push('rename');
    if (mockLocked) {
      mockLocked = false;
      throw Object.assign(new Error('sharing'), { code: 'EBUSY' });
    }
  },
  rm: async () => {
    mockCalls.push('remove');
    if (mockLocked) {
      mockLocked = false;
      throw Object.assign(new Error('sharing'), { code: 'EPERM' });
    }
  },
}));
test('syncs before rename and waits out a short Windows lock on rename and removal', async () => {
  await writeAtomic('miniatures/file', Buffer.from('a'));
  expect(mockCalls).toEqual(['write', 'sync', 'close', 'rename', 'rename']);
  mockLocked = true;
  await removeWithRetry('miniatures/file');
  expect(mockCalls.slice(-2)).toEqual(['remove', 'remove']);
});
