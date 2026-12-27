/**
 * Compendium Page Object
 *
 * Page object for testing the compendium (reference database) pages:
 * - Compendium hub
 * - Units browser
 * - Equipment browser
 * - Rules reference
 */

import { Page, Locator } from '@playwright/test';

import { BasePage } from './base.page';

/**
 * Compendium Hub Page
 * Main entry point for the compendium section.
 */
export class CompendiumPage extends BasePage {
  readonly searchInput: Locator;
  readonly ruleCategoryCards: Locator;

  constructor(page: Page) {
    super(page);

    this.searchInput = page.getByTestId('compendium-search');
    this.ruleCategoryCards = page.locator('[data-testid^="rule-category-"]');
  }

  async goto(): Promise<void> {
    await this.page.goto('/compendium');
    await this.waitForPageLoad();
  }

  protected async waitForPageLoad(): Promise<void> {
    // Wait for page content to load - use heading as indicator
    await this.page
      .getByRole('heading', { name: /compendium/i })
      .first()
      .waitFor();
  }

  async search(query: string): Promise<void> {
    await this.searchInput.fill(query);
  }

  async getRuleSectionCount(): Promise<number> {
    // Count the rule category cards in the rules section
    return await this.page
      .locator('section')
      .filter({ hasText: /construction rules/i })
      .getByRole('link')
      .count();
  }
}

/**
 * Unit Browser Page
 * Browse and search custom units.
 */
export class UnitBrowserPage extends BasePage {
  readonly searchInput: Locator;
  readonly filterButton: Locator;

  constructor(page: Page) {
    super(page);

    // Actual UI placeholder reads "Search chassis, model, or variant..." —
    // the old `/search units/i` regex didn't match. PT-006.
    this.searchInput = page.getByPlaceholder(/search chassis/i);
    this.filterButton = page.getByRole('button', { name: /filters/i });
  }

  async goto(): Promise<void> {
    await this.page.goto('/compendium/units');
    await this.waitForPageLoad();
  }

  protected async waitForPageLoad(): Promise<void> {
    // Wait for the page to load - use heading as indicator
    await this.page
      .getByRole('heading', { name: /unit database/i })
      .first()
      .waitFor();
  }

  /** The catalog has answered: rows, or the line that there are none. */
  async waitForUnits(): Promise<void> {
    await this.page
      .getByRole('table', { name: 'Units' })
      .or(this.page.getByText(/no units are available in this family/i))
      .waitFor();
  }

  async search(query: string): Promise<void> {
    await this.searchInput.fill(query);
  }

  async openFilters(): Promise<void> {
    await this.filterButton.click();
  }
}

/**
 * Read-only helpers for the unit browser page.
 */
export class UnitBrowserReadPage extends BasePage {
  async getDisplayedUnitCount(): Promise<number> {
    return this.page
      .getByRole('table', { name: 'Units' })
      .locator('tbody tr')
      .count();
  }
}

/**
 * Equipment Browser Page
 * Browse and search the equipment catalog.
 */
export class EquipmentBrowserPage extends BasePage {
  readonly searchInput: Locator;
  readonly filterButton: Locator;
  readonly equipmentTableRows: Locator;

  constructor(page: Page) {
    super(page);

    this.searchInput = page.getByPlaceholder(/search/i);
    this.filterButton = page.getByRole('button', { name: /filters/i });
    this.equipmentTableRows = page.locator('table tbody tr');
  }

  async goto(): Promise<void> {
    await this.page.goto('/compendium/equipment');
    await this.waitForPageLoad();
  }

  protected async waitForPageLoad(): Promise<void> {
    // Wait for the page to load - use heading as indicator
    await this.page
      .getByRole('heading', { name: /equipment catalog/i })
      .first()
      .waitFor();
  }

  async search(query: string): Promise<void> {
    await this.searchInput.fill(query);
  }

  async openFilters(): Promise<void> {
    await this.filterButton.click();
  }

  async clickEquipment(index: number = 0): Promise<void> {
    await this.equipmentTableRows
      .nth(index)
      .locator('[data-testid^="equipment-table-link-"]')
      .click();
  }
}

/**
 * Read-only helpers for the equipment browser page.
 */
export class EquipmentBrowserReadPage extends BasePage {
  async getSubtitleText(): Promise<string> {
    // The subtitle shows the item count
    const subtitleElement = this.page
      .locator('p')
      .filter({ hasText: /items?$/i })
      .first();
    return (await subtitleElement.textContent()) || '';
  }
}
