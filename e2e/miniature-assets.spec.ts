import { test, expect, type Page, type TestInfo } from '@playwright/test';
import sharp from 'sharp';

import {
  closeBattleRoster,
  expectBattleRoster,
  openBattleRoster,
} from './helpers/battleRail';
import {
  beginPlayerMovement,
  plotGroundRoute,
} from './helpers/interactiveQuickSkirmish';
import {
  expectNonBlankRender,
  measureRenderedContrast,
} from './helpers/layout';
import { fixQuickSkirmishOpponent } from './helpers/quickSkirmishOpponents';
import {
  battlePanel,
  declineActivation,
  mapTools,
  moveStep,
  openOrders,
} from './helpers/sharedBattle';

// Let the missing-file test intercept the real first request even when the
// app installs its offline service worker during hydration.
test.use({
  serviceWorkers: 'block',
  launchOptions: {
    args: [
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      // Keep SwiftShader for Orbit. Rasterizing the 2D terrain through it
      // can block the first Tabletop PNG readback for the entire model wait.
      '--disable-gpu-rasterization',
    ],
  },
});
test.setTimeout(180_000);

test('workshop loads the selected STL conversion and can recover a missing file @game', async ({
  page,
}, info) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // Bodies only. The weapons this design carries are separate files, and a
  // checkout may or may not hold them.
  const bodies = new Set<string>();
  page.on('request', (r) => {
    const path = new URL(r.url()).pathname;
    if (/^\/miniatures\/.*\.glb$/.test(path)) bodies.add(path);
  });
  await page.setViewportSize({ width: 1440, height: 980 });
  const url = /\/miniatures\/atlas-original\.studio\.glb(?:\?.*)?$/;
  await page.route(url, (r) => r.fulfill({ status: 503 }));
  await page.goto('/gameplay/miniatures', { timeout: 90_000 });
  const viewer = page.getByRole('region', { name: 'Model Comparison' });
  const painted = viewer.locator(
    'svg[data-miniature-asset] image[data-miniature-render="smooth"]',
  );
  const retry = viewer.getByRole('button', { name: 'Retry Model' });
  await expect(retry).toBeVisible({ timeout: 40_000 });
  // A failed preview should scroll away when a phone user reaches Retry.
  await page.setViewportSize({ width: 390, height: 844 });
  const unavailable = viewer.getByText('Preview unavailable', { exact: true });
  await expect(unavailable).toBeVisible();
  await retry.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await expect(retry).toBeInViewport({ ratio: 1 });
  const placeholder = await unavailable.boundingBox();
  const rotation = await viewer
    .getByRole('group', { name: 'Rotation', exact: true })
    .boundingBox();
  if (!placeholder || !rotation) throw new Error('Missing preview or rotation');
  expect(placeholder.y + placeholder.height).toBeLessThanOrEqual(rotation.y);
  await page.screenshot({ path: info.outputPath('unavailable-phone.png') });
  await page.unroute(url);
  await retry.click();
  await expect(painted).toHaveCount(1, { timeout: 15_000 });
  await expect(retry).toHaveCount(0);
  await viewer
    .getByRole('combobox', { name: 'Force Paint' })
    .evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await expect(viewer.locator('svg[data-sculpt="candidate"]')).toBeInViewport({
    ratio: 1,
  });
  await page.screenshot({ path: info.outputPath('recovered-phone.png') });
  await page.setViewportSize({ width: 1440, height: 980 });
  const modelsOnly = page
    .getByRole('region', { name: 'Miniature Catalog' })
    .getByRole('button', { name: '3D Only', exact: true });
  await expect(modelsOnly).toHaveAttribute('aria-pressed', 'false');
  await modelsOnly.click();
  await expect(modelsOnly).toHaveAttribute('aria-pressed', 'true');
  // next/image rewrites `src` to an absolute URL after mount when the image
  // has an error handler, so match the path rather than a prefix.
  await expect(
    page
      .getByRole('region', { name: 'Miniature Catalog' })
      .locator('img[src*="/miniatures/"]'),
  ).toHaveCount(12);
  expect([...bodies]).toEqual(['/miniatures/atlas-original.studio.glb']);
  await viewer.getByText('Source Details', { exact: true }).click();
  await expect(
    viewer.getByRole('link', { name: 'Studio GLB' }),
  ).toHaveAttribute('download', '');
  await page.screenshot({ path: info.outputPath('atlas-workshop.png') });
  await viewer.getByRole('button', { name: 'Compare Current Map' }).click();
  await expect(painted).toHaveCount(2);
  await viewer.getByRole('button', { name: 'Rotate Right' }).click();
  await viewer.getByText('View', { exact: true }).click();
  await viewer.getByRole('combobox', { name: 'Pose' }).selectOption('prone');
  const proneAtlas = viewer.locator(
    'svg[data-miniature-asset="atlas-original"][data-posture="prone"]',
  );
  await expect(proneAtlas).toHaveCount(2);
  // Inspection keeps the selected artist model and pose in the studio pane.
  const internals = viewer.getByRole('button', { name: 'Internals' });
  await internals.click();
  await expect(internals).toHaveAttribute('aria-pressed', 'true');
  await expect(
    proneAtlas
      .and(viewer.locator('[data-sculpt="candidate"]'))
      .locator('image[data-miniature-render="smooth"]'),
  ).toBeVisible();
  await viewer.getByRole('button', { name: 'Reset View' }).click();
  await expect(internals).toHaveAttribute('aria-pressed', 'false');
  await expect(painted).toHaveCount(1);
  await page.setViewportSize({ width: 360, height: 800 });
  await page.getByRole('searchbox').fill('MAD-3D');
  const appearance = viewer.getByRole('combobox', { name: 'Battle Miniature' });
  await appearance.selectOption('marauder-leaning');
  await expect(
    viewer.locator('[data-miniature-asset="marauder-leaning"] image'),
  ).toHaveCount(1);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    ),
  ).toBeLessThanOrEqual(1);
  // The controls can be taller than a phone. Bring the actual rendered
  // model back into view after changing the selection below it.
  const phoneModel = viewer.locator(
    'svg[data-miniature-asset="marauder-leaning"]',
  );
  await phoneModel.evaluate((svg) => svg.scrollIntoView({ block: 'center' }));
  await expectNonBlankRender(phoneModel, 'Marauder on a compact display');
  await page.screenshot({ path: info.outputPath('marauder-phone.png') });
  await page.reload();
  await page.getByRole('searchbox').fill('MAD-3D');
  await expect(appearance).toHaveValue('marauder-leaning');
  await expect(
    viewer.locator('[data-miniature-asset="marauder-leaning"] image'),
  ).toHaveCount(1);
  expect(errors).toEqual([]);
});

