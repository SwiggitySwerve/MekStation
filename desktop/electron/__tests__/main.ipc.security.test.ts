import * as fs from 'fs/promises';
import * as os from 'os';
import * as path from 'path';

const mockIpcHandle = jest.fn();
const mockFromWebContents = jest.fn();
const mockShowSaveDialog = jest.fn();
const mockShowOpenDialog = jest.fn();

jest.mock('electron', () => ({
  app: {
    getVersion: jest.fn(() => '0.0.0-test'),
  },
  BrowserWindow: { fromWebContents: mockFromWebContents },
  dialog: {
    showOpenDialog: mockShowOpenDialog,
    showSaveDialog: mockShowSaveDialog,
  },
  ipcMain: {
    handle: mockIpcHandle,
  },
}));

import { LocalStorageService } from '../../services/local/LocalStorageService';
import { SettingsService } from '../../services/local/SettingsService';
import { setupIpcHandlers } from '../main.ipc';

type Handler = (
  _event: unknown,
  ...args: readonly unknown[]
) => Promise<unknown>;

const handlers = new Map<string, Handler>();

function setupHandlers(
  userDataPath: string,
  overrides: Partial<Parameters<typeof setupIpcHandlers>[0]> = {},
): void {
  handlers.clear();
  mockIpcHandle.mockImplementation((channel: string, handler: Handler) => {
    handlers.set(channel, handler);
  });

  setupIpcHandlers({
    checkForUpdates: jest.fn(),
    developmentMode: false,
    exportData: jest.fn(async () => ({ status: 'cancelled' as const })),
    dataImport: {
      inspect: jest.fn(async () => ({ status: 'cancelled' as const })),
      apply: jest.fn(async () => ({ status: 'restarting' as const })),
      cancel: jest.fn(async () => undefined),
      pendingPageData: jest.fn(async () => null),
      finishPageData: jest.fn(async () => undefined),
    },
    setPageCommands: jest.fn(),
    getRecentFilesService: jest.fn(() => null),
    getSettingsService: jest.fn(() => null),
    userDataPath,
    ...overrides,
  });
}

function handlerFor(channel: string): Handler {
  const handler = handlers.get(channel);
  if (!handler) throw new Error(`Missing IPC handler ${channel}`);
  return handler;
}

