/**
 * MekStation - Electron Main Process
 *
 * This is the main Electron process that creates and manages the desktop
 * application window, handles system integration, and provides native
 * desktop features for the self-hosted MekStation.
 *
 * Features:
 * - Native desktop application experience
 * - Auto-updater for seamless updates
 * - System tray integration
 * - Local file storage and data export
 * - Cross-platform compatibility (Windows, Mac, Linux)
 * - Native application menus with keyboard shortcuts
 * - Desktop settings and preferences
 * - Recent files tracking
 */

import { app, Tray, protocol, session, shell } from 'electron';

import { LocalStorageService } from '../services/local/LocalStorageService';
import { PageDataFile } from '../services/local/pageDataFile';
import { RecentFilesService } from '../services/local/RecentFilesService';
import { SettingsService } from '../services/local/SettingsService';
import {
  DEFAULT_DESKTOP_SETTINGS,
  IDesktopSettings,
  MenuCommand,
  Result,
} from '../types/BaseTypes';
import {
  notifyUpdateAvailable as notifyUpdateAvailableAction,
  notifyUpdateError as notifyUpdateErrorAction,
  notifyUpdateReady as notifyUpdateReadyAction,
  resetProgressBar as resetProgressBarAction,
  updateDownloadProgress as updateDownloadProgressAction,
} from './main.actions';
import {
  applyStartupSettings,
  handleMenuCommand,
  handleSettingsChange,
  showAboutDialog,
} from './main.behavior';
import { cleanupServices } from './main.cleanup';
import {
  createDesktopAppConfig,
  getAppIcon,
  getTrayIcon,
  IDesktopAppConfig,
  IUpdateAvailableInfo,
} from './main.config';
import { exportData, serverHiddenMatches } from './main.export';
import { DataImport, resumeImport, serverVersionRefusal } from './main.import';
import { setupIpcHandlers } from './main.ipc';
import { registerAppEvents } from './main.lifecycle';
import { installMiniatures } from './main.miniatures';
import { serverDatabases } from './main.server';
import { initializeDesktopServices } from './main.services';
import { buildTrayMenu } from './main.tray';
import {
  checkForUpdates,
  initializeAutoUpdater as initializeAutoUpdaterEvents,
  isAutoUpdateSupported,
  RELEASES_PAGE_URL,
} from './main.updater';
import {
  createMainWindow,
  openAppWindow,
  PACKAGED_APP_ORIGIN,
} from './main.window';
import { AppWindows } from './main.windows';
import { MenuManager } from './MenuManager';

class MekStationApp {
  private readonly windows = new AppWindows((commands) =>
    this.menuManager?.setPageCommands(commands),
  );
  private tray: Tray | null = null;
  private localStorage: LocalStorageService | null = null;
  private settingsService: SettingsService | null = null;
  private recentFilesService: RecentFilesService | null = null;
  private menuManager: MenuManager | null = null;

  private readonly config: IDesktopAppConfig = createDesktopAppConfig();

  private readonly pageData: PageDataFile;
  private readonly userDataPath: string;
  private readonly appPath: string;

  constructor() {
    this.userDataPath = app.getPath('userData');
    this.pageData = new PageDataFile(this.userDataPath);
    this.appPath = app.getAppPath();

    this.initializeApp();
  }

  private async initializeApp(): Promise<void> {
    console.log('🚀 Initializing MekStation Desktop App...');

    this.registerAppEvents();

    this.setupProtocolHandlers();

    await app.whenReady();

    // Before anything opens the data: a confirmed import moves its files.
    if (
      app.hasSingleInstanceLock() &&
      !(await resumeImport(this.userDataPath))
    ) {
      app.quit();
      return;
    }

    await this.pageData.clear();

    await this.initializeServices();

    // The updater follows the saved settings.
    if (this.config.enableAutoUpdater) {
      this.initializeAutoUpdater();
    }

    if (app.isPackaged && !this.config.developmentMode)
      installMiniatures(PACKAGED_APP_ORIGIN, this.userDataPath);
    this.initializeMenuManager();

    await this.createMainWindow();

    if (this.config.enableSystemTray) {
      this.createSystemTray();
    }

    this.setupIpcHandlers();

    await this.applyStartupSettings();

    console.log('✅ MekStation Desktop App initialized successfully');
  }

  private registerAppEvents(): void {
    registerAppEvents({
      cleanup: () => this.cleanup(),
      createMainWindow: () => this.createMainWindow(),
      getMainWindow: () => this.windows.main,
    });
  }

  private setupProtocolHandlers(): void {
    // Register mekstation:// protocol for deep linking
    protocol.registerSchemesAsPrivileged([
      {
        scheme: 'mekstation',
        privileges: {
          standard: true,
          secure: true,
          allowServiceWorkers: true,
          supportFetchAPI: true,
        },
      },
    ]);

    app.whenReady().then(() => {
      protocol.registerStringProtocol('mekstation', (request, callback) => {
        // Handle mekstation:// URLs
        const url = request.url.substr('mekstation://'.length);
        this.handleDeepLink(url);
        callback('');
      });
    });
  }

