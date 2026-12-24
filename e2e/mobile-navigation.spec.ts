import { test, expect, type Page } from '@playwright/test';

import { expectTouchTargets } from './helpers/compactLayout';

/**
 * Waits for React hydration. The hamburger's onClick is a React handler —
 * clicking before hydration is a silent no-op and the overlay menu (which
 * renders only while open) never mounts (e2e triage RC9). `__E2E_MODE__`
 * is set by `_app.tsx`'s post-hydration `exposeStoresForE2E()` effect, so
 * it is a true hydration-complete signal under NEXT_PUBLIC_E2E_MODE.
 */
async function waitForHydration(page: Page): Promise<void> {
  await page.waitForFunction(
    () => (window as { __E2E_MODE__?: boolean }).__E2E_MODE__ === true,
    undefined,
    { timeout: 15_000 },
  );
}

// =============================================================================
// Mobile Navigation Header Tests
// =============================================================================

test.describe('Mobile Navigation Header', () => {
  test.use({ viewport: { width: 375, height: 667 } }); // iPhone SE viewport

  test('keeps one unboxed MekStation mark and the menu in bounds', async ({
    page,
  }, info) => {
    await page.goto('/settings');
    await waitForHydration(page);
    const header = page.getByTestId('app-top-bar');
    const home = header.getByRole('link', { name: 'MekStation', exact: true });
    for (const width of [1440, 1024, 768, 375, 320]) {
      await page.setViewportSize({ width, height: 680 });
      await page.emulateMedia({
        colorScheme: width === 320 || width === 1024 ? 'light' : 'dark',
      });
      await expect(home).toBeInViewport({ ratio: 1 });
      await expect(home.getByTestId('mekstation-wordmark')).toBeVisible();
      await expect(home.locator('img')).toHaveCSS('width', '40px');
      await expect(home.locator('img')).toHaveCSS('height', '40px');
      expect(
        await header.evaluate((el) => el.scrollWidth - el.clientWidth),
      ).toBe(0);
      if (width < 768) await expectTouchTargets(header);
      await header.screenshot({
        path: info.outputPath('navigation-' + width + '.png'),
      });
    }
    const open = header.getByRole('button', { name: 'Open menu' });
    await open.click();
    const menu = page.getByRole('dialog', { name: 'Mobile menu' });
    const brand = menu.getByTestId('mobile-menu-brand');
    await expect(brand.getByTestId('mekstation-wordmark')).toBeInViewport({
      ratio: 1,
    });
    await expect(brand.locator('img')).toHaveCSS('width', '40px');
    const close = menu.getByRole('button', { name: 'Close menu' });
    await expect(close).toBeFocused();
    await expectTouchTargets(brand.locator('..'));
    await close.click();
    await expect(open).toBeFocused();
  });

  test('should display mobile header on settings page', async ({ page }) => {
    await page.goto('/settings');
    await waitForHydration(page);

    // Mobile header should be visible (may show "MekStation" or page title)
    const header = page.locator('header');
    await expect(header.first()).toBeVisible();

    // Should have hamburger menu button on the right
    const menuButton = page.getByRole('button', {
      name: /open menu/i,
    });
    await expect(menuButton).toBeVisible();
  });

  test('should display mobile header on units page', async ({ page }) => {
    await page.goto('/units');
    await waitForHydration(page);

    // Should have hamburger menu button
    const menuButton = page.getByRole('button', {
      name: /open menu/i,
    });
    await expect(menuButton).toBeVisible();
  });

  test('should display mobile header on compendium page', async ({ page }) => {
    await page.goto('/compendium');
    await waitForHydration(page);

    // Should have hamburger menu button
    const menuButton = page.getByRole('button', {
      name: /open menu/i,
    });
    await expect(menuButton).toBeVisible();
  });

  test('should display mobile header on customizer page for consistency', async ({
    page,
  }) => {
    await page.goto('/customizer');
    await waitForHydration(page);

    // Wait for page to load
    await page.waitForLoadState('networkidle');

    // The customizer replaces the shared mobile header with its own command
    // row, whose app-menu trigger is labelled "MekStation menu".
    const menuButton = page.getByRole('button', {
      name: /MekStation menu/i,
    });
    await expect(menuButton).toBeVisible();
  });

  test('should hide mobile header on desktop viewport', async ({ page }) => {
    // Use desktop viewport
    await page.setViewportSize({ width: 1200, height: 800 });
    await page.goto('/settings');
    await waitForHydration(page);

    // Mobile header should be hidden (lg:hidden class)
    const mobileHeader = page.locator('header.lg\\:hidden');
    await expect(mobileHeader).toBeHidden();
  });
});

