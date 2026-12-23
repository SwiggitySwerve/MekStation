import * as path from 'path';

import { LocalStorageService } from '../services/local/LocalStorageService';
import { RecentFilesService } from '../services/local/RecentFilesService';
import { SettingsService } from '../services/local/SettingsService';
import { IDesktopSettings } from '../types/BaseTypes';

interface IInitializeServicesContext {
  readonly onRecentFilesUpdate: () => void;
  readonly onSettingsChange: (event: {
    key: keyof IDesktopSettings;
    oldValue: unknown;
    newValue: unknown;
  }) => void;
  readonly userDataPath: string;
}

interface IDesktopServices {
  readonly localStorage: LocalStorageService;
  readonly recentFilesService: RecentFilesService;
  readonly settingsService: SettingsService;
}

export async function initializeDesktopServices({
  onRecentFilesUpdate,
  onSettingsChange,
  userDataPath,
}: IInitializeServicesContext): Promise<IDesktopServices> {
  console.log('Initializing services...');

  const localStorage = new LocalStorageService({
    dataPath: path.join(userDataPath, 'data'),
    enableCompression: true,
    maxFileSize: 10 * 1024 * 1024,
  });
  await localStorage.initialize();

  const settingsService = new SettingsService({ localStorage });
  await settingsService.initialize();
  settingsService.on('change', onSettingsChange);

  const recentFilesService = new RecentFilesService({
    localStorage,
    maxRecentFiles: settingsService.get('maxRecentFiles'),
  });
  await recentFilesService.initialize();
  recentFilesService.on('update', onRecentFilesUpdate);

  console.log('Services initialized successfully');

  return {
    localStorage,
    recentFilesService,
    settingsService,
  };
}
