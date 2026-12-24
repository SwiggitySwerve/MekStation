/**
 * Steps for carrying one saved custom design from the customizer into Solo
 * Operations. Everything goes through the real editor, library and wizard.
 * The only reads outside the browser are the library API and a read-only
 * look at the construction the campaign pinned.
 */
import { expect, type Page } from '@playwright/test';
import Database from 'better-sqlite3';

import atlas from '../../public/data/units/battlemechs/2-star-league/standard/Atlas AS7-D.json';
import { playwrightDatabase } from '../../scripts/e2e/solo-copy/playwrightDatabase';
import { resolveServerDatabase } from './campaignJournalTwoProcess';
import { loadStock } from './customizerStock';
import { expectQuickSheet } from './recordSheetViews';
import {
  after,
  button,
  command,
  reviewReplay,
  summary,
  type IBattle,
  type IDesk,
} from './soloCampaign';

/** Stock Atlas AS7-D: 34 points on each arm, 304 in total. */
export const STOCK = {
  chassis: atlas.chassis,
  model: atlas.model,
  arm: atlas.armor.allocation.LEFT_ARM,
  total: 304,
};
/** The custom design takes 4 points off the left arm only. */
export const CUSTOM_LEFT_ARM = 30;
export const CUSTOM_TOTAL = STOCK.total - (STOCK.arm - CUSTOM_LEFT_ARM);

/** This editor change only touched armor. Read the crew's actual combat
 * profile at each deployment to catch dropped or misplaced installations. */
export function expectAtlasEquipment(battle: IBattle, unitId: string): void {
  const profile = battle.playerAdapted.find((row) => row.id === unitId)!;
  expect(profile).toMatchObject({
    heatSinks: atlas.heatSinks.count,
    heatSinkType: atlas.heatSinks.type.toLowerCase(),
  });
  const mount = (id: string, location: string) =>
    `${id} @ ${location.toUpperCase().replaceAll(' ', '_')}`;
  expect(
    profile.weapons.map((w) => mount(w.ammoWeaponType, w.location)).sort(),
  ).toEqual(atlas.equipment.map((w) => mount(w.id, w.location)).sort());
  const installed = Object.entries(profile.criticalSlotManifest).flatMap(
    ([location, slots]) =>
      slots
        .filter((s) => s.componentType === 'heat_sink')
        .map((s) => [location, s.slotIndex]),
  );
  const expected = Object.entries(atlas.criticalSlots).flatMap(
    ([location, slots]) =>
      slots.flatMap((slot, index) =>
        slot === 'Heat Sink' ? [[location.toLowerCase(), index]] : [],
      ),
  );
  expect(installed.sort()).toEqual(expected.sort());
}

export interface ISavedDesign {
  readonly id: string;
  readonly version: number;
  readonly name: string;
  readonly variant: string;
}

type Seat = IDesk['units'][number];
/** Desk fields the shared desk type omits: design, verdict and wreckage. */
export interface ICustomSeat extends Seat {
  readonly unit: Seat['unit'] & {
    readonly unitRef: string;
    readonly unitSource: string;
    readonly sourceVersion: number;
  };
  readonly readiness: 'Ready' | 'Damaged' | 'Destroyed';
  readonly reasons: readonly {
    readonly code: string;
    readonly severity: 'blocker' | 'warning' | 'info';
    readonly message: string;
  }[];
  readonly condition?: NonNullable<Seat['condition']> & {
    readonly destroyedLocations: readonly string[];
    readonly destroyedComponents: readonly unknown[];
  };
  readonly limits: NonNullable<Seat['limits']> & {
    readonly designRevision?: { unitRef: string; version: number };
  };
}
export function seatOf(desk: IDesk, unitId: string): ICustomSeat {
  const seat = desk.units.find((row) => row.unit.unitId === unitId);
  expect(seat, 'roster unit ' + unitId).toBeDefined();
  return seat as ICustomSeat;
}

type Points = number | Readonly<Record<string, unknown>> | undefined;
/** Sum armor points in any shape: per location, or front and rear. */
export function armorTotal(points: Points): number {
  if (typeof points === 'number') return points;
  return Object.values(points ?? {}).reduce<number>(
    (sum, value) => sum + armorTotal(value as Points),
    0,
  );
}

const short = (current: Readonly<Record<string, number>>, max: object) =>
  Object.entries(max).some(([key, value]) => (current[key] ?? value) < value);

