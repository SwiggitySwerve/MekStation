import { app, Menu } from 'electron';

import { IRecentFile, MenuCommand } from '../types/BaseTypes';

interface ITrayMenuContext {
  readonly checkForUpdates: () => Promise<void>;
  readonly handleOpenRecent: (fileId: string) => void;
  readonly onMenuCommand: (command: MenuCommand) => void;
  readonly recentFiles: readonly IRecentFile[];
  readonly showMainWindow: () => void;
}

export function buildTrayMenu({
  checkForUpdates,
  handleOpenRecent,
  onMenuCommand,
  recentFiles,
  showMainWindow,
}: ITrayMenuContext): Menu {
  const recentFilesSubmenu: Electron.MenuItemConstructorOptions[] =
    recentFiles.length > 0
      ? [
          ...recentFiles.slice(0, 5).map((file) => ({
            label: `${file.name}${file.variant ? ` ${file.variant}` : ''}`,
            click: () => {
              showMainWindow();
              handleOpenRecent(file.id);
            },
          })),
          { type: 'separator' as const },
          {
            label: 'More...',
            click: showMainWindow,
          },
        ]
      : [{ label: 'No Recent Files', enabled: false }];

  return Menu.buildFromTemplate([
    {
      label: 'Show MekStation',
      click: showMainWindow,
    },
    {
      label: 'New Window',
      click: () => onMenuCommand('window:new'),
    },
    { type: 'separator' },
    {
      label: 'Recent Files',
      submenu: recentFilesSubmenu,
    },
    { type: 'separator' },
    {
      label: 'New Unit',
      click: () => {
        showMainWindow();
        onMenuCommand('file:new');
      },
    },
    {
      label: 'Import Unit',
      click: () => {
        showMainWindow();
        onMenuCommand('file:import');
      },
    },
    { type: 'separator' },
    {
      label: 'Preferences',
      click: () => {
        showMainWindow();
        onMenuCommand('file:preferences');
      },
    },
    { type: 'separator' },
    {
      label: 'Check for Updates',
      click: () => {
        void checkForUpdates();
      },
    },
    { type: 'separator' },
    {
      label: 'Quit',
      click: () => {
        app.quit();
      },
    },
  ]);
}
