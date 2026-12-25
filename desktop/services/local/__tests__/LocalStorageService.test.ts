import * as fs from 'fs/promises';
import * as os from 'os';
import * as path from 'path';

import { LocalStorageService } from '../LocalStorageService';

describe('LocalStorageService periodic cleanup', () => {
  let dataPath: string;

  beforeEach(async () => {
    jest.spyOn(console, 'log').mockImplementation(() => undefined);
    dataPath = await fs.mkdtemp(path.join(os.tmpdir(), 'local-storage-'));
  });

  afterEach(async () => {
    jest.useRealTimers();
    jest.restoreAllMocks();
    await fs.rm(dataPath, { recursive: true, force: true });
  });

  it('keeps running every interval until the service is shut down', async () => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
    const service = new LocalStorageService({
      dataPath,
      cleanupInterval: 1000,
    });
    await service.initialize();

    jest.advanceTimersByTime(1000);
    expect(jest.getTimerCount()).toBe(1);

    await service.cleanup();
    expect(jest.getTimerCount()).toBe(0);
  });
});