// @spec docs/miniature-weapon-mounts.md
test('3D Only shows a walking LAM and both Peacekeeper weights @game', async ({
  page,
}, info) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.setViewportSize({ width: 1440, height: 980 });
  await page.goto('/gameplay/miniatures', { timeout: 90_000 });
  const catalog = page.getByRole('region', { name: 'Miniature Catalog' });
  const viewer = page.getByRole('region', { name: 'Model Comparison' });
  const models = catalog.getByRole('button', { name: '3D Only', exact: true });
  await models.click();
  await expect(models).toHaveAttribute('aria-pressed', 'true');
  await expect(catalog.getByText(/1–12 of 754$/)).toBeVisible();
  for (const [chassis, tons, id] of [
    ['Pwwka', 30, 'pwwka-original'],
    ['Peacekeeper', 25, 'peacekeeper-25t-original'],
    ['Peacekeeper', 95, 'peacekeeper-95t-original'],
  ] as const) {
    await catalog.getByRole('searchbox').fill(chassis);
    const card = catalog.getByRole('button', {
      name: new RegExp('^Inspect ' + chassis + ' .*' + tons + ' t$'),
    });
    const thumb = card.locator('img[src*="/miniatures/' + id + '.webp"]');
    await expect(thumb).toBeVisible();
    await thumb.scrollIntoViewIfNeeded();
    await thumb.evaluate((image: HTMLImageElement) => image.decode());
    await card.click();
    const model = viewer.locator('svg[data-miniature-asset="' + id + '"]');
    await expect(
      model.locator('image[data-miniature-render="smooth"]'),
    ).toBeVisible({ timeout: 25_000 });
    await expectNonBlankRender(model, id);
    await model.screenshot({ path: info.outputPath(id + '.png') });
  }
  expect(errors).toEqual([]);
});

async function unitSelection(page: Page) {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.clock.setFixedTime(new Date('2026-12-16T12:00:00Z'));
  await page.goto('/gameplay/quick?seed=284', {
    waitUntil: 'domcontentloaded',
    timeout: 90_000,
  });
  const start = page.getByRole('button', { name: /start quick game/i });
  const heading = page.getByRole('heading', { name: /select your units/i });
  await expect(start.or(heading)).toBeVisible({ timeout: 30_000 });
  if (await start.isVisible()) await start.click();
}

async function enterBattle(page: Page, { fixedOpponent = false } = {}) {
  await page.getByTestId('next-step-btn').click();
  // Allied Reinforcements would add a unit to the chosen roster. Keep the
  // route affordable too, since darkness or fog can add 3 MP per hex.
  await page.getByLabel('Battle Modifiers', { exact: true }).fill('0');
  await page
    .getByRole('combobox', { name: 'Light', exact: true })
    .selectOption('daylight');
  await page
    .getByRole('combobox', { name: 'Weather', exact: true })
    .selectOption('clear');
  await page.getByTestId('generate-scenario-btn').click();
  if (fixedOpponent) {
    await expect(page.getByTestId('interactive-skirmish-btn')).toBeEnabled({
      timeout: 25_000,
    });
    await fixQuickSkirmishOpponent(page, true);
  }
  await page.getByTestId('interactive-skirmish-btn').click({ timeout: 25_000 });
  await page.waitForURL(/\/gameplay\/games\/[^/?]+$/, { timeout: 90_000 });
  await expect(page.getByTestId('game-session')).toBeVisible({
    timeout: 30_000,
  });
  const playerUnits = await page.evaluate(() =>
    window.__ZUSTAND_STORES__?.gameplay
      .getState()
      .session?.units.filter((u) => String(u.side) === 'player')
      .map((u) => ({ id: u.id, ref: u.unitRef })),
  );
  return playerUnits!;
}

/**
 * The shared battle surface keeps Orbit in the Map flyout's View group; the
 * Map trigger closes the flyout again so it cannot cover the Orbit camera.
 */
async function enterOrbit(page: Page) {
  const panel = await mapTools(page, 'View');
  await panel.getByTestId('battle-view-3d-toggle').click();
  await closeMapTools(page);
  await expect(page.getByTestId('battle-view-3d')).toHaveAttribute(
    'data-frame-rendered',
    'true',
    { timeout: 40_000 },
  );
}

