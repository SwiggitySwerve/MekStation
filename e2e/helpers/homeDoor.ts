/** The host's side of the home door, shared by its specs. */
import {
  expect,
  test,
  type Locator,
  type Page,
  type TestInfo,
} from '@playwright/test';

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

/** Opens the door from the host's page; what it shows to read out. */
export async function openDoor(
  host: Page,
): Promise<{ url: string; code: string }> {
  const door = host.getByTestId('home-door-control');
  const network = door.getByLabel('Network');
  const open = door.getByRole('button', { name: 'Let a Friend Join' });
  await expect(open).toBeVisible({ timeout: 20_000 });
  if (await network.isVisible()) await network.selectOption({ index: 1 });
  test.skip(await open.isDisabled(), 'This computer has no home network.');
  await open.click();
  const address = /http:\/\/[\d.]+:\d+/;
  await expect(door).toContainText(address);
  const shown = (await door.textContent()) ?? '';
  return {
    url: address.exec(shown)?.[0] ?? '',
    code: /Code\s*([A-Z0-9]{4} [A-Z0-9]{4})/.exec(shown)?.[1] ?? '',
  };
}