  private initializeAutoUpdater(): void {
    initializeAutoUpdaterEvents({
      getSettings: () => this.getSettings(),
      notifyUpdateAvailable: (info) => this.notifyUpdateAvailable(info),
      notifyUpdateReady: () => this.notifyUpdateReady(),
      resetProgressBar: () => this.resetProgressBar(),
      updateCheckIntervalMs: this.config.updateCheckIntervalMs,
      updateDownloadProgress: (percent) => this.updateDownloadProgress(percent),
    });
  }

  /**
   * User-initiated update check (menu, tray, IPC) without auto-download.
   */
  private async checkForUpdates(): Promise<void> {
    if (!isAutoUpdateSupported()) {
      await shell.openExternal(RELEASES_PAGE_URL);
      return;
    }
    try {
      await checkForUpdates(this.getSettings().updateChannel);
    } catch (error) {
      console.error('❌ Failed to check for updates:', error);
      this.notifyUpdateError(error);
    }
  }

  private getSettings(): IDesktopSettings {
    return this.settingsService?.getAll() ?? DEFAULT_DESKTOP_SETTINGS;
  }

  private async initializeServices(): Promise<void> {
    try {
      const services = await initializeDesktopServices({
        onRecentFilesUpdate: () => this.updateRecentFilesMenu(),
        onSettingsChange: (event) => this.handleSettingsChange(event),
        userDataPath: this.userDataPath,
      });

      this.localStorage = services.localStorage;
      this.settingsService = services.settingsService;
      this.recentFilesService = services.recentFilesService;
    } catch (error) {
      console.error('Failed to initialize services:', error);
      throw error;
    }
  }

  private initializeMenuManager(): void {
    this.menuManager = new MenuManager({
      developmentMode: this.config.developmentMode,
      onMenuCommand: (command) => this.handleMenuCommand(command),
      onOpenRecent: (fileId) => this.handleOpenRecent(fileId),
    });

    this.menuManager.initialize();
    this.menuManager.setDeveloperTools(this.getSettings().enableDevTools);

    if (this.recentFilesService) {
      this.menuManager.updateRecentFiles(this.recentFilesService.list());
    }
  }

  private handleMenuCommand(command: MenuCommand): void {
    handleMenuCommand({
      checkForUpdates: () => this.checkForUpdates(),
      command,
      mainWindow: this.windows.main,
      openNewWindow: () => {
        void openAppWindow(this.windowContext());
      },
      recentFilesService: this.recentFilesService,
      sendToRenderer: (channel, ...rendererArgs) => {
        void this.sendToRenderer(channel, ...rendererArgs);
      },
      showAboutDialog: () => this.showAboutDialog(),
    });
  }

  private handleOpenRecent(fileId: string): void {
    console.log(`📂 Opening recent file: ${fileId}`);
    this.sendToRenderer('open-unit', fileId);
  }

  private handleSettingsChange(event: {
    key: keyof IDesktopSettings;
    oldValue: unknown;
    newValue: unknown;
  }): void {
    handleSettingsChange({
      event,
      menuManager: this.menuManager,
      recentFilesService: this.recentFilesService,
      sendToRenderer: (channel, ...args) => {
        this.windows.broadcast(channel, ...args);
      },
      settingsService: this.settingsService,
    });
  }

  private updateRecentFilesMenu(): void {
    if (this.menuManager && this.recentFilesService) {
      this.menuManager.updateRecentFiles(this.recentFilesService.list());
    }

    // Update tray menu if enabled
    if (this.config.enableSystemTray && this.tray) {
      this.updateTrayMenu();
    }
  }

  private async applyStartupSettings(): Promise<void> {
    applyStartupSettings(this.windows.main, this.settingsService);
  }

  private showAboutDialog(): void {
    showAboutDialog(this.windows.main);
  }

  private async createMainWindow(): Promise<void> {
    await createMainWindow({
      ...this.windowContext(),
      recentFilesService: this.recentFilesService,
    });
  }

  private windowContext() {
    return {
      appPath: this.appPath,
      config: this.config,
      getAppIcon: () => getAppIcon(__dirname),
      settingsService: this.settingsService,
      userDataPath: this.userDataPath,
      windows: this.windows,
    };
  }

  private createSystemTray(): void {
    console.log('Creating system tray...');

    try {
      this.tray = new Tray(getTrayIcon(__dirname));
    } catch (error) {
      // A missing tray icon must not abort startup (IPC setup runs after this).
      console.error('System tray unavailable:', error);
      return;
    }
    this.updateTrayMenu();
    this.tray.setToolTip('MekStation');

    this.tray.on('click', () => {
      const window = this.windows.main;
      if (!window) return;
      if (window.isVisible()) {
        window.hide();
      } else {
        window.show();
        window.focus();
      }
    });

    console.log('System tray created successfully');
  }