test('the Workshop previews a weapon mount, compares it with the original, applies it and restores Automatic @game', async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto('/gameplay/miniatures', { timeout: 90_000 });
  const viewer = page.getByRole('region', { name: 'Model Comparison' });
  const catalog = page.getByRole('region', { name: 'Miniature Catalog' });
  const moreFilters = catalog.getByText('More Filters', { exact: true });
  await moreFilters.click();
  await catalog.getByRole('button', { name: 'Weapon Mounts' }).click();
  // Mounts are paged; find this one by name as a player would.
  await catalog.getByRole('searchbox').fill('Butterbee');
  const card = catalog.getByRole('button', {
    name: /Preview Catapult .*Butterbee/,
  });
  await expect(card).toHaveCount(1);
  const appearance = viewer.getByRole('combobox', { name: 'Battle Miniature' });
  await expect(appearance).toHaveValue('');
  await card.click();
  // Previewing never changes a battle appearance.
  await expect(card).toHaveAttribute('aria-pressed', 'true');
  await expect(appearance).toHaveValue('');
  expect(
    await page.evaluate(() => localStorage.getItem('mekstation.miniatures.v1')),
  ).toBeNull();
  const use = catalog.getByRole('group', {
    name: /^Battle Appearance For Catapult .*Butterbee/,
  });
  await expect(use).toContainText('In battle: Automatic');
  await use.getByRole('button', { name: 'Use In Battle' }).click();
  await expect(appearance).toHaveValue('trial-c1-butterbee');
  await expect(use).toContainText(
    'In battle: this weapon mount, chosen for this design.',
  );
  await expect(card).toContainText('In Battle');
  await viewer.getByRole('button', { name: 'Compare Original' }).click();
  const original = viewer.locator(
    'svg[data-miniature-asset="catapult-cplt-c1"]',
  );
  const trial = viewer.locator(
    'svg[data-miniature-asset="trial-c1-butterbee"]',
  );
  await expect(original.locator('image')).toBeVisible();
  await expect(trial.locator('image')).toBeVisible();
  await page.screenshot({ path: info.outputPath('butterbee-workshop.png') });
  await page.setViewportSize({ width: 390, height: 844 });
  await expectNonBlankRender(trial, 'Paired SRM 6 launchers at phone width');
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    ),
  ).toBeLessThanOrEqual(1);
  await use.getByRole('button', { name: 'Use Automatic' }).click();
  await expect(appearance).toHaveValue('');
  await expect(card).not.toContainText('In Battle');
  // Changing the Battle miniature choice ends the preview.
  await appearance.selectOption('catapult-cplt-c1');
  await appearance.selectOption('');
  await expect(trial).toHaveCount(0);
  await expect(
    viewer.locator('svg[data-miniature-asset="catapult-original"] image'),
  ).toBeVisible();
  // With the switch on, Automatic shows the fitted weapons for this design
  // and an explicit choice of the original print still wins.
  const mountSwitch = catalog.getByRole('switch', {
    name: 'Show Fitted Weapon Mounts',
  });
  if (!(await mountSwitch.isVisible())) await moreFilters.click();
  await expect(mountSwitch).toBeVisible();
  await expect(mountSwitch).toHaveAttribute('aria-checked', 'false');
  await mountSwitch.focus();
  await page.keyboard.press('Space');
  await expect(mountSwitch).toHaveAttribute('aria-checked', 'true');
  await expect(appearance).toHaveValue('');
  await expect(appearance.locator('option[value=""]')).toHaveText(
    /^Automatic · Fitted Weapons \(.*SRM 6.*\)$/,
  );
  await expect(trial.locator('image')).toBeVisible();
  await expect(use).toContainText(
    'In battle: Automatic, which shows this weapon mount while Show Fitted Weapon Mounts is on.',
  );
  await appearance.selectOption('catapult-cplt-c1');
  await expect(trial).toHaveCount(0);
  await expect(original.locator('image')).toBeVisible();
  await expect(use).toContainText('the original print');
  for (const control of [
    mountSwitch,
    use.getByRole('button', { name: 'Use In Battle' }),
    use.getByRole('button', { name: 'Use Automatic' }),
  ]) {
    const size = await control.boundingBox();
    expect(size?.height).toBeGreaterThanOrEqual(44);
  }
  await expect(page.locator('body')).not.toContainText(/\btrial\b/i);
});

// Both renderers shade the armor. Look for the chosen magenta through changes
// in brightness, away from any paint control or other UI swatch.
async function magentaPixels(png: Buffer) {
  const rgba = await sharp(png).ensureAlpha().raw().toBuffer();
  let count = 0;
  for (let i = 0; i < rgba.length; i += 4) {
    if (rgba[i + 3] > 128 && Math.min(rgba[i], rgba[i + 2]) > rgba[i + 1] + 65)
      count++;
  }
  return count;
}

async function orbitPaint(page: Page, id: string) {
  const point = await page.evaluate(
    (unit) => window.__MEKSTATION_BATTLE_VIEW_3D__?.projectUnit(unit),
    id,
  );
  if (!point) throw new Error('No Orbit position for ' + id);
  const clip = { x: point.x - 40, y: point.y - 40, width: 80, height: 80 };
  return magentaPixels(await page.screenshot({ clip }));
}