/**
 * What the saved condition says about the unit, from the desk alone. `hull`
 * is lost armor or structure or any wreckage; `stores` is spent ammunition.
 */
export function wearOf(seat: ICustomSeat): {
  readonly hull: boolean;
  readonly stores: boolean;
  readonly heat: boolean;
} {
  const { condition, limits } = seat;
  expect(condition, seat.unit.unitName + ' condition').toBeDefined();
  return {
    hull:
      short(condition!.currentArmorPerLocation, limits.maxArmorPerLocation) ||
      short(
        condition!.currentStructurePerLocation,
        limits.maxStructurePerLocation,
      ) ||
      condition!.destroyedLocations.length > 0 ||
      condition!.destroyedComponents.length > 0,
    stores: short(condition!.ammoRemaining, limits.maxAmmoPerBin),
    heat: condition!.heatEnd > 0,
  };
}

/**
 * A deployable unit's verdict follows its wear: lost armor, structure or
 * parts make it Damaged with a warning; otherwise it is Ready with none. The
 * warning says launch is allowed, so it is absent while anything, such as a
 * wounded pilot, keeps the unit home.
 * Armor, structure and ammunition repairs are queued exactly when one of
 * them is short.
 */
export function expectWearVerdict(desk: IDesk, seat: ICustomSeat): void {
  const wear = wearOf(seat);
  const damaged = seat.reasons.filter((r) => r.code === 'unit_damaged');
  expect(seat.readiness).toBe(wear.hull ? 'Damaged' : 'Ready');
  const blocked = seat.reasons.some((r) => r.severity === 'blocker');
  expect(damaged.map((r) => r.severity)).toEqual(
    wear.hull && !blocked ? ['warning'] : [],
  );
  const { condition, limits } = seat;
  const shortfall =
    short(condition!.currentArmorPerLocation, limits.maxArmorPerLocation) ||
    short(
      condition!.currentStructurePerLocation,
      limits.maxStructurePerLocation,
    ) ||
    wear.stores;
  const tickets = desk.repairs.filter(
    (t) =>
      t.unitId === seat.unit.unitId &&
      ['armor', 'structure', 'ammo'].includes(t.kind),
  );
  expect(tickets.length > 0, 'repairs queued for the shortfall').toBe(
    shortfall,
  );
}

/** Seat a reserve in the unit through the desk's Pilot Assignment form. */
export async function seatReserve(
  page: Page,
  unitId: string,
  pilotId: string,
): Promise<IDesk> {
  const panel = summary(page, 'Pilot Assignment');
  await panel
    .getByRole('combobox', { name: 'Unit', exact: true })
    .selectOption(unitId);
  await panel
    .getByRole('combobox', { name: 'Available Pilot', exact: true })
    .selectOption(pilotId);
  const { desk } = await command(page, 'AssignPilot', 'Assign Pilot');
  expect(seatOf(desk, unitId).unit.pilotId).toBe(pilotId);
  return desk;
}

/**
 * The desk lists one replayable row per settled battle, and each replay is
 * the recorded battle with its receipt. Rows are matched by the replay the
 * server returns, not by their order on the page.
 */
export async function expectMissionHistory(
  page: Page,
  settled: readonly IBattle[],
  desk: IDesk,
): Promise<void> {
  const rows = summary(page, 'Mission History')
    .getByRole('listitem')
    .filter({ has: page.getByRole('button', { name: /Replay / }) });
  await expect(rows).toHaveCount(settled.length);
  const seen = new Set<string>();
  for (let index = 0; index < settled.length; index++) {
    const { battle } = await after(page, 'Battle', () =>
      rows
        .nth(index)
        .getByRole('button', { name: /Replay / })
        .click(),
    );
    const recorded = settled.find((b) => b.session.id === battle.session.id);
    expect(recorded, 'replay of a settled battle').toBeDefined();
    const receipt = desk.receipts.find((r) => r.matchId === battle.session.id);
    expect(battle).toEqual({ ...recorded!, receipt });
    seen.add(battle.session.id);
    await reviewReplay(page, battle);
    await command(page, 'Desk', 'Return to Campaign');
    await expect(rows).toHaveCount(settled.length);
  }
  expect(seen.size).toBe(settled.length);
}

