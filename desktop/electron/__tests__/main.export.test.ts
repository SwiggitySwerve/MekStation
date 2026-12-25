import * as fs from 'fs/promises';
import { DatabaseSync } from 'node:sqlite';
import * as os from 'os';
import * as path from 'path';

const mockShowSaveDialog = jest.fn();
jest.mock('electron', () => ({
  BrowserWindow: jest.fn(),
  dialog: { showSaveDialog: mockShowSaveDialog },
}));

import { DEFAULT_DESKTOP_SETTINGS } from '../../types/BaseTypes';
import { exportData } from '../main.export';

describe('desktop data export', () => {
  let root: string;
  let destination: string;
  const ownerWindow = {} as never;

  const run = (overrides: object = {}) =>
    exportData({
      appVersion: '1.0.0',
      browserDataFile: path.join(root, 'page.json'),
      databases: {
        main: path.join(root, 'userData', 'data', 'mekstation.db'),
        matches: path.join(root, 'userData', 'data', 'matches.db'),
        olderMatches: [],
      },
      ownerWindow,
      settings: DEFAULT_DESKTOP_SETTINGS,
      userDataPath: path.join(root, 'userData'),
      ...overrides,
    });

  beforeEach(async () => {
    jest.clearAllMocks();
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'mekstation-export-'));
    destination = path.join(root, 'picked.zip');
    await fs.mkdir(path.join(root, 'userData', 'data'), { recursive: true });
    await fs.writeFile(path.join(root, 'page.json'), '{}');
    const db = new DatabaseSync(
      path.join(root, 'userData', 'data', 'mekstation.db'),
    );
    db.exec('CREATE TABLE custom_units (id TEXT)');
    db.close();
  });

  afterEach(() => fs.rm(root, { recursive: true, force: true }));

  it('saves to the file picked in the system dialog', async () => {
    mockShowSaveDialog.mockResolvedValue({
      canceled: false,
      filePath: destination,
    });
    await expect(run()).resolves.toMatchObject({
      status: 'saved',
      filePath: destination,
    });
    expect(mockShowSaveDialog).toHaveBeenCalledWith(
      ownerWindow,
      expect.objectContaining({
        title: 'Export Data',
        defaultPath: expect.stringMatching(
          /^mekstation-export-\d{4}-\d\d-\d\d\.zip$/,
        ),
      }),
    );
    await expect(fs.stat(destination)).resolves.toBeDefined();
  });

  it('writes nothing when the dialog is cancelled', async () => {
    mockShowSaveDialog.mockResolvedValue({ canceled: true, filePath: '' });
    await expect(run()).resolves.toEqual({ status: 'cancelled' });
    expect((await fs.readdir(root)).sort()).toEqual(['page.json', 'userData']);
  });

  it('reports a destination it cannot write to', async () => {
    mockShowSaveDialog.mockResolvedValue({
      canceled: false,
      filePath: path.join(root, 'missing', 'picked.zip'),
    });
    await expect(run()).resolves.toEqual({
      status: 'failed',
      error: 'MekStation cannot write there. Choose another folder.',
    });
  });

  it.each([
    ['the server is not running', { databases: null }, /still starting/],
    ['the page sent no data', { browserDataFile: null }, /page data/],
  ])('refuses before asking where to save when %s', async (_l, bad, error) => {
    await expect(run(bad)).resolves.toEqual({
      status: 'failed',
      error: expect.stringMatching(error),
    });
    expect(mockShowSaveDialog).not.toHaveBeenCalled();
  });

  it('runs one export at a time', async () => {
    let pick!: (value: object) => void;
    mockShowSaveDialog.mockReturnValue(new Promise((r) => (pick = r)));
    const first = run();
    await expect(run()).resolves.toEqual({
      status: 'failed',
      error: 'An export is already running.',
    });
    pick({ canceled: true, filePath: '' });
    await first;
    mockShowSaveDialog.mockResolvedValue({ canceled: true, filePath: '' });
    await expect(run()).resolves.toEqual({ status: 'cancelled' });
  });
});