test('Force paint from Quick Game changes only the player on Tabletop and Orbit and resets live @game', async ({
  page,
}, info) => {
  await unitSelection(page);
  await page
    .getByRole('button', { name: /Atlas AS7-D/ })
    .first()
    .click();
  const appearance = page.getByRole('combobox', {
    name: 'Battle Miniature For Atlas AS7-D',
  });
  await appearance.selectOption('atlas-r3');
  const options = page.getByTestId('force-paint-options');
  await expect(options.locator('[data-miniature-asset]')).toHaveCount(0);
  await options.locator('summary').click();
  const preview = options.locator('[data-miniature-asset="atlas-r3"] image');
  await expect(preview).toBeVisible({ timeout: 25_000 });
  const team = await preview.getAttribute('href');
  const paint = page.getByRole('combobox', { name: 'Force Paint' });
  await paint.selectOption({ label: 'Clan Wolf' });
  await page.getByRole('button', { name: 'Use Team Colors' }).click();
  await expect(paint).toHaveValue('team');
  await expect(appearance).toHaveValue('atlas-r3');
  await paint.selectOption('custom');
  await page.getByLabel('Armor', { exact: true }).fill('#ff00ff');
  await page.getByLabel('Trim', { exact: true }).fill('#00cc99');
  await expect(appearance).toHaveValue('atlas-r3');
  await expect.poll(() => preview.getAttribute('href')).not.toBe(team);
  const painted = (await preview.getAttribute('href'))!;
  expect(
    await magentaPixels(Buffer.from(painted.split(',')[1], 'base64')),
  ).toBeGreaterThan(5);
  await shot(page, info, 'paint-quick-game');

  // The shared skirmish fixture puts a real Awesome opposite the Atlas.
  const players = await enterBattle(page, { fixedOpponent: true });
  expect(players.map((unit) => unit.ref)).toEqual(['atlas-as7-d']);
  const player = players[0].id;
  const enemy = 'fixed-opponent-1';
  const atlas = page.getByTestId('unit-token-' + player);
  const image = atlas.locator('[data-miniature-asset="atlas-r3"] image');
  const other = page
    .getByTestId('unit-token-' + enemy)
    .locator('[data-miniature-asset="awesome-original"] image');
  await expect(image).toBeVisible({ timeout: 25_000 });
  await expect(other).toBeVisible({ timeout: 25_000 });
  const opponent = await other.getAttribute('href');
  const wedge = atlas.getByTestId('tabletop-mech-wedge');
  const sideColor = await wedge.getAttribute('fill');
  const tabletopPaint = async () => {
    const href = await image.getAttribute('href');
    if (!href?.startsWith('data:image/png;base64,'))
      throw new Error('Missing Atlas PNG');
    return magentaPixels(Buffer.from(href.split(',')[1], 'base64'));
  };
  expect(await tabletopPaint()).toBeGreaterThan(5);
  await shot(page, info, 'paint-tabletop');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await enterOrbit(page);
  const models = () =>
    page.evaluate(
      (ids) =>
        ids.map((id) => window.__MEKSTATION_BATTLE_VIEW_3D__?.miniatureId(id)),
      [player, enemy],
    );
  await expect.poll(models).toEqual(['atlas-r3', 'awesome-original']);
  await expect.poll(() => orbitPaint(page, player)).toBeGreaterThan(5);
  expect(await orbitPaint(page, enemy)).toBe(0);
  await shot(page, info, 'paint-orbit');

  // Reset from the Workshop without remounting the active WebGL scene.
  const workshop = await page.context().newPage();
  await workshop.goto('/gameplay/miniatures');
  await expect(workshop.getByLabel('Armor', { exact: true })).toHaveValue(
    '#ff00ff',
  );
  await expect(workshop.getByLabel('Trim', { exact: true })).toHaveValue(
    '#00cc99',
  );
  await workshop.getByRole('button', { name: 'Use Team Colors' }).click();
  await workshop.close();
  await expect.poll(() => orbitPaint(page, player)).toBe(0);
  expect(await models()).toEqual(['atlas-r3', 'awesome-original']);
  await shot(page, info, 'paint-orbit-reset');
  await leaveOrbit(page);
  await expect(image).toBeVisible({ timeout: 25_000 });
  expect(await tabletopPaint()).toBe(0);
  expect((await other.getAttribute('href')) === opponent).toBe(true);
  await expect(wedge).toHaveAttribute('fill', sideColor!);
  await shot(page, info, 'paint-tabletop-reset');
});

test('Quick Game uses the Catapult C1 and Jenner D sculpts automatically in both map views @game', async ({
  page,
}, info) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await unitSelection(page);
  await page.getByRole('button', { name: 'Browse 3D Models' }).click();
  const choices = [
    ['Catapult', 'CPLT-C1', 'catapult-cplt-c1', 'catapult-original'],
    ['Jenner', 'JR7-D', 'jenner-jr7-d', 'jenner-original'],
  ] as const;
  for (const [name, code] of choices) {
    await page.getByRole('searchbox', { name: 'Search 3D units' }).fill(code);
    await page
      .getByRole('button', { name: `Add ${name} ${code}`, exact: true })
      .click();
    await expect(
      page.getByRole('combobox', {
        name: `Battle Miniature For ${name} ${code}`,
      }),
    ).toBeVisible();
  }
  const players = await enterBattle(page);
  const ids = choices.map(([, , id]) => id);
  const models = choices.map(([, , , model]) => model);
  expect(players.map((unit) => unit.ref).sort()).toEqual(ids);
  for (const model of models) {
    const token = page.locator(
      `[data-testid=tabletop-mech-model][data-miniature-asset="${model}"] image`,
    );
    await expect(token.first()).toBeVisible({ timeout: 25_000 });
  }
  await page.screenshot({ path: info.outputPath('pair-tabletop.png') });
  await enterOrbit(page);
  await expect
    .poll(() =>
      page.evaluate(
        (units) =>
          units.map((id) =>
            window.__MEKSTATION_BATTLE_VIEW_3D__?.miniatureId?.(id),
          ),
        ids.map((ref) => players.find((unit) => unit.ref === ref)!.id),
      ),
    )
    .toEqual(models);
  await page.screenshot({ path: info.outputPath('pair-orbit.png') });
  expect(errors).toEqual([]);
});

