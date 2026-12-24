import type { BrowserWindow } from 'electron';

import type { PageMenuCommand } from '../types/BaseTypes';

/** The app's open windows. Print popups are not among them. */
export class AppWindows {
  /** Last focused first; a window that never had focus comes last. */
  private open: BrowserWindow[] = [];
  private readonly pageCommands = new Map<
    BrowserWindow,
    readonly PageMenuCommand[]
  >();
  private holding = false;
  private boundsSaved: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly showPageCommands: (
      commands: readonly PageMenuCommand[],
    ) => void,
  ) {}

  add(window: BrowserWindow): void {
    this.open.push(window);
    window.on('focus', () => {
      this.open = [window, ...this.open.filter((other) => other !== window)];
      this.showMainCommands();
    });
    window.on('closed', () => {
      this.open = this.open.filter((other) => other !== window);
      this.pageCommands.delete(window);
      this.showMainCommands();
    });
  }

  /** The focused window, else the one focused last. */
  get main(): BrowserWindow | null {
    return this.all[0] ?? null;
  }

  get all(): readonly BrowserWindow[] {
    return this.open.filter((window) => !window.isDestroyed());
  }

  /** The menu follows the commands of the main window. */
  setPageCommands(
    window: BrowserWindow | null,
    commands: readonly PageMenuCommand[],
  ): void {
    if (!window || !this.open.includes(window)) return;
    this.pageCommands.set(window, commands);
    if (window === this.main) this.showMainCommands();
  }

  broadcast(channel: string, ...args: unknown[]): void {
    for (const window of this.all) window.webContents.send(channel, ...args);
  }

  /** True while no further window may open. */
  get held(): boolean {
    return this.holding;
  }

  /**
   * Destroys every window but `keep`, without asking its page, and holds new
   * ones back until the returned function is called.
   */
  holdOthers(keep: BrowserWindow): () => void {
    this.holding = true;
    for (const window of this.all) {
      if (window !== keep) window.destroy();
    }
    return () => {
      this.holding = false;
    };
  }

  /**
   * Saves window bounds one write at a time, in the order asked: overlapping
   * settings writes share one temporary file.
   */
  saveBounds(save: () => Promise<unknown>): void {
    this.boundsSaved = this.boundsSaved
      .then(save)
      .catch((error: unknown) =>
        console.error('Window bounds were not saved:', error),
      );
  }

  private showMainCommands(): void {
    const main = this.main;
    this.showPageCommands((main && this.pageCommands.get(main)) ?? []);
  }
}
