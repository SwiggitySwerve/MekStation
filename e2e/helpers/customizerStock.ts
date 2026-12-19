import { expect, type Page } from '@playwright/test';

export async function loadStock(
  page: Page,
  search = 'Atlas AS7-D',
  variant = 'AS7-D',
  fromCurrentUnit = false,
): Promise<string> {
  if (!fromCurrentUnit) await page.goto('/customizer');
  const previousUnitId = new URL(page.url()).pathname.split('/')[2];
  await page
    .getByRole('button', {
      name: fromCurrentUnit ? 'Add Unit (Ctrl+O)' : 'Load from Library',
      exact: true,
    })
    .click();
  const library = page.getByRole('dialog', { name: 'Add Unit', exact: true });
  await library.getByRole('combobox').first().selectOption('canonical');
  await library
    .getByPlaceholder('Search by chassis or variant...')
    .fill(search);
  await library.getByText(variant, { exact: true }).click();
  await library.getByRole('button', { name: 'Load Unit', exact: true }).click();
  await expect(library).toBeHidden();
  await expect(page).toHaveURL(/\/customizer\/[0-9a-f-]{36}(?:\/[^/]+)?$/);
  await expect
    .poll(() => new URL(page.url()).pathname.split('/')[2])
    .not.toBe(previousUnitId);
  return new URL(page.url()).pathname;
}

export interface IStoredEquipment {
  instanceId: string;
  equipmentId: string;
  location?: string;
  slots?: number[];
}

export async function storedEquipment(
  page: Page,
  route?: string,
): Promise<IStoredEquipment[]> {
  return page.evaluate((pathname) => {
    const id = (pathname ?? location.pathname).split('/')[2];
    const raw = localStorage.getItem(`megamek-unit-${id}`);
    if (!raw) throw new Error(`No saved draft for ${id}`);
    return JSON.parse(raw).state.equipment as IStoredEquipment[];
  }, route);
}