test('Quick Game keeps the selected stock design and displays its chosen miniature on Tabletop and Orbit @game', async ({
  page,
}, info) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await unitSelection(page);
  await page.getByRole('button', { name: /Atlas AS7-D/ }).click();
  await page.getByRole('button', { name: 'Browse 3D Models' }).click();
  await page.getByRole('searchbox', { name: 'Search 3D units' }).fill('AGS-6F');
  await page
    .getByRole('button', { name: 'Add Argus AGS-6F', exact: true })
    .click();
  const appearance = page.getByRole('combobox', {
    name: 'Battle Miniature For Argus AGS-6F',
  });
  await appearance.selectOption('argus-ags-5d');
  await page.screenshot({ path: info.outputPath('stock-force.png') });
  const playerUnits = await enterBattle(page);
  expect(playerUnits?.map((u) => u.ref)).toEqual(
    expect.arrayContaining(['argus-ags-6f', 'atlas-as7-d']),
  );
  const argus = playerUnits.find((u) => u.ref === 'argus-ags-6f')!;
  const table = page.locator(
    '[data-testid=tabletop-mech-model][data-miniature-asset="argus-ags-5d"]',
  );
  await expect(table.locator('image')).toHaveCount(1, { timeout: 25_000 });
  await expect(
    page.locator('[data-miniature-asset="atlas-original"] image').first(),
  ).toBeVisible();
  await page.screenshot({ path: info.outputPath('tabletop.png') });
  await enterOrbit(page);
  await expect
    .poll(() =>
      page.evaluate(
        (id) => window.__MEKSTATION_BATTLE_VIEW_3D__?.miniatureId?.(id),
        argus.id,
      ),
    )
    .toBe('argus-ags-5d');
  await checkOrbitTurns(page);
  await page.screenshot({ path: info.outputPath('orbit.png') });
  await leaveOrbit(page);
  await expect(table.locator('image')).toBeVisible();
  // The turn checks above need motion. From here a selected unit and its
  // drafted route redraw every frame, and under software WebGL a screenshot
  // or click can wait more than 10 s for one (Nightly 50474331613).
  await page.emulateMedia({ reducedMotion: 'reduce' });

  // Enter the v4 player movement and act with the Argus whichever player
  // unit the activation order puts first.
  await beginPlayerMovement(page);
  if ((await activeUnitId(page)) !== argus.id) {
    await declineActivation(page).click();
  }
  await expect
    .poll(() => activeUnitId(page), { timeout: 30_000 })
    .toBe(argus.id);
  await openBattleRoster(page);
  await expect(page.getByTestId('rail-unit-' + argus.id)).toHaveAttribute(
    'aria-current',
    'true',
  );
  await closeBattleRoster(page);
  await expect(page.getByTestId('desktop-battle')).toBeVisible();
  await expect(moveStep(page)).toHaveAttribute(
    'data-move-step',
    'plot-or-stay',
  );
  await expect.poll(async () => (await draft(page)).actor).toBe(argus.id);
  await expectArgus(page, table, 'desktop-battle');
  await shot(page, info, 'argus-selected-movement');

  await plotGroundRoute(page, 'mouse');
  await openOrders(page);
  await page.getByTestId('budget-option-run').click();
  const edge = page.getByTestId('facing-picker-glyph');
  await expect(edge).toHaveAttribute('data-facing', /^[0-5]$/);
  const next = (Number(await edge.getAttribute('data-facing')) + 1) % 6;
  const turn = page.getByTestId('facing-picker-trigger');
  if ((await turn.getAttribute('aria-expanded')) !== 'true') await turn.click();
  await page.getByRole('button', { name: 'Turn right', exact: true }).click();
  await expect(edge).toHaveAttribute('data-facing', String(next));
  await checkDraftMarks(page, next);
  const staged = await draft(page);
  expect(staged.items.length).toBeGreaterThan(0);
  await info.attach('argus-draft.json', {
    body: JSON.stringify(staged, null, 2),
    contentType: 'application/json',
  });
  await expectArgus(page, table, 'desktop-battle');
  const atlas = playerUnits.find((u) => u.ref === 'atlas-as7-d')!;
  await expectNameplateClearOfRoute(page, argus.id, atlas.id);
  await shot(page, info, 'argus-draft');
  await checkOrbitRouteTotal(page, info);
  expect(await draft(page)).toEqual(staged);
  await expectArgus(page, table, 'desktop-battle');
  await checkDraftMarks(page, next);

  // The same board and draft stay mounted across the breakpoint.
  const mounted = await page.getByTestId('hex-map-container').elementHandle();
  await page.setViewportSize({ width: 900, height: 1180 });
  await expect(page.getByTestId('compact-battle')).toBeVisible();
  await expectArgus(page, table, 'compact-battle');
  await checkDraftMarks(page, next);
  expect(await draft(page)).toEqual(staged);
  await shot(page, info, 'argus-compact');

  expect(await mounted!.evaluate((node) => node.isConnected)).toBe(true);
  await expect(page.getByTestId('compact-orders')).toBeEnabled();
  const map = page.getByTestId('compact-map');
  const toggle = page
    .getByTestId('zoom-controls')
    .getByTestId('battle-view-3d-toggle');
  await map.click();
  await toggle.click();
  await expect(toggle).toBeFocused();
  await map.click();
  await expect(page.getByTestId('battle-view-3d')).toHaveAttribute(
    'data-frame-rendered',
    'true',
    { timeout: 40_000 },
  );
  await expect
    .poll(() =>
      page.evaluate(
        (id) => window.__MEKSTATION_BATTLE_VIEW_3D__?.miniatureId?.(id),
        argus.id,
      ),
    )
    .toBe('argus-ags-5d');
  await expect(page.getByTestId('compact-unit')).toHaveAttribute(
    'aria-label',
    /Argus/,
  );
  expect(await draft(page)).toEqual(staged);
  await shot(page, info, 'argus-compact-orbit');
  await checkOrbitTurns(page);
  expect(await draft(page)).toEqual(staged);
  await map.click();
  await toggle.click();
  await expect(toggle).toBeFocused();
  await map.click();
  await expectArgus(page, table, 'compact-battle');
  await checkDraftMarks(page, next);
  expect(await draft(page)).toEqual(staged);
  await shot(page, info, 'argus-compact-tabletop');
  expect(errors).toEqual([]);
});