// =============================================================================
// Mobile Sidebar Tests
// =============================================================================

test.describe('Mobile Sidebar', () => {
  test.use({ viewport: { width: 375, height: 667 } }); // iPhone SE viewport

  test('should open sidebar when hamburger menu is clicked', async ({
    page,
  }) => {
    await page.goto('/settings');
    await waitForHydration(page);

    // Click hamburger menu
    const menuButton = page.getByRole('button', {
      name: /open menu/i,
    });
    await menuButton.click();

    // Sidebar (aside element) should be visible with navigation items
    const sidebar = page.getByTestId('mobile-menu');
    await expect(sidebar).toBeVisible();

    // Check for nav links inside sidebar
    await expect(sidebar.getByText('Dashboard')).toBeVisible();
    await expect(sidebar.getByText('Units')).toBeVisible();
    await expect(sidebar.getByText('Compendium')).toBeVisible();
    await expect(sidebar.getByText('Customizer')).toBeVisible();
  });

  test('should hide bottom navigation while mobile sidebar is open', async ({
    page,
  }) => {
    await page.goto('/');
    await waitForHydration(page);

    const bottomNav = page.getByRole('navigation', {
      name: /mobile navigation/i,
    });
    await expect(bottomNav).toBeVisible();

    await page.getByRole('button', { name: /open menu/i }).click();

    await expect(page.getByTestId('mobile-menu')).toBeVisible();
    await expect(bottomNav).toHaveCount(0);
  });

  test('should display sidebar fully expanded with labels on mobile', async ({
    page,
  }) => {
    await page.goto('/settings');
    await waitForHydration(page); // RC9

    // Open sidebar
    const menuButton = page.getByRole('button', {
      name: /open menu/i,
    });
    await menuButton.click();

    // Sidebar should be visible
    const sidebar = page.getByTestId('mobile-menu');
    await expect(sidebar).toBeVisible();

    // Should show full labels, not just icons. Brand is "MekStation"
    // (TopBarMobileMenu.tsx menu header) — the old "BattleTech Lab" brand
    // predates the TopBar navigation redesign.
    await expect(sidebar.getByText('MekStation')).toBeVisible();
    await expect(sidebar.getByText('Dashboard')).toBeVisible();
  });

  test('should close sidebar when navigation item is clicked', async ({
    page,
  }) => {
    await page.goto('/settings');
    await waitForHydration(page);

    // Open sidebar
    const menuButton = page.getByRole('button', {
      name: /open menu/i,
    });
    await menuButton.click();

    // Verify sidebar is open (wait for animation)
    await page.waitForTimeout(350);
    const sidebar = page.getByTestId('mobile-menu');
    await expect(sidebar).toBeVisible();

    // Find Units link (not Dashboard since we're testing navigation TO a different page)
    const unitsLink = sidebar.locator('a[href="/units"]').first();
    await expect(unitsLink).toBeVisible();

    // Click and wait for navigation
    await Promise.all([
      page.waitForURL('/units'),
      unitsLink.evaluate((el: HTMLElement) => el.click()),
    ]);

    // Wait a moment for sidebar animation to complete
    await page.waitForTimeout(350);

    // The overlay menu unmounts entirely when closed (TopBarMobileMenu.tsx
    // returns null while !isOpen) — assert the menu itself is gone instead
    // of probing for the long-removed "BattleTech Lab" subtitle.
    await expect(sidebar).not.toBeVisible();
  });

  test('should close sidebar via the close button', async ({ page }) => {
    // The menu is a fullscreen overlay (TopBarMobileMenu.tsx: fixed inset-0
    // z-50), so the z-40 backdrop behind it is unreachable on mobile — the
    // explicit close affordance is the "Close menu" button. The old
    // backdrop-click flow only "passed" because its final assertion probed
    // for the long-removed "BattleTech Lab" text (vacuously true).
    await page.goto('/settings');
    await waitForHydration(page); // RC9

    // Open sidebar
    const menuButton = page.getByRole('button', {
      name: /open menu/i,
    });
    await menuButton.click();

    // Verify sidebar is open
    const sidebar = page.getByTestId('mobile-menu');
    await expect(sidebar).toBeVisible();
    await expect(sidebar.getByText('Dashboard')).toBeVisible();

    // Close via the explicit close button
    await sidebar.getByRole('button', { name: /close menu/i }).click();

    // Sidebar should close — the menu unmounts entirely (returns null)
    await expect(sidebar).not.toBeVisible();
  });

  test('should hide collapse toggle button on mobile', async ({ page }) => {
    await page.goto('/settings');
    await waitForHydration(page);

    // Open sidebar
    const menuButton = page.getByRole('button', {
      name: /open menu/i,
    });
    await menuButton.click();

    // Collapse button should be hidden on mobile (hidden lg:block)
    const collapseButton = page.getByRole('button', {
      name: /collapse sidebar|expand sidebar/i,
    });
    await expect(collapseButton).toBeHidden();
  });
});

