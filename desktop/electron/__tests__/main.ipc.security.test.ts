const mockIpcHandle = jest.fn();
const mockFromWebContents = jest.fn();

jest.mock('electron', () => ({
  BrowserWindow: { fromWebContents: mockFromWebContents },
  ipcMain: {
    handle: mockIpcHandle,
  },
}));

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
    ...overrides,
  });
}

function handlerFor(channel: string): Handler {
  const handler = handlers.get(channel);
  if (!handler) throw new Error(`Missing IPC handler ${channel}`);
  return handler;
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

  it('hands page data to the export', async () => {
    const exportData = jest.fn(async () => ({ status: 'cancelled' as const }));
    setupHandlers({ exportData });
    mockFromWebContents.mockReturnValue(null);

    await expect(
      handlerFor('export-data')({ sender: {} }, '{}'),
    ).resolves.toEqual({ status: 'cancelled' });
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
