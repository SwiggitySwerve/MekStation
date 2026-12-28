import { join } from 'node:path';

import { registerMiniatures, miniatureDirectory } from '../main.miniatures';

const mockHandle = jest.fn();
jest.mock('electron', () => ({
  ipcMain: { handle: (...args: unknown[]) => mockHandle(...args) },
}));

test('only the local main frame may operate the shared download and read known notices', async () => {
  const request = jest.fn();
  const origin = 'http://127.0.0.1:3001';
  registerMiniatures(origin, request);
  const commands = new Map<
    string,
    (event: unknown, value: unknown) => Promise<unknown>
  >(
    mockHandle.mock.calls as [
      string,
      (event: unknown, value: unknown) => Promise<unknown>,
    ][],
  );
  const act = commands.get('miniatures:command')!;
  const frame = { url: origin + '/settings' };
  const event = { sender: { mainFrame: frame }, senderFrame: frame };
  await expect(
    act({ ...event, senderFrame: { ...frame } }, 'start'),
  ).rejects.toThrow();
  frame.url = 'https://example.invalid/';
  await expect(act(event, 'start')).rejects.toThrow();
  frame.url = origin;
  await expect(act(event, '../file')).rejects.toThrow();
  await expect(
    commands.get('miniatures:notice')!(event, '../../file'),
  ).rejects.toThrow();
  expect(request).not.toHaveBeenCalled();
  await act(event, 'verify');
  expect(request).toHaveBeenCalledWith('verify');
});

test('Windows uses Local AppData while other platforms use the Electron profile', () => {
  expect(miniatureDirectory('roaming', 'win32', 'local')).toBe(
    join('local', 'mekstation-desktop', 'miniature-pack'),
  );
  expect(miniatureDirectory('profile', 'darwin', 'local')).toBe(
    join('profile', 'miniature-pack'),
  );
});
