/**
 * Pictures and measured faults of pages of a running app:
 *   npm run qc:ui-score -- http://127.0.0.1:3796 <out folder> /units /gameplay/encounters
 * A page that needs steps first (a lobby, a battle): call `scorePage` from your
 * own Playwright script once the page is in the state to judge.
 */
import type { Page } from '@playwright/test';

import { chromium } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

import type { IUiFault } from './measurePage.ts';

import { measurePage } from './measurePage.ts';

const WIDTHS = [
  { width: 1440, height: 900, hasTouch: false, isMobile: false },
  { width: 390, height: 844, hasTouch: true, isMobile: true },
] as const;

/** Takes the picture, measures, and writes both beside each other. */
export async function scorePage(
  page: Page,
  out: string,
  name: string,
): Promise<readonly IUiFault[]> {
  const faults = await page.evaluate(measurePage);
  const file = path.join(out, `${name}-${page.viewportSize()?.width ?? 0}`);
  fs.mkdirSync(out, { recursive: true });
  await page.screenshot({ path: `${file}.png`, fullPage: true });
  fs.writeFileSync(`${file}.json`, JSON.stringify(faults, null, 2));
  process.stdout.write(`${path.basename(file)}: ${faults.length} faults\n`);
  for (const { check, aspect, found } of faults)
    process.stdout.write(`  ${aspect.padEnd(12)} ${check}: ${found}\n`);
  return faults;
}

async function main([base, out, ...routes]: string[]): Promise<void> {
  if (!base || !out || !routes.length)
    throw new Error('Usage: score-pages.ts <base url> <out folder> <route>...');
  const browser = await chromium.launch();
  let total = 0;
  for (const { width, height, ...device } of WIDTHS) {
    const context = await browser.newContext({
      viewport: { width, height },
      ...device,
    });
    const page = await context.newPage();
    for (const route of routes) {
      await page.goto(base + route, { waitUntil: 'load', timeout: 90_000 });
      await page.waitForTimeout(1500);
      const name = route.replace(/^\/|\?.*$/g, '').replaceAll('/', '-');
      total += (await scorePage(page, out, name || 'home')).length;
    }
    await context.close();
  }
  await browser.close();
  process.exitCode = total ? 1 : 0;
}

if (import.meta.main) await main(process.argv.slice(2));