describe('desktop IPC file sandbox', () => {
  let tempRoot: string;
  let userDataPath: string;
  let dataRoot: string;
  let outsideRoot: string;

  beforeEach(async () => {
    jest.clearAllMocks();
    jest.spyOn(console, 'log').mockImplementation(() => undefined);
    tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'mekstation-ipc-'));
    userDataPath = path.join(tempRoot, 'userData');
    dataRoot = path.join(userDataPath, 'data');
    outsideRoot = path.join(tempRoot, 'outside');
    await fs.mkdir(dataRoot, { recursive: true });
    await fs.mkdir(outsideRoot, { recursive: true });
    setupHandlers(userDataPath);
  });

  afterEach(async () => {
    await fs.rm(tempRoot, { recursive: true, force: true });
  });

  it('allows reads inside the app data sandbox', async () => {
    const inRootFile = path.join(dataRoot, 'unit.mek.json');
    await fs.writeFile(inRootFile, '{"ok":true}', 'utf-8');

    const result = await handlerFor('read-file')(null, inRootFile);

    expect(result).toEqual({ success: true, data: '{"ok":true}' });
  });

  it('rejects out-of-root reads before reading the file', async () => {
    const outsideFile = path.join(outsideRoot, 'secrets.txt');
    await fs.writeFile(outsideFile, 'outside', 'utf-8');

    const result = await handlerFor('read-file')(null, outsideFile);

    expect(result).toEqual({
      success: false,
      error: 'Path outside sandbox root',
    });
  });

  it('allows writes inside the app data sandbox', async () => {
    const inRootFile = path.join(dataRoot, 'save.json');

    const result = await handlerFor('write-file')(
      null,
      inRootFile,
      '{"ok":true}',
    );

    expect(result).toEqual({ success: true });
    await expect(fs.readFile(inRootFile, 'utf-8')).resolves.toBe('{"ok":true}');
  });

  it('rejects out-of-root writes before writing the file', async () => {
    const outsideFile = path.join(outsideRoot, 'write.txt');

    const result = await handlerFor('write-file')(null, outsideFile, 'outside');

    expect(result).toEqual({
      success: false,
      error: 'Path outside sandbox root',
    });
    await expect(fs.access(outsideFile)).rejects.toThrow();
  });

  it('rejects traversal attempts that resolve outside the sandbox', async () => {
    const traversalFile = path.join(
      dataRoot,
      '..',
      '..',
      'outside',
      'walk.txt',
    );

    const result = await handlerFor('write-file')(
      null,
      traversalFile,
      'outside',
    );

    expect(result).toEqual({
      success: false,
      error: 'Path outside sandbox root',
    });
  });

  it('rejects symlink reads that point outside the sandbox', async () => {
    const outsideFile = path.join(outsideRoot, 'target.txt');
    const linkDir = path.join(dataRoot, 'linked-outside');
    const linkFile = path.join(linkDir, 'target.txt');
    await fs.writeFile(outsideFile, 'outside', 'utf-8');
    await fs.symlink(outsideRoot, linkDir, 'junction');

    const result = await handlerFor('read-file')(null, linkFile);

    expect(result).toEqual({
      success: false,
      error: 'Path outside sandbox root',
    });
  });

  it('refuses to write through a dangling symlink', async () => {
    const outsideFile = path.join(outsideRoot, 'created.txt');
    const link = path.join(dataRoot, 'dangling.txt');
    await fs.symlink(outsideFile, link);

    const result = await handlerFor('write-file')(null, link, 'outside');

    expect(result).toEqual({
      success: false,
      error: 'Path outside sandbox root',
    });
    await expect(fs.access(outsideFile)).rejects.toThrow();
  });

  it('refuses a path below a dangling symlink', async () => {
    const link = path.join(dataRoot, 'dangling-dir');
    await fs.symlink(path.join(outsideRoot, 'missing'), link, 'junction');

    const result = await handlerFor('write-file')(
      null,
      path.join(link, 'file.txt'),
      'outside',
    );

    expect(result).toEqual({
      success: false,
      error: 'Path outside sandbox root',
    });
  });

  it.each([
    ['bytes', new Uint8Array([31, 139, 8, 0])],
    ['an array', ['{"ok":true}']],
  ])('writes text only, not %s', async (_label, data) => {
    const settingsFile = path.join(dataRoot, 'desktop-settings.json');
    await fs.writeFile(settingsFile, 'saved');

    const result = await handlerFor('write-file')(null, settingsFile, data);

    expect(result).toEqual({
      success: false,
      error: 'Only text can be written',
    });
    await expect(fs.readFile(settingsFile, 'utf-8')).resolves.toBe('saved');
  });

  it.each(['backupDirectory', 'defaultSaveDirectory', 'dataDirectory'])(
    'gives no access to a folder named by the %s setting',
    async (key) => {
      const localStorage = new LocalStorageService({ dataPath: dataRoot });
      await localStorage.initialize();
      const settings = new SettingsService({ localStorage });
      await settings.initialize();
      setupHandlers(userDataPath, { getSettingsService: () => settings });
      const file = path.join(outsideRoot, 'secret.txt');
      await fs.writeFile(file, 'outside');

      await handlerFor('settings:set')(null, { [key]: outsideRoot });

      const refused = { success: false, error: 'Path outside sandbox root' };
      expect(await handlerFor('read-file')(null, file)).toEqual(refused);
      expect(await handlerFor('write-file')(null, file, 'x')).toEqual(refused);
      await localStorage.cleanup();
    },
  );

  it('has no backup calls left, and hands page data to the export', async () => {
    const exportData = jest.fn(async () => ({ status: 'cancelled' as const }));
    setupHandlers(userDataPath, { exportData });

    expect(handlers.has('create-backup')).toBe(false);
    expect(handlers.has('restore-backup')).toBe(false);
    mockFromWebContents.mockReturnValue(null);
    await expect(
      handlerFor('export-data')({ sender: {} }, '{}'),
    ).resolves.toEqual({
      status: 'cancelled',
    });
    expect(exportData).toHaveBeenCalledWith('{}', null);
  });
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
    setupHandlers('unused', { setPageCommands });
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
    setupHandlers('unused', {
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

describe('desktop window messages from the page', () => {
  const double = () => ({
    close: jest.fn(),
    isMaximized: jest.fn(() => false),
    maximize: jest.fn(),
    minimize: jest.fn(),
  });

  it('act on the window that sent them', async () => {
    jest.clearAllMocks();
    jest.spyOn(console, 'log').mockImplementation(() => undefined);
    const windows = new Map([
      ['first', double()],
      ['second', double()],
    ]);
    mockFromWebContents.mockImplementation((sender: string) =>
      windows.get(sender),
    );
    setupHandlers('unused');
    const from = { sender: 'second' };
    const second = windows.get('second');

    await handlerFor('minimize-window')(from);
    await handlerFor('maximize-window')(from);
    await handlerFor('close-window')(from);
    await handlerFor('save-file')(from, 'a.json', []);
    await handlerFor('open-file')(from, []);
    await handlerFor('select-directory')(from);

    expect(second?.minimize).toHaveBeenCalled();
    expect(second?.maximize).toHaveBeenCalled();
    expect(second?.close).toHaveBeenCalled();
    expect(mockShowSaveDialog.mock.calls[0][0]).toBe(second);
    expect(mockShowOpenDialog.mock.calls.map(([owner]) => owner)).toEqual([
      second,
      second,
    ]);
    expect(windows.get('first')?.minimize).not.toHaveBeenCalled();
    expect(windows.get('first')?.close).not.toHaveBeenCalled();
  });
});
