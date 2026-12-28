import type { Page } from '@playwright/test';

/** The page shows a change before the server has it, so wait for its save. */
export async function saved(
  page: Page,
  id: string,
  change: () => Promise<unknown>,
): Promise<void> {
  const put = page.waitForResponse(
    (response) =>
      response.request().method() === 'PUT' &&
      response.url().includes(`/api/campaigns/${id}`) &&
      response.status() === 200,
  );
  await change();
  await put;
}
