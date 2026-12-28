import * as path from 'path';

export interface IDesktopAppConfig {
  readonly developmentMode: boolean;
  readonly enableAutoUpdater: boolean;
  readonly enableSystemTray: boolean;
  readonly updateCheckIntervalMs: number;
  readonly windowBounds: {
    height: number;
    minHeight: number;
    minWidth: number;
    width: number;
  };
}

export interface IUpdateAvailableInfo {
  readonly version: string;
}

// A Node timer set past 2147483647 ms runs every millisecond instead.
const MAX_INTERVAL_MINUTES = Math.floor(2_147_483_647 / 60_000);

export function createDesktopAppConfig(): IDesktopAppConfig {
  const envIntervalMinutes = Number.parseInt(
    process.env.MEKSTATION_UPDATE_INTERVAL_MINUTES ?? '',
    10,
  );
  const isValidInterval =
    envIntervalMinutes > 0 && envIntervalMinutes <= MAX_INTERVAL_MINUTES;

  return {
    enableAutoUpdater: !process.env.NODE_ENV?.includes('dev'),
    enableSystemTray: true,
    updateCheckIntervalMs:
      (isValidInterval ? envIntervalMinutes : 60) * 60 * 1000,
    windowBounds: {
      width: 1400,
      height: 900,
      minWidth: 1024,
      minHeight: 768,
    },
    developmentMode: process.env.NODE_ENV === 'development',
  };
}

export function getAppIcon(baseDir: string): string {
  const iconName =
    process.platform === 'win32'
      ? 'icon.ico'
      : process.platform === 'darwin'
        ? 'icon.icns'
        : 'icon.png';
  // Compiled main lives in <app>/dist/electron; assets live in <app>/assets.
  return path.join(baseDir, '../../assets/icons', iconName);
}

export function getTrayIcon(baseDir: string): string {
  const iconName = process.platform === 'win32' ? 'tray.ico' : 'tray.png';
  return path.join(baseDir, '../../assets/icons', iconName);
}