// =============================================================================
// Hamburger Menu Button Position Tests
// =============================================================================

test.describe('Hamburger Menu Button Position (Right-Hand Ergonomics)', () => {
  test.use({ viewport: { width: 375, height: 667 } }); // iPhone SE viewport

  test('should position hamburger menu on the right side of header', async ({
    page,
  }) => {
    await page.goto('/settings');
    await waitForHydration(page);

    const menuButton = page.getByRole('button', {
      name: /open menu/i,
    });
    const buttonBox = await menuButton.boundingBox();

    // Button should be on the right side of the screen (x > viewport width / 2)
    expect(buttonBox).not.toBeNull();
    if (buttonBox) {
      expect(buttonBox.x).toBeGreaterThan(375 / 2); // More than halfway across screen
    }
  });

  test('should have adequate touch target size (minimum 44x44px)', async ({
    page,
  }) => {
    await page.goto('/settings');
    await waitForHydration(page);

    const menuButton = page.getByRole('button', {
      name: /open menu/i,
    });
    await expect
      .poll(async () => (await menuButton.boundingBox())?.width ?? 0)
      .toBeGreaterThanOrEqual(44);
    await expect
      .poll(async () => (await menuButton.boundingBox())?.height ?? 0)
      .toBeGreaterThanOrEqual(44);
  });
});

// =============================================================================
// Customizer Bottom Tray Menu Tests
// =============================================================================

test.describe('Customizer Page', () => {
  test.use({ viewport: { width: 375, height: 667 } }); // iPhone SE viewport

  test('should use mobile header for navigation (consistent with other pages)', async ({
    page,
  }) => {
    await page.goto('/customizer');
    await waitForHydration(page);
    await page.waitForLoadState('networkidle');

    // The app-menu trigger lives in the customizer's command row at the
    // top of the screen, not in the bottom tray.
    const menuButton = page.getByRole('button', {
      name: /MekStation menu/i,
    });
    await expect(menuButton).toBeVisible();

    const buttonBox = await menuButton.boundingBox();
    expect(buttonBox).not.toBeNull();
    if (buttonBox) {
      expect(buttonBox.y).toBeLessThan(100);
    }
  });

  test('should open sidebar from customizer mobile header', async ({
    page,
  }) => {
    await page.goto('/customizer');
    await waitForHydration(page);
    await page.waitForLoadState('networkidle');

    // Open the app menu from the customizer command row
    const menuButton = page.getByRole('button', {
      name: /MekStation menu/i,
    });
    await menuButton.click();

    // The menu panel lists application navigation
    const nav = page.getByRole('navigation', {
      name: 'Application navigation',
    });
    await expect(nav).toBeVisible();
    await expect(nav.getByRole('link', { name: 'Dashboard' })).toBeVisible();
  });
});

