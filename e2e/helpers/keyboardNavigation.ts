import { expect, type Locator, type Page } from '@playwright/test';

/** Reach controls by browser Tab order; never programmatically focus them. */
export async function tabTo(page: Page, target: Locator): Promise<void> {
  for (let i = 0; i < 160; i++) {
    // Firefox can leave focus on the last page control when Tab exits the
    // document. Walk backwards to an earlier control instead of assuming wrap.
    const direction = await target.evaluate((el) => {
      const active = document.activeElement;
      if (el === active) return null;
      return active &&
        active.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_PRECEDING
        ? 'Shift+Tab'
        : 'Tab';
    });
    if (!direction) return;
    await page.keyboard.press(direction);
  }
  await expect(target).toBeFocused();
}

export async function activate(
  page: Page,
  target: Locator,
  keyboard: boolean,
): Promise<void> {
  if (!keyboard) return target.click();
  await tabTo(page, target);
  await page.keyboard.press('Enter');
}

export async function fill(
  page: Page,
  target: Locator,
  value: string,
  keyboard: boolean,
  initialValue: string,
): Promise<void> {
  if (keyboard) await tabTo(page, target);
  // Both modes can select before the dialog's controlled value initializes.
  await expect(target).toHaveValue(initialValue);
  if (keyboard) {
    await page.keyboard.press('ControlOrMeta+A');
    await page.keyboard.insertText(value);
  } else {
    await target.fill(value);
  }
  await expect(target).toHaveValue(value);
  if (keyboard) await page.keyboard.press('Tab');
}
