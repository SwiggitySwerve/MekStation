/** The home network controls shared by the host and guest specs. */
import {
  expect,
  test,
  type APIRequestContext,
  type Locator,
  type Page,
  type TestInfo,
} from '@playwright/test';

/** An earlier game can arrive from the saved list as the invite form opens. */
export async function fillHomeAddress(join: Locator, address: string) {
  const other = join.getByRole('button', { name: 'Join a Different Game' });
  const page = join.page();
  await page.addLocatorHandler(other, () => other.click());
  try {
    await join.getByLabel('Address').fill(address);
  } finally {
    await page.removeLocatorHandler(other);
  }
}

/** The same moment on a phone and on a desk, scrolled to `at`. */
export async function picture(
  page: Page,
  info: TestInfo,
  name: string,
  at?: Locator,
) {
  for (const size of [
    { width: 390, height: 844 },
    { width: 1440, height: 900 },
  ]) {
    await page.setViewportSize(size);
    await at?.scrollIntoViewIfNeeded();
    await page.screenshot({
      animations: 'disabled',
      path: info.outputPath(`${name}-${size.width}.png`),
    });
  }
}

/**
 * Shuts the door after each test of a spec, failed ones too. It outlives its
 * game by ten minutes, and the next spec on the same server would find it open.
 */
export async function closeDoor(request: APIRequestContext): Promise<void> {
  const closed = await request.delete('/api/multiplayer/home-door');
  expect(closed.status(), await closed.text()).toBe(200);
}

/**
 * Picks the first network when there are several. The test is skipped only
 * when the page says that this computer has none.
 */
export async function pickNetwork(panel: Locator): Promise<void> {
  const none = panel.getByText('This computer has no home network address.');
  if (await none.isVisible())
    test.skip(true, 'This computer has no home network.');
  const network = panel.getByLabel('Network');
  if (await network.isVisible()) await network.selectOption({ index: 1 });
}

/**
 * Opens the door from the host's page, before the battle or, when a player is
 * away, during it; what it shows to read out.
 */
export async function openDoor(
  host: Page,
): Promise<{ url: string; code: string }> {
  const door = host.getByTestId('home-door-control');
  const open = door.getByRole('button', {
    name: /^Let (a Friend Join|Friends Back In)$/,
  });
  // Pause options hide recovery until the host expands them. Outside a
  // pause, only the disclosure containing the reopen button needs opening.
  const options = host
    .getByTestId('match-pause-overlay')
    .getByRole('button', { name: 'Pause Options', expanded: false });
  const folded = door.locator(
    'details:not([open]):has(button) > summary:visible',
  );
  await expect(open.or(folded).or(options)).toBeVisible({ timeout: 20_000 });
  if (await options.isVisible()) await options.click();
  if (await folded.isVisible()) await folded.click();
  await expect(open).toBeVisible();
  await pickNetwork(door);
  await open.click();
  const address = /http:\/\/[\d.]+:\d+/;
  await expect(door).toContainText(address);
  const shown = (await door.textContent()) ?? '';
  return {
    url: address.exec(shown)?.[0] ?? '',
    code: /Code\s*([A-Z0-9]{4} [A-Z0-9]{4})/.exec(shown)?.[1] ?? '',
  };
}