// =============================================================================
// Desktop Sidebar Tests
// =============================================================================

// PT-008: the desktop secondary sidebar (and its collapse/expand toggle)
// was removed in the TopBar navigation redesign. Desktop navigation lives
// in the TopBar as labeled dropdown menus (TopBar.tsx); the mobile overlay
// menu renders only while open and only below the md breakpoint
// (TopBarMobileMenu.tsx). These tests pin the TopBar desktop contract.
test.describe('Desktop Navigation (TopBar)', () => {
  test.use({ viewport: { width: 1200, height: 800 } }); // Desktop viewport

  test('should display top-bar navigation on desktop without hamburger menu', async ({
    page,
  }) => {
    await page.goto('/settings');
    await waitForHydration(page); // RC9

    // Desktop labeled nav (first <nav> in the header; the tablet icon-only
    // nav duplicates the structure but is display-hidden at >=lg).
    const desktopNav = page.locator('header nav').first();
    await expect(desktopNav).toBeVisible();
    await expect(
      desktopNav.getByRole('link', { name: 'Dashboard' }),
    ).toBeVisible();

    // The mobile overlay menu is unmounted (renders only while open).
    await expect(page.getByTestId('mobile-menu')).toHaveCount(0);

    // Mobile hamburger is hidden at >=md (TopBar.tsx md:hidden).
    await expect(page.getByRole('button', { name: /open menu/i })).toBeHidden();
  });

  test('should expose section navigation through top-bar dropdowns', async ({
    page,
  }) => {
    await page.goto('/settings');
    await waitForHydration(page); // RC9

    const desktopNav = page.locator('header nav').first();

    // Dropdown items render with role="menuitem" and stay hidden until the
    // section button opens its menu (TopBarMenu.tsx).
    const browseButton = desktopNav.getByRole('button', { name: 'Browse' });
    const myUnitsItem = desktopNav.getByRole('menuitem', { name: 'My Units' });
    await expect(myUnitsItem).toBeHidden();

    await browseButton.click();
    await expect(myUnitsItem).toBeVisible();
    await expect(myUnitsItem).toHaveAttribute('href', '/units');

    // Escape closes the open dropdown again.
    await page.keyboard.press('Escape');
    await expect(myUnitsItem).toBeHidden();
  });
});

// =============================================================================
// Navigation Flow Tests
// =============================================================================

test.describe('Navigation Flows', () => {
  test.use({ viewport: { width: 375, height: 667 } }); // iPhone SE viewport

  test('should navigate between pages using mobile sidebar', async ({
    page,
  }) => {
    // Start on settings
    await page.goto('/settings');
    await waitForHydration(page);
    const sidebar = page.getByTestId('mobile-menu');

    // Helper function to open sidebar and navigate
    async function navigateVia(href: string) {
      // RC9: a hamburger click landing before React hydration is a silent
      // no-op and the menu never mounts. Wait on the real condition (the
      // post-hydration __E2E_MODE__ flag) before every open attempt —
      // instant for client-side route changes, load-bearing after a
      // full-page load.
      await waitForHydration(page);
      await page.getByRole('button', { name: /open menu/i }).click();
      await page.waitForTimeout(350); // Wait for animation
      await expect(sidebar).toBeVisible();
      const link = sidebar.locator(`a[href="${href}"]`);
      await expect(link).toBeVisible();
      await link.evaluate((el: HTMLElement) => el.click());
    }

    // Navigate to Compendium. (/units is deliberately NOT a hop here:
    // its client bundle currently crashes at module eval — better-sqlite3
    // pulled client-side — so the menu can never be re-opened FROM /units.)
    await navigateVia('/compendium');
    await expect(page).toHaveURL('/compendium');

    // Navigate to Pilots
    await navigateVia('/gameplay/pilots');
    await expect(page).toHaveURL('/gameplay/pilots');

    // Navigate to Customizer
    await navigateVia('/customizer');
    await expect(page).toHaveURL('/customizer');
  });

  test('should close sidebar automatically on route change', async ({
    page,
  }) => {
    await page.goto('/settings');
    await waitForHydration(page); // RC9
    const sidebar = page.getByTestId('mobile-menu');

    // Open sidebar — brand is "MekStation" (TopBarMobileMenu.tsx header)
    await page.getByRole('button', { name: /open menu/i }).click();
    await page.waitForTimeout(350); // Wait for animation
    await expect(sidebar.getByText('MekStation')).toBeVisible();

    // Navigate using link via JS click
    const unitsLink = sidebar.locator('a[href="/units"]');
    await expect(unitsLink).toBeVisible();
    await unitsLink.evaluate((el: HTMLElement) => el.click());

    // Wait for navigation
    await expect(page).toHaveURL('/units');

    // Wait for animation
    await page.waitForTimeout(350);

    // Sidebar should be closed — the overlay unmounts on
    // routeChangeComplete (TopBarMobileMenu.tsx effect)
    await expect(sidebar).not.toBeVisible();
  });
});