async function checkDraftMarks(page: Page, facing: number) {
  const total = page.getByTestId('waypoint-route-total');
  await expect(total.locator('[data-route-facing]')).toHaveAttribute(
    'data-route-facing',
    String(facing),
  );
  await expect(total).toBeInViewport({ ratio: 1 });
  const marks = await total.evaluate((badge) => {
    const board = badge.closest('svg')!;
    const arrow = board.querySelector(
      '[data-testid="movement-arrow"][data-state="pending"]',
    )!;
    const chips = [
      ...board.querySelectorAll('[data-testid^="hex-movement-badge-"]'),
    ];
    // With the same mode and cost beside a direct Lock In, the destination
    // keeps only its heading arrow; otherwise the price plate is painted.
    const price = (
      badge.querySelector('rect') ?? badge.querySelector('[data-route-facing]')!
    ).getBoundingClientRect();
    const pivots = [
      ...board.querySelectorAll('[data-pivot-facing-change] rect'),
    ];
    return {
      prices: chips.length,
      readable: chips.every((chip) =>
        Boolean(
          arrow.compareDocumentPosition(chip) &
          Node.DOCUMENT_POSITION_FOLLOWING,
        ),
      ),
      pivots: pivots.length,
      clear: pivots.every((pivot) => {
        const b = pivot.getBoundingClientRect();
        return (
          b.right <= price.left ||
          b.left >= price.right ||
          b.bottom <= price.top ||
          b.top >= price.bottom
        );
      }),
    };
  });
  expect(marks.prices).toBeGreaterThan(0);
  expect(marks.readable).toBe(true);
  expect(marks.pivots).toBeGreaterThan(0);
  expect(marks.clear).toBe(true);
}

/**
 * A unit's nameplate must not sit on the pending route of another unit.
 * Both shapes are mapped to client pixels through their own screen
 * transforms, so the tabletop tilt and camera turn are what is measured.
 * The route counts with half its outline stroke.
 */
async function expectNameplateClearOfRoute(
  page: Page,
  routeUnitId: string,
  labelUnitId: string,
) {
  const result = await page.evaluate(
    ({ routeUnitId, labelUnitId }) => {
      type P = { x: number; y: number };
      const toClient = (el: SVGGraphicsElement, pts: P[]) => {
        const m = el.getScreenCTM()!;
        return pts.map(({ x, y }) => ({
          x: m.a * x + m.c * y + m.e,
          y: m.b * x + m.d * y + m.f,
        }));
      };
      const arrow = document.querySelector(
        `[data-testid="movement-arrow"][data-state="pending"][data-unit-id="${CSS.escape(routeUnitId)}"]`,
      );
      const tag = document.querySelector(
        `[data-testid="tabletop-label"][data-unit-id="${CSS.escape(labelUnitId)}"]`,
      );
      const missing = {
        plate: false,
        points: 0,
        area: 0,
        clearance: -Infinity,
      };
      if (!arrow || !tag) return { ...missing, arrow: !!arrow, tag: !!tag };
      // The widest stroked polyline is the route's outline.
      const lines = [...arrow.querySelectorAll('polyline')];
      const shaft = lines.reduce((a, b) =>
        Number(b.getAttribute('stroke-width')) >
        Number(a.getAttribute('stroke-width'))
          ? b
          : a,
      );
      const shaftCtm = shaft.getScreenCTM()!;
      const half =
        (Number(shaft.getAttribute('stroke-width')) / 2) *
        Math.sqrt(Math.abs(shaftCtm.a * shaftCtm.d - shaftCtm.b * shaftCtm.c));
      const route = toClient(
        shaft,
        Array.from(shaft.points, (p) => ({ x: p.x, y: p.y })),
      );
      // The visible plate is the largest painted rect outside any marker.
      const plates = [...tag.querySelectorAll('rect')].filter((r) => {
        const fill = r.getAttribute('fill');
        return (
          fill &&
          fill !== 'none' &&
          fill !== 'transparent' &&
          !r.closest('[data-testid="tabletop-label-target-marker"]')
        );
      });
      const plate = plates.reduce<SVGRectElement | null>(
        (a, b) =>
          !a ||
          b.width.baseVal.value * b.height.baseVal.value >
            a.width.baseVal.value * a.height.baseVal.value
            ? b
            : a,
        null,
      );
      if (!plate) return { ...missing, arrow: true, tag: true };
      const { x, y, width, height } = plate.getBBox();
      const quad = toClient(plate, [
        { x, y },
        { x: x + width, y },
        { x: x + width, y: y + height },
        { x, y: y + height },
      ]);
      const cross = (o: P, a: P, b: P) =>
        (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
      const inside = (p: P) => {
        const s = quad.map((q, i) => Math.sign(cross(q, quad[(i + 1) % 4], p)));
        return s.every((v) => v >= 0) || s.every((v) => v <= 0);
      };
      const toSeg = (p: P, a: P, b: P) => {
        const dx = b.x - a.x,
          dy = b.y - a.y;
        const t = Math.max(
          0,
          Math.min(
            1,
            ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1),
          ),
        );
        return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
      };
      const segGap = (a: P, b: P, c: P, d: P) =>
        Math.sign(cross(a, b, c)) * Math.sign(cross(a, b, d)) < 0 &&
        Math.sign(cross(c, d, a)) * Math.sign(cross(c, d, b)) < 0
          ? 0
          : Math.min(
              toSeg(a, c, d),
              toSeg(b, c, d),
              toSeg(c, a, b),
              toSeg(d, a, b),
            );
      let gap = Infinity;
      for (let i = 1; i < route.length; i++) {
        const a = route[i - 1],
          b = route[i];
        if (inside(a) || inside(b)) gap = 0;
        for (let j = 0; j < 4; j++)
          gap = Math.min(gap, segGap(a, b, quad[j], quad[(j + 1) % 4]));
      }
      return {
        arrow: true,
        tag: true,
        plate: true,
        points: route.length,
        area: width * height,
        clearance: gap - half,
      };
    },
    { routeUnitId, labelUnitId },
  );
  expect(result, 'pending route and nameplate both render').toMatchObject({
    arrow: true,
    tag: true,
    plate: true,
  });
  expect(result.points).toBeGreaterThanOrEqual(2);
  expect(result.area).toBeGreaterThan(0);
  expect(
    result.clearance,
    'nameplate stays off the pending route',
  ).toBeGreaterThan(0);
}

