import {
  ipcMain,
  powerMonitor,
  BrowserWindow,
  type IpcMainInvokeEvent,
} from 'electron';
import { join } from 'node:path';
import { Worker } from 'node:worker_threads';

import type { MiniatureAction, MiniatureNotice } from '../types/Miniatures';

export function miniatureDirectory(
  userData: string,
  platform = process.platform,
  local = process.env.LOCALAPPDATA,
) {
  const root =
    platform === 'win32' && local
      ? join(local, 'mekstation-desktop')
      : userData;
  return join(root, 'miniature-pack');
}

type Request = MiniatureAction | MiniatureNotice;

/** First requested from the mounted desktop bridge on an idle frame. The
 * worker, shared by every window, owns all disk, network and hashing work. */
export function installMiniatures(origin: string, userData: string) {
  let worker: Worker | undefined;
  const directory = join(process.resourcesPath, 'next-standalone');
  const pending = new Map<number, (value?: unknown) => void>();
  let next = 0;
  powerMonitor.on('resume', () =>
    worker?.postMessage({ id: 0, action: 'wake' }),
  );
  registerMiniatures(
    origin,
    (action) =>
      new Promise((resolve, reject) => {
        if (!worker) {
          worker = new Worker(join(directory, 'desktop-models.cjs'), {
            workerData: { directory, dest: miniatureDirectory(userData) },
          });
          worker.on('message', ({ id, value, arrived }) => {
            if (arrived) {
              for (const win of BrowserWindow.getAllWindows()) {
                if (win.webContents.getURL().startsWith(origin + '/'))
                  win.webContents.send('miniatures:arrived', arrived);
              }
              return;
            }
            pending.get(id)?.(value);
            pending.delete(id);
          });
          worker.once('error', (error) =>
            console.warn('Miniature worker stopped', error),
          );
          worker.once('exit', () => {
            worker = undefined;
            for (const reply of pending.values()) reply();
            pending.clear();
          });
          worker.unref();
        }
        const id = ++next;
        pending.set(id, (value) =>
          value === undefined
            ? reject(new Error('Cannot check miniature files.'))
            : resolve(value),
        );
        worker.postMessage({ id, action });
      }),
  );
}

/** No renderer supplies a URL, destination or file name. */
export function registerMiniatures(
  origin: string,
  request: (action: Request) => Promise<unknown>,
) {
  function authorize(event: IpcMainInvokeEvent) {
    const frame = event.senderFrame;
    if (
      !frame ||
      frame !== event.sender.mainFrame ||
      new URL(frame.url).origin !== origin
    )
      throw new Error('Only the desktop window can manage miniatures.');
  }
  ipcMain.handle('miniatures:command', async (event, action: unknown) => {
    authorize(event);
    switch (action) {
      case 'status':
      case 'start':
      case 'stop':
      case 'cancel-check':
      case 'remove':
      case 'wake':
      case 'verify':
        return request(action);
      default:
        throw new Error('Invalid miniature command.');
    }
  });
  ipcMain.handle('miniatures:notice', async (event, which: unknown) => {
    authorize(event);
    if (which !== 'credits' && which !== 'license')
      throw new Error('Invalid notice.');
    return request(which);
  });
}