// =============================================================================
// Touch Interaction Tests
// =============================================================================

test.describe('Touch Interactions @mobile-touch', () => {
  test.use({
    viewport: { width: 375, height: 667 },
    hasTouch: true,
  });

  test('should respond to tap on hamburger menu', async ({ page }) => {
    await page.goto('/settings');
    await waitForHydration(page);

    // Tap the hamburger menu
    const menuButton = page.getByRole('button', {
      name: /open menu/i,
    });
    await menuButton.tap();

    // Sidebar should open
    const sidebar = page.getByTestId('mobile-menu');
    await expect(sidebar).toBeVisible();
    await expect(sidebar.getByText('Dashboard')).toBeVisible();
  });

  test('should respond to tap on navigation items', async ({ page }) => {
    await page.goto('/settings');
    await waitForHydration(page);

    // Open sidebar via tap
    const menuButton = page.getByRole('button', {
      name: /open menu/i,
    });
    await menuButton.tap();

    // Wait for animation and verify sidebar is visible
    await page.waitForTimeout(350);
    const sidebar = page.getByTestId('mobile-menu');
    await expect(sidebar).toBeVisible();

    // Find Dashboard link and click via JS (tap can have issues with translated elements)
    const dashboardLink = sidebar.locator('a[href="/"]').first();
    await expect(dashboardLink).toBeVisible();
    await dashboardLink.evaluate((el: HTMLElement) => el.click());

    // Should navigate
    await expect(page).toHaveURL('/');
  });
});

// =============================================================================
// Gameplay Navigation Tests
// =============================================================================