/**
 * Orbit restates the drafted Run route the Tabletop badge shows, fully on
 * screen and clear of the camera controls.
 */
async function checkOrbitRouteTotal(page: Page, info: TestInfo) {
  const tabletopTotal = page.getByTestId('waypoint-route-total');
  const label = await tabletopTotal.getAttribute('aria-label');
  expect(label).toMatch(/^Run total \d+ MP, facing \w+$/);
  // A drafted route flows in Orbit, so the view draws every frame. Under
  // software WebGL that starves screenshots and clicks. With reduced motion
  // the route is drawn once, as in battle-view-3d.spec.ts. The draft stays
  // for the rest of the test, so the setting does too.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await enterOrbit(page);
  await expect(page.getByTestId('battle-view-3d')).toHaveAttribute(
    'data-reduced-motion',
    'true',
  );
  const status = page.getByTestId('battle-view-3d-route-total');
  await expect(status).toHaveText(label!);
  await expect(status).toHaveRole('status');
  await expect(status).toHaveCSS('clip-path', 'inset(50%)');
  await checkOrbitTurns(page);
  await expect(status).toHaveText(label!);
  await shot(page, info, 'argus-orbit-route-total');
  await leaveOrbit(page);
  await expect(page.getByTestId('battle-view-3d')).toHaveCount(0);
}

/** Orbit's own toggle sits in the Map flyout, which has no section in Orbit. */
async function leaveOrbit(page: Page) {
  const map = page.getByTestId('compact-map');
  if ((await map.getAttribute('aria-expanded')) !== 'true') await map.click();
  const panel = battlePanel(page);
  await expect(panel).toHaveAttribute('data-battle-panel', 'map');
  const toggle = panel
    .getByTestId('zoom-controls')
    .getByTestId('battle-view-3d-toggle');
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await toggle.click();
  await closeMapTools(page);
}

async function closeMapTools(page: Page) {
  const map = page.getByTestId('compact-map');
  await map.click();
  await expect(map).toHaveAttribute('aria-expanded', 'false');
}

/** Both corners have live controls. Neither may intercept a camera turn. */
async function checkOrbitTurns(page: Page) {
  const orbit = page.getByTestId('battle-view-3d');
  for (const [direction, heading] of [
    ['right', '1'],
    ['left', '0'],
  ] as const) {
    await page
      .getByTestId('battle-view-3d-rotate-' + direction)
      .click({ timeout: 5000 });
    await expect(orbit).toHaveAttribute('data-heading-step', heading);
  }
}

async function activeUnitId(page: Page) {
  return page.evaluate(
    () =>
      window.__ZUSTAND_STORES__?.gameplay
        .getState()
        .interactiveSession?.getActiveUnitId() ?? null,
  );
}

async function draft(page: Page) {
  return page.evaluate(() => {
    const state = window.__ZUSTAND_STORES__!.gameplay.getState();
    return {
      actor: state.ui.selectedUnitId,
      items: state.movementIntent.items,
      events: state.session?.events.length,
    };
  });
}

/** The chosen painted model and the live HUD's unit chip both name the
 * Argus. Desktop and compact battles share the `compact-unit` chip. */
async function expectArgus(
  page: Page,
  table: ReturnType<Page['locator']>,
  root: 'desktop-battle' | 'compact-battle',
) {
  await expect(table.locator('image')).toHaveCount(1, { timeout: 25_000 });
  await expect(table.locator('image')).toBeVisible();
  await expect(
    page.getByTestId(root).getByTestId('compact-unit'),
  ).toHaveAttribute('aria-label', /Argus/);
}

async function shot(page: Page, info: TestInfo, name: string) {
  const path = info.outputPath(name + '.png');
  await page.screenshot({ path });
  await info.attach(name, { path, contentType: 'image/png' });
}