async function openLibrary(page: Page, source: 'canonical' | 'custom') {
  await page
    .getByRole('button', {
      name: /^(Load from Library|Add Unit \(Ctrl\+O\))$/,
    })
    .click();
  const dialog = page.getByRole('dialog', { name: 'Add Unit', exact: true });
  await expect(dialog.getByText('Loading units...')).toBeHidden({
    timeout: 60_000,
  });
  const select = dialog.getByRole('combobox').first();
  await select.selectOption(source);
  await expect(select).toHaveValue(source);
  return dialog;
}

/** Load the stock design, lower its left arm and save it as a new variant. */
export async function buildAndSave(
  page: Page,
  variant: string,
): Promise<ISavedDesign> {
  await loadStock(page, `${STOCK.chassis} ${STOCK.model}`, STOCK.model);
  return editAndSaveAtlas(page, variant);
}

/** The same edit whether the stock tab came from the library or the compendium. */
export async function editAndSaveAtlas(
  page: Page,
  variant: string,
): Promise<ISavedDesign> {
  await expect(
    page.getByRole('tab', {
      name: `${STOCK.chassis} ${STOCK.model}`,
      exact: true,
    }),
  ).toHaveAttribute('aria-selected', 'true');
  await page.getByRole('tab', { name: /^Armor\b/ }).click();
  const plate = page.getByRole('button', { name: /^Left Arm armor:/ });
  await expect(plate).toHaveAttribute(
    'aria-label',
    new RegExp(`^Left Arm armor: ${STOCK.arm} of`),
  );
  await plate.click();
  const editor = page.getByTestId('location-armor-editor');
  const input = editor.getByRole('spinbutton', { name: /front armor/i });
  await input.fill(String(CUSTOM_LEFT_ARM));
  await expect(input).toHaveValue(String(CUSTOM_LEFT_ARM));
  await editor.getByRole('button', { name: 'Close editor' }).click();
  await expect(plate).toHaveAttribute(
    'aria-label',
    new RegExp(`^Left Arm armor: ${CUSTOM_LEFT_ARM} of`),
  );
  await expect(
    page.getByRole('button', { name: /^Right Arm armor:/ }),
  ).toHaveAttribute(
    'aria-label',
    new RegExp(`^Right Arm armor: ${STOCK.arm} of`),
  );

  await page
    .getByRole('button', { name: 'Save active unit to library', exact: true })
    .click();
  const save = page.getByRole('dialog', { name: 'Save Unit', exact: true });
  await save.getByLabel('Variant Designation', { exact: true }).fill(variant);
  const [response] = await Promise.all([
    page.waitForResponse(
      (r) =>
        new URL(r.url()).pathname === '/api/units/custom' &&
        r.request().method() === 'POST',
    ),
    save.getByRole('button', { name: 'Save', exact: true }).click(),
  ]);
  expect(response.status()).toBe(201);
  const { data } = (await response.json()) as {
    data: { id: string; version: number };
  };
  await expect(save).toBeHidden();
  expect(data.id).toMatch(/^custom-/);
  expect(data.version).toBe(1);
  return { ...data, variant, name: `${STOCK.chassis} ${variant}` };
}

/** The library's own copy of one saved revision. */
export async function savedRevision(
  page: Page,
  saved: ISavedDesign,
): Promise<{
  armor: { allocation: Record<string, unknown> };
  heatSinks: typeof atlas.heatSinks;
  equipment: unknown[];
}> {
  const id = encodeURIComponent(saved.id);
  const response = await page.request.get(
    `/api/units/custom/${id}/versions/${saved.version}`,
  );
  expect(response.ok()).toBe(true);
  return (await response.json()).parsedData;
}

/**
 * Reopen the design from the library in a page with no drafts, then read
 * the phone Quick Sheet that the record sheet renders from it.
 */
