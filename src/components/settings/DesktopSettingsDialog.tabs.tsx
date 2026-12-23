import React from 'react';

import { Button } from '@/components/ui';

import type { IDesktopSettings, UpdateChannel } from './useElectron';
import type { IElectronAPI } from './useElectron';

export interface TabContentProps {
  localSettings: IDesktopSettings;
  updateLocalSetting: <K extends keyof IDesktopSettings>(
    key: K,
    value: IDesktopSettings[K],
  ) => void;
  handleSelectDirectory: (
    key: 'defaultSaveDirectory' | 'dataDirectory',
  ) => Promise<void>;
  handleReset: () => Promise<void>;
  api: IElectronAPI | null;
}

export function GeneralTab({
  localSettings,
  updateLocalSetting,
  handleSelectDirectory,
}: TabContentProps): React.ReactElement {
  return (
    <div className="space-y-4">
      <h3 className="text-text-theme-primary mb-4 text-lg font-semibold">
        General Settings
      </h3>

      <div className="space-y-3">
        <h4 className="text-text-theme-secondary text-sm font-medium">
          Startup
        </h4>

        <label className="flex cursor-pointer items-center gap-3">
          <input
            type="checkbox"
            checked={localSettings.launchAtLogin}
            onChange={(e) =>
              updateLocalSetting('launchAtLogin', e.target.checked)
            }
            className="border-border-theme bg-surface-raised text-accent focus:ring-accent h-4 w-4 rounded"
          />
          <span className="text-text-theme-secondary text-sm">
            Launch at login
          </span>
        </label>

        <label className="flex cursor-pointer items-center gap-3">
          <input
            type="checkbox"
            checked={localSettings.startMinimized}
            onChange={(e) =>
              updateLocalSetting('startMinimized', e.target.checked)
            }
            className="border-border-theme bg-surface-raised text-accent focus:ring-accent h-4 w-4 rounded"
          />
          <span className="text-text-theme-secondary text-sm">
            Start minimized to system tray
          </span>
        </label>

        <label className="flex cursor-pointer items-center gap-3">
          <input
            type="checkbox"
            checked={localSettings.reopenLastUnit}
            onChange={(e) =>
              updateLocalSetting('reopenLastUnit', e.target.checked)
            }
            className="border-border-theme bg-surface-raised text-accent focus:ring-accent h-4 w-4 rounded"
          />
          <span className="text-text-theme-secondary text-sm">
            Reopen last unit on startup
          </span>
        </label>
      </div>

      <div className="border-border-theme-subtle space-y-3 border-t pt-4">
        <h4 className="text-text-theme-secondary text-sm font-medium">
          Window
        </h4>

        <label className="flex cursor-pointer items-center gap-3">
          <input
            type="checkbox"
            checked={localSettings.rememberWindowState}
            onChange={(e) =>
              updateLocalSetting('rememberWindowState', e.target.checked)
            }
            className="border-border-theme bg-surface-raised text-accent focus:ring-accent h-4 w-4 rounded"
          />
          <span className="text-text-theme-secondary text-sm">
            Remember window position and size
          </span>
        </label>
      </div>

      <div className="border-border-theme-subtle space-y-2 border-t pt-4">
        <h4 className="text-text-theme-secondary text-sm font-medium">
          Default Save Directory
        </h4>
        <div className="flex gap-2">
          <input
            type="text"
            value={localSettings.defaultSaveDirectory}
            onChange={(e) =>
              updateLocalSetting('defaultSaveDirectory', e.target.value)
            }
            placeholder="Default save location"
            className="bg-surface-raised border-border-theme placeholder-text-theme-secondary text-text-theme-primary flex-1 rounded border px-3 py-2 text-sm"
          />
          <Button
            variant="secondary"
            size="sm"
            onClick={() => handleSelectDirectory('defaultSaveDirectory')}
          >
            Browse
          </Button>
        </div>
        <p className="text-text-theme-secondary text-xs">
          Leave empty to use system default
        </p>
      </div>
    </div>
  );
}

export function UpdatesTab({
  localSettings,
  updateLocalSetting,
  api,
}: TabContentProps): React.ReactElement {
  return (
    <div className="space-y-4">
      <h3 className="text-text-theme-primary mb-4 text-lg font-semibold">
        Update Settings
      </h3>

      <label className="flex cursor-pointer items-center gap-3">
        <input
          type="checkbox"
          checked={localSettings.checkForUpdatesAutomatically}
          onChange={(e) =>
            updateLocalSetting('checkForUpdatesAutomatically', e.target.checked)
          }
          className="border-border-theme bg-surface-raised text-accent focus:ring-accent h-4 w-4 rounded"
        />
        <span className="text-text-theme-secondary text-sm">
          Check for updates automatically
        </span>
      </label>

      <div className="space-y-2">
        <label className="text-text-theme-secondary text-sm font-medium">
          Update Channel
        </label>
        <select
          value={localSettings.updateChannel}
          onChange={(e) =>
            updateLocalSetting('updateChannel', e.target.value as UpdateChannel)
          }
          className="bg-surface-raised border-border-theme text-text-theme-primary w-40 rounded border px-3 py-2 text-sm"
        >
          <option value="stable">Stable</option>
          <option value="beta">Beta</option>
        </select>
        <p className="text-text-theme-secondary text-xs">
          Beta channel receives updates earlier but may be less stable
        </p>
      </div>

      <div className="border-border-theme-subtle border-t pt-4">
        <Button
          variant="secondary"
          onClick={async () => {
            if (api) {
              await api.serviceCall('checkForUpdates');
            }
          }}
        >
          Check for Updates Now
        </Button>
      </div>
    </div>
  );
}

export { AdvancedTab } from './DesktopSettingsDialog.advanced';
export { DataTab } from './DesktopSettingsDialog.data';