for (const { title, prefix, expected } of [
  {
    title:
      'Quick Game carries three chosen weapon mounts into Tabletop and Orbit without changing the stock designs',
    prefix: 'arm-mounts',
    expected: [
      ['PNT-9R', 'panther-pnt-9r', 'trial-panther-new-kit'],
      ['WSP-3S', 'wasp-wsp-3s', 'trial-wasp-3s'],
      ['CPLT-C1', 'catapult-cplt-c1', 'trial-c1-lrm'],
    ],
  },
  {
    title:
      'a mixed force shows a quad, an unarmed loader and both multipart models in battle',
    prefix: 'mixed',
    expected: [
      ['Powerman', 'powerman-sc-xi-loadermech', 'powerman-original'],
      ['BGS-7S', 'barghest-bgs-7s', 'barghest-original'],
      ['Mad Cat', 'mad-cat-prime', 'mad-cat-pathfinder'],
      ['Vulture', 'vulture-prime', 'vulture-twin-pods'],
    ],
  },
  {
    title:
      'a rigid quad and two separate Wendigo bodies keep their own meshes in both views',
    prefix: 'frames',
    expected: [
      ['Balius', 'balius-prime', 'balius-prime'],
      ['Wendigo', 'wendigo-prime', 'wendigo-prime'],
      ['Wendigo-VP', 'wendigo-vp-a', 'wendigo-vp-a'],
      ['Duan Gung', 'duan-gung-d9-g9', 'duan-gung-short-bow-stride'],
    ],
  },
  {
    title:
      'unarmed bodies appear in battle even when a design has its own print',
    prefix: 'unarmed',
    expected: [
      ['COM-2D', 'commando-com-2d', 'commando-original'],
      ['CDA-3C', 'cicada-cda-3c', 'cicada-original'],
      ['RFL-3N', 'rifleman-rfl-3n', 'rifleman-original'],
      ['ZEU-6S', 'zeus-zeu-6s', 'zeus-original'],
      ['CN9-A', 'centurion-cn9-a', 'centurion-original'],
      ['CN11-OA', 'centurion-cn11-oa', 'centurion-original'],
    ],
  },
] as const) {
  test(title + ' @game', async ({ page }, info) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await unitSelection(page);
    await page.getByRole('button', { name: 'Browse 3D Models' }).click();
    for (const [query, id, model] of expected) {
      await page
        .getByRole('searchbox', { name: 'Search 3D units' })
        .fill(query);
      await page.getByTestId('player-catalog-' + id).click();
      await expect(page.getByTestId('player-catalog-' + id)).toBeEnabled();
      if (prefix === 'frames') {
        // The rigid prints remain selectable after Automatic starts fitting
        // stock weapons to the new bodies.
        const appearance = page
          .getByRole('combobox', { name: /^Battle Miniature For / })
          .filter({ has: page.locator(`option[value="${model}"]`) });
        await expect(appearance).toHaveValue('');
        await appearance.selectOption(model);
        await expect(appearance).toHaveValue(model);
      } else if (
        prefix === 'mixed' &&
        (id === 'mad-cat-prime' || id === 'vulture-prime')
      ) {
        await page
          .getByRole('combobox', {
            name: new RegExp('^Battle Miniature For ' + query + ' '),
          })
          .selectOption(model);
      } else if (prefix === 'arm-mounts') {
        const appearance = page.getByRole('combobox', {
          name: new RegExp('^Battle Miniature For .* ' + query + '$'),
        });
        await expect(appearance).toHaveValue('');
        await appearance.selectOption(model);
        await expect(appearance).toHaveValue(model);
      }
    }
    const units = await enterBattle(page);
    expect(units.map((u) => u.ref).sort()).toEqual(
      expected.map(([, id]) => id).sort(),
    );
    // Two designs can use the same body. Check each player's token separately.
    for (const [, id, model] of expected) {
      const unit = units.find((u) => u.ref === id)!;
      await expect(
        page
          .getByTestId(`unit-token-${unit.id}`)
          .locator(
            '[data-testid=tabletop-mech-model][data-miniature-asset="' +
              model +
              '"] image',
          ),
      ).toBeVisible({ timeout: 30_000 });
    }
    await expectBattleRoster(page);
    await closeBattleRoster(page);
    await page.screenshot({ path: info.outputPath(prefix + '-tabletop.png') });
    await enterOrbit(page);
    for (const [, id, model] of expected) {
      const unit = units.find((u) => u.ref === id)!;
      await expect
        .poll(() =>
          page.evaluate(
            (key) => window.__MEKSTATION_BATTLE_VIEW_3D__?.miniatureId?.(key),
            unit.id,
          ),
        )
        .toBe(model);
    }
    await page.screenshot({ path: info.outputPath(prefix + '-orbit.png') });
    if (prefix === 'frames') {
      await page.setViewportSize({ width: 390, height: 844 });
      // The compact layout can remount the demand-driven WebGL scene.
      // A visible host alone can still be an empty navy rectangle.
      const host = page.getByTestId('battle-view-3d');
      await expect(host).toHaveAttribute('data-frame-rendered', 'true');
      await expect
        .poll(
          () =>
            page.evaluate(
              (ids) => {
                const probe = window.__MEKSTATION_BATTLE_VIEW_3D__;
                const canvas = document.querySelector<HTMLCanvasElement>(
                  '[data-testid="battle-view-3d"] canvas',
                );
                if (
                  !canvas ||
                  canvas.clientWidth > window.innerWidth ||
                  !probe?.stats().triangles
                )
                  return [];
                return ids.map((id) => probe.miniatureId?.(id));
              },
              units.map((unit) => unit.id),
            ),
          { timeout: 30_000 },
        )
        .toEqual(
          units.map((unit) => expected.find(([, id]) => unit.ref === id)![2]),
        );
      // Sample the middle of the map so a crisp HUD cannot hide a blank canvas.
      await expect
        .poll(async () => {
          const pixels = await page.screenshot({
            clip: { x: 50, y: 210, width: 290, height: 420 },
          });
          return (await measureRenderedContrast(pixels)).quantizedColorCount;
        })
        .toBeGreaterThan(8);
      await page.screenshot({ path: info.outputPath('orbit-phone.png') });
      const projected = await page.evaluate(
        (ids) =>
          ids.map((id) =>
            window.__MEKSTATION_BATTLE_VIEW_3D__?.projectUnit(id),
          ),
        units.map((unit) => unit.id),
      );
      for (const point of projected) {
        expect(point?.x).toBeGreaterThan(0);
        expect(point?.x).toBeLessThan(390);
        expect(point?.y).toBeGreaterThan(0);
        expect(point?.y).toBeLessThan(844);
      }
    }
    expect(errors).toEqual([]);
  });
}