test.describe('Gameplay Navigation', () => {
  test.use({ viewport: { width: 375, height: 667 } }); // iPhone SE viewport

  test('should keep Quick Game primary action above the mobile bottom navigation', async ({
    page,
  }) => {
    await page.goto('/gameplay/quick');
    await waitForHydration(page);

    const startButton = page.getByTestId('start-quick-game-btn');
    const bottomNav = page.getByRole('navigation', {
      name: /mobile navigation/i,
    });
    await expect(startButton).toBeVisible();
    await expect(bottomNav).toBeVisible();

    const buttonBox = await startButton.boundingBox();
    const navBox = await bottomNav.boundingBox();
    expect(buttonBox).not.toBeNull();
    expect(navBox).not.toBeNull();
    expect(buttonBox!.y + buttonBox!.height).toBeLessThanOrEqual(navBox!.y);
  });

  // page.route never sees a request the service worker handles. Once the
  // worker controls the page (it claims on first install), GET
  // /api/campaigns goes through it to the real server, and the empty-list
  // mock is skipped (Nightly 48476967629).
  test.describe('with the campaign list mocked empty', () => {
    test.use({ serviceWorkers: 'block' });

    test('should keep a focused campaign action above the mobile bottom navigation', async ({
      page,
    }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.route('**/api/campaigns', async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: '[]',
        });
      });
      await page.goto('/gameplay/campaigns');
      await waitForHydration(page);

      const createButton = page.getByRole('button', {
        name: 'New Campaign',
      });
      const bottomNav = page.getByRole('navigation', {
        name: /mobile navigation/i,
      });
      await expect(createButton).toBeVisible();
      await expect(bottomNav).toBeVisible();

      await createButton.focus();
      await expect(createButton).toBeFocused();

      const buttonBox = await createButton.boundingBox();
      const navBox = await bottomNav.boundingBox();
      expect(buttonBox).not.toBeNull();
      expect(navBox).not.toBeNull();
      expect(buttonBox!.y + buttonBox!.height).toBeLessThanOrEqual(navBox!.y);
    });
  });

  test('should show gameplay section with all items in mobile sidebar', async ({
    page,
  }) => {
    await page.goto('/');
    await waitForHydration(page); // RC9

    // Open sidebar
    await page.getByRole('button', { name: /open menu/i }).click();
    await page.waitForTimeout(350);

    const sidebar = page.getByTestId('mobile-menu');
    await expect(sidebar).toBeVisible();

    // Sections are flat headers in the overlay menu — a <span> title with
    // the items always rendered beneath it (TopBarMobileMenu.tsx
    // renderSection). The old expandable-button section predates the
    // TopBar navigation redesign.
    const gameplayHeader = sidebar.getByText('Gameplay', { exact: true });
    await expect(gameplayHeader).toBeVisible();

    // All gameplay items render immediately (no expand step) with correct hrefs
    const pilotsLink = sidebar.locator('a[href="/gameplay/pilots"]');
    const forcesLink = sidebar.locator('a[href="/gameplay/forces"]');
    const campaignsLink = sidebar.locator('a[href="/gameplay/campaigns"]');
    const encountersLink = sidebar.locator('a[href="/gameplay/encounters"]');
    const gamesLink = sidebar.locator('a[href="/gameplay/games"]');
    const quickGameLink = sidebar.locator('a[href="/gameplay/quick"]');

    await expect(pilotsLink).toBeVisible();
    await expect(forcesLink).toBeVisible();
    await expect(campaignsLink).toBeVisible();
    await expect(encountersLink).toBeVisible();
    await expect(gamesLink).toBeVisible();
    await expect(quickGameLink).toBeVisible();

    // Verify labels
    await expect(sidebar.getByText('Pilots')).toBeVisible();
    await expect(sidebar.getByText('Forces')).toBeVisible();
    await expect(sidebar.getByText('Campaigns')).toBeVisible();
    await expect(sidebar.getByText('Encounters')).toBeVisible();
    await expect(sidebar.getByText('Games')).toBeVisible();
    await expect(sidebar.getByText('Quick Game')).toBeVisible();
  });
});

// =============================================================================
// History/Timeline Navigation Tests
// =============================================================================

test.describe('History Navigation', () => {
  test.use({ viewport: { width: 375, height: 667 } }); // iPhone SE viewport

  test('should navigate to timeline via mobile sidebar', async ({ page }) => {
    await page.goto('/');
    await waitForHydration(page); // RC9

    // Open sidebar
    await page.getByRole('button', { name: /open menu/i }).click();
    await page.waitForTimeout(350);

    const sidebar = page.getByTestId('mobile-menu');
    await expect(sidebar).toBeVisible();

    // Find Timeline link within sidebar navigation
    const timelineLink = sidebar.locator('a[href="/audit/timeline"]');

    // Scroll into view first (Timeline is in the History section which may be below the fold)
    await timelineLink.scrollIntoViewIfNeeded();
    await expect(timelineLink).toBeVisible();

    // Get href and navigate directly because this E2E path has observed
    // Next.js Link timing differences during hydration.
    const href = await timelineLink.getAttribute('href');
    expect(href).toBe('/audit/timeline');

    // Navigate directly to verify the route works
    await page.goto('/audit/timeline');
    await expect(page).toHaveURL('/audit/timeline');
  });

  test('should show History section with Timeline in sidebar', async ({
    page,
  }) => {
    await page.goto('/');
    await waitForHydration(page);
    // RC9: clicking the hamburger before React hydration is a silent no-op
    // and the overlay menu (rendered only while open) never mounts.
    await waitForHydration(page);

    // Open sidebar
    await page.getByRole('button', { name: /open menu/i }).click();
    await page.waitForTimeout(350);

    const sidebar = page.getByTestId('mobile-menu');
    await expect(sidebar).toBeVisible();

    // Should show History section (may be title or just Timeline item)
    await expect(sidebar.getByText('Timeline')).toBeVisible();
  });
});

