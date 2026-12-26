/**
 * Menu Manager for MekStation Desktop App
 *
 * Manages the native application menu bar with standard menus,
 * keyboard shortcuts, and dynamic content like recent files.
 *
 * Features:
 * - Platform-aware menu construction (macOS vs Windows/Linux)
 * - Standard keyboard shortcuts (Cmd/Ctrl based on platform)
 * - Dynamic recent files submenu
 * - Page commands enabled only while the page can run them
 * - IPC communication with renderer for menu commands
 */

import { Menu, app } from 'electron';

import {
  IRecentFile,
  MenuCommand,
  PAGE_MENU_COMMANDS,
  PageMenuCommand,
} from '../types/BaseTypes';

/**
 * Menu manager configuration
 */
interface IMenuManagerConfig {
  readonly developmentMode: boolean;
  readonly onMenuCommand: (command: MenuCommand) => void;
  readonly onOpenRecent: (fileId: string) => void;
}

/**
 * MenuManager handles native application menu construction and updates
 */
export class MenuManager {
  private readonly config: IMenuManagerConfig;
  private recentFiles: readonly IRecentFile[] = [];
  private pageCommands: ReadonlySet<PageMenuCommand> = new Set();
  private developerTools = false;
  private menu: Menu | null = null;

  constructor(config: IMenuManagerConfig) {
    this.config = config;
  }

  /**
   * Initialize the menu manager and set the application menu
   */
  initialize(): void {
    console.log('🍔 Initializing MenuManager...');
    this.buildMenu();
    console.log('✅ MenuManager initialized');
  }

  /**
   * Update the recent files list and rebuild the menu
   */
  updateRecentFiles(files: readonly IRecentFile[]): void {
    this.recentFiles = files;
    this.buildMenu();
  }

  /**
   * Show or hide Toggle Developer Tools outside development mode, as the
   * setting says, and rebuild the menu
   */
  setDeveloperTools(enabled: boolean): void {
    this.developerTools = enabled;
    this.buildMenu();
  }

  /**
   * Enable exactly the page commands the page can run now. Changes the live
   * items: a rebuild would close a menu the user has open.
   */
  setPageCommands(commands: readonly PageMenuCommand[]): void {
    this.pageCommands = new Set(commands);
    for (const command of PAGE_MENU_COMMANDS) {
      const item = this.menu?.getMenuItemById(command);
      if (item) item.enabled = this.pageCommands.has(command);
    }
  }

  /** A menu item the page carries out. */
  private pageItem(
    label: string,
    command: PageMenuCommand,
    accelerator: string,
  ): Electron.MenuItemConstructorOptions {
    return {
      id: command,
      label,
      accelerator,
      enabled: this.pageCommands.has(command),
      click: () => this.sendCommand(command),
    };
  }

  /**
   * Build and set the application menu
   */
  private buildMenu(): void {
    const template = this.createMenuTemplate();
    this.menu = Menu.buildFromTemplate(template);
    Menu.setApplicationMenu(this.menu);
  }

  /**
   * Create the menu template
   */
  private createMenuTemplate(): Electron.MenuItemConstructorOptions[] {
    const isMac = process.platform === 'darwin';
    const modifier = isMac ? 'Cmd' : 'Ctrl';

    const template: Electron.MenuItemConstructorOptions[] = [];

    // macOS app menu
    if (isMac) {
      template.push(this.createMacAppMenu());
    }

    // File menu
    template.push(this.createFileMenu(modifier, isMac));

    // Edit menu
    template.push(this.createEditMenu(modifier));

    // View menu
    template.push(this.createViewMenu(modifier));

    // Window menu (macOS standard)
    if (isMac) {
      template.push(this.createWindowMenu());
    }

    // Help menu
    template.push(this.createHelpMenu(isMac));

    return template;
  }

