import { BackupService } from '../../services/local/BackupService';
import { createBackup } from '../main.actions';

jest.mock('electron', () => ({ dialog: { showErrorBox: jest.fn() } }));
jest.mock('electron-updater', () => ({ autoUpdater: {} }));
jest.mock('../../services/local/BackupService');

describe('desktop create-backup action', () => {
  let service: BackupService;
  let create: jest.MockedFunction<BackupService['createBackup']>;
  let log: jest.SpyInstance;
  let errorLog: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new BackupService({});
    create = jest.mocked(service.createBackup);
    log = jest.spyOn(console, 'log').mockImplementation(() => undefined);
    errorLog = jest.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it.each([
    'Service not initialized',
    'Backup already in progress',
    'No files to backup',
  ])('reports failure when the service returns error %p', async (error) => {
    create.mockResolvedValue({ success: false, error });

    await expect(createBackup(service)).resolves.toBe(false);

    expect(create).toHaveBeenCalledTimes(1);
    expect(log).not.toHaveBeenCalledWith('Backup created:', expect.anything());
    expect(errorLog).toHaveBeenCalledWith('Backup creation failed:', error);
  });

  it('reports success with the created backup path', async () => {
    create.mockResolvedValue({ success: true, data: 'backups/b1.tar.gz' });

    await expect(createBackup(service)).resolves.toBe(true);

    expect(log).toHaveBeenCalledWith('Backup created:', 'backups/b1.tar.gz');
    expect(errorLog).not.toHaveBeenCalled();
  });

  it('reports failure when the service is unavailable', async () => {
    await expect(createBackup(null)).resolves.toBe(false);
  });

  it('reports failure when the service throws', async () => {
    create.mockRejectedValue(new Error('disk gone'));

    await expect(createBackup(service)).resolves.toBe(false);

    expect(log).not.toHaveBeenCalledWith('Backup created:', expect.anything());
  });
});