  private updateTrayMenu(): void {
    if (!this.tray) return;

    const contextMenu = buildTrayMenu({
      checkForUpdates: () => this.checkForUpdates(),
      handleOpenRecent: (fileId) => this.handleOpenRecent(fileId),
      onMenuCommand: (command) => this.handleMenuCommand(command),
      recentFiles: this.recentFilesService?.list() ?? [],
      showMainWindow: () => {
        const window = this.windows.main;
        window?.show();
        window?.focus();
      },
    });

    this.tray.setContextMenu(contextMenu);
  }

  private setupIpcHandlers(): void {
    setupIpcHandlers({
      checkForUpdates: () => this.checkForUpdates(),
      exportData: async (browserDataFile, ownerWindow) =>
        exportData({
          appVersion: app.getVersion(),
          browserDataFile,
          databases: await serverDatabases(this.userDataPath),
          hiddenMatches: () => serverHiddenMatches(PACKAGED_APP_ORIGIN),
          ownerWindow,
          settings: this.settingsService?.getAll() ?? null,
          userDataPath: this.userDataPath,
        }),
      pageData: this.pageData,
      dataImport: new DataImport({
        appOrigin: PACKAGED_APP_ORIGIN,
        appVersion: app.getVersion(),
        applySettings: async (settings) =>
          this.settingsService?.setMultiple(settings) ??
          Result.error('Settings are not ready'),
        databases: () => serverDatabases(this.userDataPath),
        holdOtherWindows: (keep) => this.windows.holdOthers(keep),
        getSettings: () => this.settingsService?.getAll() ?? null,
        setCookies: async (cookies) => {
          const jar = session.defaultSession.cookies;
          for (const cookie of cookies) await jar.set(cookie);
          await jar.flushStore();
        },
        userDataPath: this.userDataPath,
        versionRefusal: (versions) =>
          serverVersionRefusal(PACKAGED_APP_ORIGIN, versions),
      }),
      getRecentFilesService: () => this.recentFilesService,
      getSettingsService: () => this.settingsService,
      setPageCommands: (window, commands) =>
        this.windows.setPageCommands(window, commands),
    });
  }

  private async handleDeepLink(url: string): Promise<void> {
    console.log('🔗 Handling deep link:', url);

    try {
      // Parse the deep link URL
      const [action, ...params] = url.split('/');

      switch (action) {
        case 'open':
          if (params[0]) {
            await this.openUnit(params[0]);
          }
          break;
        default:
          console.warn('Unknown deep link action:', action);
      }

      // Bring window to front
      const window = this.windows.main;
      window?.show();
      window?.focus();
    } catch (error) {
      console.error('Deep link handling failed:', error);
    }
  }

  private async sendToRenderer(
    channel: string,
    ...args: unknown[]
  ): Promise<void> {
    this.windows.main?.webContents.send(channel, ...args);
  }

  private async openUnit(unitId: string): Promise<void> {
    try {
      await this.sendToRenderer('open-unit', unitId);
    } catch (error) {
      console.error('Unit open failed:', error);
    }
  }

  private async notifyUpdateAvailable(
    info: IUpdateAvailableInfo,
  ): Promise<void> {
    await notifyUpdateAvailableAction(this.windows.main, info, (percent) =>
      this.updateDownloadProgress(percent),
    );
  }

  private updateDownloadProgress(percent: number): void {
    for (const window of this.windows.all) {
      updateDownloadProgressAction(window, percent);
    }
  }

  /**
   * Clear any download progress indicator
   */
  private resetProgressBar(): void {
    for (const window of this.windows.all) resetProgressBarAction(window);
  }

  private notifyUpdateError(error: unknown): void {
    notifyUpdateErrorAction(this.windows.main, error);
  }

  private async notifyUpdateReady(): Promise<void> {
    await notifyUpdateReadyAction(this.windows.main);
  }

  private isCleaningUp = false;

  /**
   * Cleanup before exit
   */
  private async cleanup(): Promise<void> {
    if (this.isCleaningUp) return;
    this.isCleaningUp = true;

    await cleanupServices({
      localStorage: this.localStorage,
      recentFilesService: this.recentFilesService,
      settingsService: this.settingsService,
    });

    this.isCleaningUp = false;
  }
}

// Create and run the application
new MekStationApp();

process.on('uncaughtException', (error) => {
  console.error('Uncaught Exception:', error);
  app.quit();
});

process.on('unhandledRejection', (reason, promise) => {
  console.error('Unhandled Rejection at:', promise, 'reason:', reason);
});

export default MekStationApp;