  /**
   * Create macOS app menu
   */
  private createMacAppMenu(): Electron.MenuItemConstructorOptions {
    return {
      label: app.name,
      submenu: [
        { role: 'about' },
        { type: 'separator' },
        {
          label: 'Preferences...',
          accelerator: 'Cmd+,',
          click: () => this.sendCommand('file:preferences'),
        },
        { type: 'separator' },
        { role: 'services' },
        { type: 'separator' },
        { role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        { role: 'quit' },
      ],
    };
  }

  /**
   * Create File menu
   */
  private createFileMenu(
    modifier: string,
    isMac: boolean,
  ): Electron.MenuItemConstructorOptions {
    const recentFilesSubmenu = this.createRecentFilesSubmenu();

    const submenu: Electron.MenuItemConstructorOptions[] = [
      this.pageItem('New Unit...', 'file:new', `${modifier}+N`),
      {
        label: 'New Window',
        accelerator: `${modifier}+Shift+N`,
        click: () => this.sendCommand('window:new'),
      },
      this.pageItem('Open...', 'file:open', `${modifier}+O`),
      {
        label: 'Open Recent',
        submenu: recentFilesSubmenu,
      },
      { type: 'separator' },
      this.pageItem('Save...', 'file:save', `${modifier}+S`),
      { type: 'separator' },
      this.pageItem('Import...', 'file:import', `${modifier}+I`),
      this.pageItem('Export...', 'file:export', `${modifier}+E`),
      { type: 'separator' },
      this.pageItem('Print...', 'file:print', `${modifier}+P`),
    ];

    // On Windows/Linux, add preferences and quit to File menu
    if (!isMac) {
      submenu.push(
        { type: 'separator' },
        {
          label: 'Preferences',
          accelerator: `${modifier}+,`,
          click: () => this.sendCommand('file:preferences'),
        },
        { type: 'separator' },
        {
          label: 'Quit',
          accelerator: `${modifier}+Q`,
          click: () => this.sendCommand('file:quit'),
        },
      );
    }

    return {
      label: 'File',
      submenu,
    };
  }

  /**
   * Create recent files submenu
   */
  private createRecentFilesSubmenu(): Electron.MenuItemConstructorOptions[] {
    if (this.recentFiles.length === 0) {
      return [
        {
          label: 'No Recent Files',
          enabled: false,
        },
      ];
    }

    const items: Electron.MenuItemConstructorOptions[] = this.recentFiles.map(
      (file, index) => {
        // Format: "1. Atlas AS7-D (100t) - BattleMech"
        const accelerator = index < 9 ? `CmdOrCtrl+${index + 1}` : undefined;
        const tonnageStr = file.tonnage ? ` (${file.tonnage}t)` : '';
        const label = `${file.name}${file.variant ? ` ${file.variant}` : ''}${tonnageStr}`;

        return {
          label,
          accelerator,
          click: () => this.config.onOpenRecent(file.id),
        };
      },
    );

    items.push(
      { type: 'separator' },
      {
        label: 'Clear Recent',
        click: () => this.sendCommand('file:clear-recent'),
      },
    );

    return items;
  }

  /**
   * Create Edit menu
   */
  private createEditMenu(
    modifier: string,
  ): Electron.MenuItemConstructorOptions {
    return {
      label: 'Edit',
      submenu: [
        // The page handles these keys itself, so that a text field keeps its
        // own undo. The menu only shows them.
        {
          ...this.pageItem('Undo', 'edit:undo', `${modifier}+Z`),
          registerAccelerator: false,
        },
        {
          ...this.pageItem(
            'Redo',
            'edit:redo',
            process.platform === 'darwin' ? 'Cmd+Shift+Z' : 'Ctrl+Y',
          ),
          registerAccelerator: false,
        },
        { type: 'separator' },
        {
          label: 'Cut',
          accelerator: `${modifier}+X`,
          role: 'cut',
        },
        {
          label: 'Copy',
          accelerator: `${modifier}+C`,
          role: 'copy',
        },
        {
          label: 'Paste',
          accelerator: `${modifier}+V`,
          role: 'paste',
        },
        { type: 'separator' },
        {
          label: 'Select All',
          accelerator: `${modifier}+A`,
          role: 'selectAll',
        },
        { type: 'separator' },
        this.pageItem('Duplicate Unit', 'edit:duplicate-unit', `${modifier}+D`),
      ],
    };
  }

  /**
   * Create View menu
   */
  private createViewMenu(
    modifier: string,
  ): Electron.MenuItemConstructorOptions {
    const submenu: Electron.MenuItemConstructorOptions[] = [
      {
        label: 'Zoom In',
        accelerator: `${modifier}+=`,
        role: 'zoomIn',
      },
      {
        label: 'Zoom Out',
        accelerator: `${modifier}+-`,
        role: 'zoomOut',
      },
      {
        label: 'Reset Zoom',
        accelerator: `${modifier}+0`,
        role: 'resetZoom',
      },
      { type: 'separator' },
      {
        label: 'Toggle Fullscreen',
        accelerator: process.platform === 'darwin' ? 'Ctrl+Cmd+F' : 'F11',
        click: () => this.sendCommand('view:fullscreen'),
      },
    ];

    // Developer tools in development mode or if enabled
    if (this.config.developmentMode || this.developerTools) {
      submenu.push(
        { type: 'separator' },
        {
          label: 'Toggle Developer Tools',
          accelerator:
            process.platform === 'darwin' ? 'Alt+Cmd+I' : 'Ctrl+Shift+I',
          click: () => this.sendCommand('view:dev-tools'),
        },
      );
    }
    if (this.config.developmentMode) {
      submenu.push({ role: 'reload' }, { role: 'forceReload' });
    }

    return {
      label: 'View',
      submenu,
    };
  }

  /**
   * Create Window menu (macOS)
   */
  private createWindowMenu(): Electron.MenuItemConstructorOptions {
    return {
      label: 'Window',
      submenu: [
        { role: 'minimize' },
        { role: 'zoom' },
        { type: 'separator' },
        { role: 'front' },
        { type: 'separator' },
        { role: 'window' },
      ],
    };
  }

  /**
   * Create Help menu
   */
  private createHelpMenu(isMac: boolean): Electron.MenuItemConstructorOptions {
    const submenu: Electron.MenuItemConstructorOptions[] = [
      {
        label: 'Documentation',
        click: () => this.sendCommand('help:documentation'),
      },
      {
        label: 'Report Issue...',
        click: () => this.sendCommand('help:report-issue'),
      },
      { type: 'separator' },
      {
        label: 'Check for Updates...',
        click: () => this.sendCommand('help:check-updates'),
      },
    ];

    // On Windows/Linux, add About to Help menu
    if (!isMac) {
      submenu.push(
        { type: 'separator' },
        {
          label: 'About MekStation',
          click: () => this.sendCommand('help:about'),
        },
      );
    }

    return {
      label: 'Help',
      submenu,
    };
  }

  /**
   * Send a menu command
   */
  private sendCommand(command: MenuCommand): void {
    this.config.onMenuCommand(command);
  }
}
