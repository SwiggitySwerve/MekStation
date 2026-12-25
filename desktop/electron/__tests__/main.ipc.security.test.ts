import { EventEmitter } from 'events';
import * as fs from 'fs/promises';
import * as os from 'os';
import * as path from 'path';

const mockIpcHandle = jest.fn();
const mockFromWebContents = jest.fn();

jest.mock('electron', () => ({
  BrowserWindow: { fromWebContents: mockFromWebContents },
  ipcMain: {
    handle: mockIpcHandle,
  },
}));

import { PageDataFile } from '../../services/local/pageDataFile';
import { setupIpcHandlers } from '../main.ipc';

type Handler = (
  _event: unknown,
  ...args: readonly unknown[]
) => Promise<unknown>;

const handlers = new Map<string, Handler>();

function setupHandlers(
  overrides: Partial<Parameters<typeof setupIpcHandlers>[0]> = {},
): void {
  handlers.clear();
  mockIpcHandle.mockImplementation((channel: string, handler: Handler) => {
    handlers.set(channel, handler);
  });

  setupIpcHandlers({
    checkForUpdates: jest.fn(),
    exportData: jest.fn(async () => ({ status: 'cancelled' as const })),
    pageData: new PageDataFile(os.tmpdir()),
    dataImport: {
      inspect: jest.fn(async () => ({ status: 'cancelled' as const })),
      apply: jest.fn(async () => ({ status: 'restarting' as const })),
      cancel: jest.fn(async () => undefined),
      pendingPageData: jest.fn(async () => null),
      readPageData: jest.fn(async () => new Uint8Array()),
      finishPageData: jest.fn(async () => undefined),
    },
    setPageCommands: jest.fn(),
    getRecentFilesService: jest.fn(() => null),
    getSettingsService: jest.fn(() => null),
    ...overrides,
  });
}

function handlerFor(channel: string): Handler {
  const handler = handlers.get(channel);
  if (!handler) throw new Error(`Missing IPC handler ${channel}`);
  return handler;
}

function pageOf(id: number) {
  return { sender: Object.assign(new EventEmitter(), { id }) };
}

describe('desktop file access from the page', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(console, 'log').mockImplementation(() => undefined);
  });

  it.each(['read-file', 'write-file', 'create-backup', 'restore-backup'])(
    'has no %s call',
    (channel) => {
      setupHandlers();

      expect(handlers.has(channel)).toBe(false);
    },
  );

  it('gives an export only the parts of the page that asks, once', async () => {
    const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'mekstation-ipc-'));
    const exported: (string | null)[] = [];
    const exportData = jest.fn(async (file: string | null) => {
      exported.push(file && (await fs.readFile(file, 'utf8')));
      return { status: 'cancelled' as const };
    });
    setupHandlers({ exportData, pageData: new PageDataFile(folder) });
    mockFromWebContents.mockReturnValue(null);
    const page = pageOf(1);
    const other = pageOf(2);

    await handlerFor('page-data:begin')(page);
    await handlerFor('page-data:add')(page, '{"a"');
    await handlerFor('page-data:add')(page, ':1}');
    await handlerFor('export-data')(other);
    await handlerFor('export-data')(page);
    await handlerFor('export-data')(page);

    expect(exported).toEqual([null, '{"a":1}', null]);
    await fs.rm(folder, { recursive: true });
  });
});

describe('one export or import at a time', () => {
  let folder: string;
  let pageData: PageDataFile;
  const [page, other] = [pageOf(1), pageOf(2)];
  const begin = (from = other) => handlerFor('page-data:begin')(from);
  const inspect = () => handlerFor('import-data:inspect')(other);
  const jobs = {
    exportData: jest.fn(),
    dataImport: {
      inspect: jest.fn(async () => ({ status: 'cancelled' as const })),
      apply: jest.fn(),
      cancel: jest.fn(async () => undefined),
      pendingPageData: jest.fn(async () => null),
      readPageData: jest.fn(async () => new Uint8Array()),
      finishPageData: jest.fn(async () => undefined),
    },
  };

  beforeEach(async () => {
    jest.spyOn(console, 'log').mockImplementation(() => undefined);
    mockFromWebContents.mockReturnValue(null);
    folder = await fs.mkdtemp(path.join(os.tmpdir(), 'mekstation-ipc-'));
    pageData = new PageDataFile(folder);
    setupHandlers({ ...jobs, pageData });
  });
  afterEach(() => fs.rm(folder, { recursive: true }));

  it.each([
    ['export', 'export-data', jobs.exportData, { status: 'cancelled' }],
    ['export', 'export-data', jobs.exportData, { status: 'failed' }],
    [
      'import',
      'import-data:apply',
      jobs.dataImport.apply,
      { status: 'failed' },
    ],
  ])(
    'refuses both while an %s writes, and neither after it (%s, %#)',
    async (_name, channel, job, result) => {
      let end!: (value: object) => void;
      job.mockReturnValue(new Promise((resolve) => (end = resolve)));
      expect(await begin(page)).toEqual({ success: true });
      const writing = handlerFor(channel)(page);

      expect(await begin()).toEqual({ busy: true });
      expect(await begin(page)).toEqual({ busy: true });
      expect(await inspect()).toEqual({ status: 'busy' });

      end(result);
      await writing;
      expect(await inspect()).toEqual({ status: 'cancelled' });
      expect(await begin()).toEqual({ success: true });
    },
  );

  it('starts nothing more once an import restarts the app', async () => {
    jobs.dataImport.apply.mockResolvedValue({ status: 'restarting' });
    await begin(page);
    await handlerFor('import-data:apply')(page);
    expect(await begin(page)).toEqual({ busy: true });
    expect(await inspect()).toEqual({ status: 'busy' });
  });

  it.each(['destroyed', 'did-navigate', 'render-process-gone'])(
    'gives up the copy of a page that is gone (%s)',
    async (event) => {
      await begin(page);
      expect(await begin()).toEqual({ busy: true });
      page.sender.emit(event);
      while (pageData.busy) await new Promise((done) => setTimeout(done, 5));
      expect(await inspect()).toEqual({ status: 'cancelled' });
      expect(await begin()).toEqual({ success: true });
    },
  );
});

describe('desktop menu and recent unit messages from the page', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(console, 'log').mockImplementation(() => undefined);
  });

  it('lets the page enable only known page commands', async () => {
    const setPageCommands = jest.fn();
    const asking = {};
    mockFromWebContents.mockReturnValue(asking);
    setupHandlers({ setPageCommands });
    const handler = handlerFor('menu:set-page-commands');

    await handler({ sender: {} }, ['file:save', 'file:quit', 7, 'edit:undo']);
    await handler({ sender: {} }, 'file:save');

    expect(setPageCommands.mock.calls).toEqual([
      [asking, ['file:save', 'edit:undo']],
      [asking, []],
    ]);
  });

  it('refuses a recent unit without text for its id, name and path', async () => {
    const add = jest.fn(async () => ({ success: true }));
    setupHandlers({
      getRecentFilesService: () => ({ add }) as never,
    });
    const handler = handlerFor('recent-files:add');
    const unit = { id: 'a', name: 'Atlas', path: 'b', unitType: 'BattleMech' };

    expect(await handler(null, { ...unit, name: { evil: true } })).toEqual({
      success: false,
      error: 'Invalid recent file',
    });
    expect(await handler(null, null)).toMatchObject({ success: false });
    expect(add).not.toHaveBeenCalled();
    await handler(null, unit);
    expect(add).toHaveBeenCalledWith(unit);
  });
});