export async function reopenAndReadSheet(
  page: Page,
  saved: ISavedDesign,
): Promise<void> {
  await page.goto('/customizer');
  const dialog = await openLibrary(page, 'custom');
  await dialog
    .getByPlaceholder('Search by chassis or variant...')
    .fill(saved.name);
  const row = dialog.getByRole('row').filter({ hasText: saved.variant });
  await expect(row).toHaveCount(1);
  await row.click();
  const [response] = await Promise.all([
    page.waitForResponse(
      (r) =>
        r.request().method() === 'GET' &&
        new URL(r.url()).pathname ===
          `/api/units/custom/${encodeURIComponent(saved.id)}`,
    ),
    dialog.getByRole('button', { name: 'Load Unit', exact: true }).click(),
  ]);
  expect(response.ok()).toBe(true);
  await expect(dialog).toBeHidden();
  await expect(
    page.getByRole('tab', { name: saved.name, exact: true }),
  ).toHaveAttribute('aria-selected', 'true');
  await expect(
    page.getByText(new RegExp(`Library v${saved.version}\\b`)).first(),
  ).toBeVisible();

  const size = page.viewportSize()!;
  await page.setViewportSize({ width: 390, height: 844 });
  try {
    await page.getByRole('button', { name: /^Section:/ }).click();
    await page.getByRole('tab', { name: 'Preview', exact: true }).click();
    const quick = await expectQuickSheet(page);
    await expect(quick.getByRole('heading', { level: 2 })).toHaveText(
      saved.name,
    );
    const armor = (location: string) =>
      quick
        .getByRole('row')
        .filter({
          has: page.getByRole('rowheader', { name: location, exact: true }),
        })
        .getByRole('cell')
        .first();
    await expect(armor('Left Arm')).toHaveText(String(CUSTOM_LEFT_ARM));
    await expect(armor('Right Arm')).toHaveText(String(STOCK.arm));
    const total = quick
      .locator('dt', { hasText: /^Armor$/ })
      .locator('xpath=following-sibling::dd[1]');
    await expect(total).toHaveText(String(CUSTOM_TOTAL));
  } finally {
    await page.setViewportSize(size);
  }
}

/**
 * Enroll the saved design through the solo creation wizard, seated by the
 * first of two pilots. The second stays in reserve.
 */
export async function createCustomCompany(
  page: Page,
  saved: ISavedDesign,
): Promise<IDesk> {
  await page.goto('/gameplay/campaigns/create', {
    waitUntil: 'domcontentloaded',
    timeout: 90_000,
  });
  const step = (name: string) =>
    expect(
      page.getByRole('heading', { level: 2, name, exact: true }),
    ).toBeVisible();
  await step('Campaign Details');
  await page
    .getByTestId('campaign-name-input')
    .fill(`Custom Lance ${saved.variant}`);
  await page.getByTestId('solo-battles-toggle').check();
  const next = page.getByTestId('wizard-next-btn');
  for (const name of ['Campaign Type', 'Campaign Preset', 'Configure Roster']) {
    await next.click();
    await step(name);
  }
  await button(page, `Add saved design ${saved.name}`).click();
  const selected = page.locator('[data-unit-source="custom"]');
  await expect(selected).toHaveCount(1);
  await expect(selected).toHaveAttribute('data-unit-ref', saved.id);
  await expect(selected).toHaveAttribute(
    'data-source-version',
    String(saved.version),
  );
  for (let pilot = 0; pilot < 2; pilot++)
    await page.getByTestId('add-pilot-btn').click();
  const seat = page.getByRole('combobox', {
    name: `Assign pilot to ${saved.name}`,
  });
  await seat.selectOption({ index: 1 });
  await expect(seat).not.toHaveValue('');
  await next.click();
  await step('Review Campaign');
  await expect(page.getByTestId('solo-enrollment-issues')).toHaveCount(0);
  const { desk } = await after(page, 'Desk', () =>
    after(page, 'Create', () => page.getByTestId('wizard-submit-btn').click()),
  );
  await expect(summary(page, 'Roster and Readiness')).toContainText(saved.name);
  expect(desk.pilots).toHaveLength(2);
  const { unitId, pilotId } = desk.units[0].unit;
  expect(
    desk.pilots
      .filter((p) => p.assignedUnitId === unitId)
      .map((p) => p.pilotId),
  ).toEqual([pilotId]);
  expect(
    desk.pilots.filter((p) => p.assignedUnitId === undefined),
  ).toHaveLength(1);
  return desk;
}

export interface IPinnedConstruction {
  readonly unit_ref: string;
  readonly unit_source: string;
  readonly source_version: number | null;
  readonly data: string;
}

/** Read, never write, the construction the campaign pinned for one unit. */
export function pinnedConstruction(
  campaignId: string,
  unitId: string,
): IPinnedConstruction | undefined {
  const path = playwrightDatabase();
  if (path !== resolveServerDatabase(campaignId))
    throw new Error('Unexpected campaign database');
  const db = new Database(path, { readonly: true, fileMustExist: true });
  try {
    return db
      .prepare(
        'SELECT unit_ref, unit_source, source_version, data FROM campaign_unit_construction WHERE campaign_id=? AND unit_id=?',
      )
      .get(campaignId, unitId) as IPinnedConstruction | undefined;
  } finally {
    db.close();
  }
}