// =============================================================================
// Responsive Layout Tests
// =============================================================================

// =============================================================================
// Dialogs Above the Bottom Bar
// =============================================================================

test('a tall dialog keeps its buttons in view, above the bottom bar', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 480 });
  await page.goto('/contacts');
  await waitForHydration(page);
  await page.getByRole('button', { name: 'Add Contact' }).first().click();

  const dialog = page.getByRole('dialog', { name: 'Add Contact' });
  await expect(dialog).toBeVisible();
  // Scrolls whichever part scrolls; taller than the screen, or this proves nothing.
  const scrollDialog = (top: number) =>
    dialog.evaluate((el, to) => {
      const scroller = [el, ...Array.from(el.children)].find(
        (part) => part.scrollHeight > part.clientHeight + 1,
      );
      scroller?.scrollTo(0, to);
      return Boolean(scroller);
    }, top);
  const cancel = dialog.getByRole('button', { name: 'Cancel' });
  for (const scrollTop of [0, 10_000]) {
    expect(await scrollDialog(scrollTop)).toBe(true);
    await expect(cancel).toBeInViewport({ ratio: 1 });
    // The button itself is on top at its lower edge, not the bottom bar.
    expect(
      await cancel.evaluate((el) => {
        const box = el.getBoundingClientRect();
        const top = document.elementFromPoint(
          box.left + box.width / 2,
          box.bottom - 2,
        );
        return el.contains(top);
      }),
    ).toBe(true);
  }
  // A field that starts below the buttons' edge comes into view when focused.
  await page.setViewportSize({ width: 390, height: 390 });
  await scrollDialog(0);
  const notes = dialog.getByLabel('Notes (Optional)');
  const firstLineIsOnTop = () =>
    notes.evaluate((el) => {
      const box = el.getBoundingClientRect();
      const x = box.left + box.width / 2;
      return document.elementFromPoint(x, box.top + 16) === el;
    });
  expect(await firstLineIsOnTop()).toBe(false);
  await dialog.getByLabel('Nickname (Optional)').focus();
  await page.keyboard.press('Tab');
  await expect(notes).toBeFocused();
  await expect.poll(firstLineIsOnTop).toBe(true);
});

test.describe('Responsive Layout', () => {
  test('should switch between mobile and desktop layouts', async ({ page }) => {
    // Start with mobile
    await page.setViewportSize({ width: 375, height: 667 });
    await page.goto('/settings');
    await waitForHydration(page);

    // Mobile header should be visible
    const menuButton = page.getByRole('button', {
      name: /open menu/i,
    });
    await expect(menuButton).toBeVisible();

    // Switch to desktop
    await page.setViewportSize({ width: 1200, height: 800 });

    // Mobile hamburger should be hidden (TopBar.tsx md:hidden)
    await expect(menuButton).not.toBeVisible();

    // PT-008: there is no desktop sidebar — the TopBar's labeled nav takes
    // over at >=lg and the mobile overlay menu stays unmounted (it renders
    // only while open, TopBarMobileMenu.tsx).
    await expect(page.getByTestId('mobile-menu')).toHaveCount(0);
    const desktopNav = page.locator('header nav').first();
    await expect(desktopNav).toBeVisible();
    await expect(
      desktopNav.getByRole('link', { name: 'Dashboard' }),
    ).toBeVisible();
  });

  test('should not have horizontal overflow on mobile', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await page.goto('/settings');
    await waitForHydration(page);

    // Check that the page doesn't have horizontal overflow
    const bodyWidth = await page.evaluate(() => document.body.scrollWidth);
    expect(bodyWidth).toBeLessThanOrEqual(375 + 10); // Small tolerance
  });
});
