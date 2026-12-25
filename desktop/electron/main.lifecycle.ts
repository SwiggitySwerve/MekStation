import { app, BrowserWindow, dialog } from 'electron';

import { stopEmbeddedServer } from './main.server';

const CLEANUP_TIMEOUT_MS = 10_000;

interface IAppEventContext {
  readonly cleanup: () => Promise<void>;
  readonly createMainWindow: () => Promise<void>;
  readonly getMainWindow: () => BrowserWindow | null;
}

/** Asks at once: Electron waits for no later answer. */
function closesBattle(contents: Electron.WebContents): boolean {
  const options = {
    type: 'question' as const,
    title: 'MekStation',
    message: 'Close the Running Battle?',
    detail:
      'The battle is saved. Continue it under Games. An order you are still choosing is lost.',
    buttons: ['Stay', 'Close'],
    defaultId: 0,
    cancelId: 0,
    noLink: true,
  };
  const window = BrowserWindow.fromWebContents(contents);
  const answer = window
    ? dialog.showMessageBoxSync(window, options)
    : dialog.showMessageBoxSync(options);
  return answer === 1;
}

export function registerAppEvents({
  cleanup,
  createMainWindow,
  getMainWindow,
}: IAppEventContext): void {
  if (!app.requestSingleInstanceLock()) {
    app.quit();
    return;
  }

  app.on('second-instance', () => {
    const mainWindow = getMainWindow();
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) {
      mainWindow.restore();
    }
    mainWindow.focus();
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });

  app.on('activate', async () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      await createMainWindow();
    }
  });

  // Electron does not await async before-quit handlers, so hold the quit,
  // finish cleanup (bounded), then quit for real. Cancelling will-quit while
  // cleanup ran used to abort the quit and leave the app + server running.
  let cleanupState: 'idle' | 'running' | 'done' = 'idle';
  app.on('before-quit', (event: Electron.Event) => {
    if (cleanupState === 'done') return;
    event.preventDefault();
    if (cleanupState === 'running') return;
    cleanupState = 'running';
    const timeout = new Promise<void>((resolve) =>
      setTimeout(resolve, CLEANUP_TIMEOUT_MS).unref?.(),
    );
    void Promise.race([cleanup(), timeout])
      .catch((error: unknown) => console.error('Cleanup failed:', error))
      .finally(() => {
        cleanupState = 'done';
        app.quit();
      });
  });

  // Only a running battle asks to stay. Electron would leave the window open
  // without a word, so the player decides; but not once the app quits, because
  // by then the server behind the page is gone.
  app.on('web-contents-created', (_event, contents) => {
    contents.on('will-prevent-unload', (event) => {
      if (cleanupState !== 'idle' || closesBattle(contents))
        event.preventDefault();
    });
  });

  // Last line of defence: never leave the embedded server orphaned.
  app.on('will-quit', () => {
    stopEmbeddedServer();
  });
}
