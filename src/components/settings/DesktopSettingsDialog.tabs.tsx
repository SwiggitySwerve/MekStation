import React from 'react';

import { Button, Checkbox, Input, Select } from '@/components/ui';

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

        <Checkbox
          label="Launch at login"
          checked={localSettings.launchAtLogin}
          onChange={(checked) => updateLocalSetting('launchAtLogin', checked)}
        />
        <Checkbox
          label="Start minimized to system tray"
          checked={localSettings.startMinimized}
          onChange={(checked) => updateLocalSetting('startMinimized', checked)}
        />
        <Checkbox
          label="Reopen last unit on startup"
          checked={localSettings.reopenLastUnit}
          onChange={(checked) => updateLocalSetting('reopenLastUnit', checked)}
        />
      </div>

      <div className="border-border-theme-subtle space-y-3 border-t pt-4">
        <h4 className="text-text-theme-secondary text-sm font-medium">
          Window
        </h4>

        <Checkbox
          label="Remember window position and size"
          checked={localSettings.rememberWindowState}
          onChange={(checked) =>
            updateLocalSetting('rememberWindowState', checked)
          }
        />
      </div>

      <div className="border-border-theme-subtle flex items-end gap-2 border-t pt-4">
        <Input
          label="Default Save Directory"
          description="Leave empty to use system default"
          value={localSettings.defaultSaveDirectory}
          onChange={(e) =>
            updateLocalSetting('defaultSaveDirectory', e.target.value)
          }
          placeholder="Default save location"
        />
        <Button
          variant="secondary"
          size="sm"
          className="shrink-0"
          onClick={() => handleSelectDirectory('defaultSaveDirectory')}
        >
          Browse
        </Button>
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

      <Checkbox
        label="Check for updates automatically"
        checked={localSettings.checkForUpdatesAutomatically}
        onChange={(checked) =>
          updateLocalSetting('checkForUpdatesAutomatically', checked)
        }
      />

      <Select
        label="Update Channel"
        description="Beta channel receives updates earlier but may be less stable"
        value={localSettings.updateChannel}
        onChange={(e) =>
          updateLocalSetting('updateChannel', e.target.value as UpdateChannel)
        }
        options={[
          { value: 'stable', label: 'Stable' },
          { value: 'beta', label: 'Beta' },
        ]}
      />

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
