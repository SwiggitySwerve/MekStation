import { lstat } from 'node:fs/promises';
import { join } from 'node:path';
import { isMainThread, parentPort, workerData } from 'node:worker_threads';

import type {
  MiniatureAction,
  MiniatureNotice,
} from '../../desktop/types/Miniatures';

import { background } from './desktopBackground';
import { openDownload } from './desktopModels';

export { modelReader, prepareIndex } from './desktopModels';

interface IRequest {
  readonly id: number;
  readonly action: MiniatureAction | MiniatureNotice;
}

async function serve() {
  const { directory, dest } = workerData;
  const models = await openDownload(directory, dest);
  let timer: NodeJS.Timeout | undefined;
  const arrived = (previews: boolean) => {
    if (previews) {
      parentPort!.postMessage({ arrived: 'previews' });
      return;
    }
    timer ??= setTimeout(() => {
      timer = undefined;
      parentPort!.postMessage({ arrived: 'models' });
    }, 1500);
  };
  const job = await background(dest, models, { arrived });
  setInterval(() => {
    if (models.status().phase === 'ready')
      void lstat(join(dest, 'repair')).then(
        () => job.repair(),
        () => undefined,
      );
  }, 15000).unref();
  // The download itself runs independently. Serialize commands so a second
  // window cannot start writing while the first is removing the folder.
  let pending = Promise.resolve();
  parentPort!.on('message', ({ id, action }: IRequest) => {
    pending = pending.then(async () => {
      try {
        const value =
          action === 'credits' || action === 'license'
            ? await models.notice(action)
            : await job.command(action);
        parentPort!.postMessage({ id, value });
      } catch {
        parentPort!.postMessage({ id });
      }
    });
  });
}
if (!isMainThread && parentPort && workerData?.dest) void serve();
