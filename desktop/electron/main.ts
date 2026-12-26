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

// Import our service layer
import { LocalStorageService } from '../services/local/LocalStorageService';
import { PageDataFile } from '../services/local/pageDataFile';
import { RecentFilesService } from '../services/local/RecentFilesService';
import { SettingsService } from '../services/local/SettingsService';
import {
  DEFAULT_DESKTOP_SETTINGS,
  IDesktopSettings,
  MenuCommand,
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

/**
 * Main application class
 */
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

  /**
   * Initialize the application
   */
  private async initializeApp(): Promise<void> {
    console.log('🚀 Initializing MekStation Desktop App...');

    // Handle app events
    this.registerAppEvents();

    // Setup protocol handlers
    this.setupProtocolHandlers();

    // Wait for app to be ready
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

    // Initialize services
    await this.initializeServices();

    // The updater follows the saved settings.
    if (this.config.enableAutoUpdater) {
      this.initializeAutoUpdater();
    }

    // Initialize menu manager
    this.initializeMenuManager();

    // Create main window
    await this.createMainWindow();

    // Setup system tray
    if (this.config.enableSystemTray) {
      this.createSystemTray();
    }

    // Setup IPC handlers
    this.setupIpcHandlers();

    // Apply startup behavior settings
    await this.applyStartupSettings();

    console.log('✅ MekStation Desktop App initialized successfully');
  }

  /**
   * Register application event handlers
   */
  private registerAppEvents(): void {
    registerAppEvents({
      cleanup: () => this.cleanup(),
      createMainWindow: () => this.createMainWindow(),
      getMainWindow: () => this.windows.main,
    });
  }

  /**
   * Setup custom protocol handlers
   */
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

  /**
   * Initialize auto-updater
   */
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

  /**
   * Initialize services
   */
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

  /**
   * Initialize the menu manager
   */
  private initializeMenuManager(): void {
    this.menuManager = new MenuManager({
      developmentMode: this.config.developmentMode,
      onMenuCommand: (command) => this.handleMenuCommand(command),
      onOpenRecent: (fileId) => this.handleOpenRecent(fileId),
    });

    this.menuManager.initialize();
    this.menuManager.setDeveloperTools(this.getSettings().enableDevTools);

    // Update recent files in menu
    if (this.recentFilesService) {
      this.menuManager.updateRecentFiles(this.recentFilesService.list());
    }
  }

  /**
   * Handle menu commands
   */
  private handleMenuCommand(command: MenuCommand): void {
    handleMenuCommand({
      checkForUpdates: () => this.checkForUpdates(),
      command,
      mainWindow: this.windows.main,
      menuManager: this.menuManager,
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

  /**
   * Handle opening a recent file
   */
  private handleOpenRecent(fileId: string): void {
    console.log(`📂 Opening recent file: ${fileId}`);
    this.sendToRenderer('open-unit', fileId);
  }

  /**
   * Handle settings changes
   */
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

  /**
   * Update recent files menu
   */
  private updateRecentFilesMenu(): void {
    if (this.menuManager && this.recentFilesService) {
      this.menuManager.updateRecentFiles(this.recentFilesService.list());
    }

    // Update tray menu if enabled
    if (this.config.enableSystemTray && this.tray) {
      this.updateTrayMenu();
    }
  }

  /**
   * Apply startup settings
   */
  private async applyStartupSettings(): Promise<void> {
    applyStartupSettings(this.windows.main, this.settingsService);
  }

  /**
   * Show about dialog
   */
  private showAboutDialog(): void {
    showAboutDialog(this.windows.main);
  }

  /**
   * Create the main application window
   */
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
      getAppIcon: () => this.getAppIcon(),
      settingsService: this.settingsService,
      userDataPath: this.userDataPath,
      windows: this.windows,
    };
  }

  /**
   * Create system tray
   */
  private createSystemTray(): void {
    if (!this.config.enableSystemTray) return;

    console.log('Creating system tray...');

    try {
      this.tray = new Tray(this.getTrayIcon());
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

  /**
   * Update system tray context menu
   */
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

  /**
   * Setup IPC handlers for communication with renderer
   */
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
        applySettings: async (settings) => {
          await this.settingsService?.setMultiple(settings);
        },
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

  /**
   * Handle deep links
   */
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

  /**
   * Send message to renderer process
   */
  private async sendToRenderer(
    channel: string,
    ...args: unknown[]
  ): Promise<void> {
    this.windows.main?.webContents.send(channel, ...args);
  }

  /**
   * Get application icon path
   */
  private getAppIcon(): string {
    return getAppIcon(__dirname);
  }

  /**
   * Get tray icon path
   */
  private getTrayIcon(): string {
    return getTrayIcon(__dirname);
  }

  /**
   * Open specific unit
   */
  private async openUnit(unitId: string): Promise<void> {
    try {
      await this.sendToRenderer('open-unit', unitId);
    } catch (error) {
      console.error('Unit open failed:', error);
    }
  }

  /**
   * Notify about available update
   */
  private async notifyUpdateAvailable(
    info: IUpdateAvailableInfo,
  ): Promise<void> {
    await notifyUpdateAvailableAction(this.windows.main, info, (percent) =>
      this.updateDownloadProgress(percent),
    );
  }

  /**
   * Update download progress
   */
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

  /**
   * Notify about update errors
   */
  private notifyUpdateError(error: unknown): void {
    notifyUpdateErrorAction(this.windows.main, error);
  }

  /**
   * Notify about ready update
   */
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

// Handle uncaught exceptions
process.on('uncaughtException', (error) => {
  console.error('Uncaught Exception:', error);
  app.quit();
});

process.on('unhandledRejection', (reason, promise) => {
  console.error('Unhandled Rejection at:', promise, 'reason:', reason);
});

export default MekStationApp;
