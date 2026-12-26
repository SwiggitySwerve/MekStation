import { LocalStorageService } from '../services/local/LocalStorageService';
import { RecentFilesService } from '../services/local/RecentFilesService';
import { SettingsService } from '../services/local/SettingsService';
import { finishEmbeddedServer } from './main.server';

interface ICleanupServicesContext {
  readonly localStorage: LocalStorageService | null;
  readonly recentFilesService: RecentFilesService | null;
  readonly settingsService: SettingsService | null;
}

export async function cleanupServices({
  localStorage,
  recentFilesService,
  settingsService,
}: ICleanupServicesContext): Promise<void> {
  console.log('Cleaning up application...');

  try {
    await recentFilesService?.cleanup();
    await settingsService?.cleanup();
    await localStorage?.cleanup();

    console.log('Cleanup completed');
  } catch (error) {
    console.error('Cleanup failed:', error);
  } finally {
    await finishEmbeddedServer();
  }
}
