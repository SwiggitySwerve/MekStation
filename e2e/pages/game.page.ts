import type { Locator, Page } from '@playwright/test';

import { BasePage } from './base.page';

/**
 * Page object for the games list page (/gameplay/games).
 * Provides navigation and list actions.
 */
export class GameListPage extends BasePage {
  readonly url = '/gameplay/games';

  async navigate(): Promise<void> {
    await this.page.goto(this.url);
    await this.waitForReady();
  }

  async clickNewGameButton(): Promise<void> {
    await this.clickAndWaitForNavigation(this.getByTestId('new-game-btn'));
  }
}

/**
 * Read-only helpers for the games list page.
 */
export class GameListReadPage extends BasePage {
  async getCardCount(): Promise<number> {
    const cards = this.page.locator('[data-testid^="game-card-"]');
    return cards.count();
  }
}

/**
 * Page object for the game session page (/gameplay/games/[id]).
 */
export class GameSessionPage extends BasePage {
  readonly status: GameSessionStatusPage;
  readonly map: GameSessionMapPage;

  constructor(page: Page) {
    super(page);
    this.status = new GameSessionStatusPage(page);
    this.map = new GameSessionMapPage(page);
  }

  async navigate(id: string = 'demo'): Promise<void> {
    await this.page.goto(`/gameplay/games/${id}`);
    await this.waitForReady();
  }

  async waitForGameLoaded(): Promise<void> {
    await this.page.waitForSelector('[data-testid="game-session"]', {
      timeout: 15000,
    });
  }
}

/**
 * Game session load, error, and terminal-state helpers.
 */
export class GameSessionStatusPage extends BasePage {
  async isLoading(): Promise<boolean> {
    return this.isVisibleByTestId('game-loading');
  }

  async hasError(): Promise<boolean> {
    return this.isVisibleByTestId('game-error');
  }
}

/**
 * Tactical map and camera controls for a game session.
 */
export class GameSessionMapPage extends BasePage {
  async isHexMapVisible(): Promise<boolean> {
    const map = this.page.locator(
      [
        '[data-testid="hex-map"]',
        '[data-testid="hex-map-container"]',
        '[data-testid="hex-grid"]',
      ].join(', '),
    );
    return map
      .first()
      .isVisible()
      .catch(() => false);
  }

  async clickZoomIn(): Promise<void> {
    await this.clickByTestId('zoom-in-btn');
  }

  async clickZoomOut(): Promise<void> {
    await this.clickByTestId('zoom-out-btn');
  }

  async clickResetView(): Promise<void> {
    await this.clickByTestId('reset-view-btn');
  }
}

/**
 * Page object for the game replay page (/gameplay/games/[id]/replay).
 */
export class GameReplayPage extends BasePage {
  readonly read: GameReplayReadPage;
  readonly controls: GameReplayControlsPage;

  constructor(page: Page) {
    super(page);
    this.read = new GameReplayReadPage(page);
    this.controls = new GameReplayControlsPage(page);
  }

  async navigate(id: string): Promise<void> {
    await this.page.goto(`/gameplay/games/${id}/replay`);
    await this.waitForReady();
  }

  async waitForReplayLoaded(): Promise<void> {
    await this.page.waitForSelector('[data-testid="replay-page"]', {
      timeout: 15000,
    });
  }
}

/**
 * What a viewer sees at one replay cursor: the scrubber's event, the turn
 * stage and every visible unit's hex and facing on the replay map.
 */
export interface IReplayCursorView {
  readonly cursor: string;
  readonly stage: string;
  readonly units: Readonly<Record<string, string>>;
}

/**
 * Read-only replay page helpers.
 */
export class GameReplayReadPage extends BasePage {
  async getEventCount(): Promise<string> {
    return this.getTextByTestId('replay-event-count');
  }

  /** The recording's length, read from the header (`N events`). */
  async getEventTotal(): Promise<number> {
    const text = await this.getEventCount();
    const match = /^(\d+) events$/.exec(text.trim());
    if (!match) throw new Error('Unreadable replay event count: ' + text);
    return Number(match[1]);
  }

  /**
   * The Current Event card in replay details; `data-event-type` holds the
   * recorded type. On a phone the details drawer must be open first.
   */
  currentEvent(): Locator {
    return this.page
      .getByRole('region', { name: 'Current event', exact: true })
      .getByTestId('replay-current-event');
  }

  currentEventType(): Promise<string | null> {
    return this.currentEvent().getAttribute('data-event-type');
  }

  /** Read the cursor, stage and unit placement in one pass. */
  async cursorView(): Promise<IReplayCursorView> {
    return this.page.evaluate(() => {
      const scrubber = document.querySelector(
        '[role="slider"][aria-label="Timeline scrubber"]',
      );
      const stage = document.querySelector(
        '[data-testid="replay-current-stage"]',
      );
      const units: Record<string, string> = {};
      for (const token of document.querySelectorAll(
        '[data-testid^="unit-token-"][data-token-source-position]',
      )) {
        const id = token
          .getAttribute('data-testid')!
          .slice('unit-token-'.length);
        units[id] =
          token.getAttribute('data-token-source-position') +
          ' facing ' +
          token.getAttribute('data-token-facing');
      }
      return {
        cursor: scrubber?.getAttribute('aria-valuetext') ?? '',
        stage: stage?.textContent?.trim() ?? '',
        units,
      };
    });
  }
}

/**
 * Replay transport controls.
 */
export class GameReplayControlsPage extends BasePage {
  /** The live control, for touch input or state assertions. */
  control(
    name:
      | 'skip-back'
      | 'step-back'
      | 'play-pause'
      | 'stop'
      | 'step-forward'
      | 'skip-forward',
  ): Locator {
    return this.getByTestId('replay-btn-' + name);
  }
}
