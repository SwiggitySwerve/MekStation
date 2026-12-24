import { expect, test, type Page, type Locator } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { activate, fill, tabTo } from './helpers/keyboardNavigation';
import {
  installPrintHarness,
  printCaptures,
  expectPrintWindowClosesAfterPrint,
} from './helpers/recordSheetPrintHarness';
import {
  expectQuickSheet,
  openPaperView,
  openPrintOptions,
} from './helpers/recordSheetViews';

/**
 * L-E2E: open real catalog units per family through the library dialog,
 * covering all variants at desktop width and every distinct customizer shell
 * and vehicle armor panel (plus cold-equipment Omni loading and its turret
 * figures) at phone width. Figures come from the committed catalog files and
 * the existing family BV owners.
 */
test.use({ serviceWorkers: 'block' });
test.setTimeout(120_000);
// A blocked registration resolves to undefined and trips the dev error overlay
// over the page; match a browser without offline-worker support instead.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() =>
    Reflect.deleteProperty(Navigator.prototype, 'serviceWorker'),
  );
});

const VIEWPORTS = [
  { name: 'narrow', width: 390, height: 844 },
  { name: 'wide', width: 1440, height: 900 },
] as const;

const COMMON_TABS = ['Overview', 'Structure', 'Armor', 'Equipment'];
const TAIL_TABS = ['Preview', 'Fluff'];

/** Per-test unique suffix so parallel workers never collide in the shared server DB. */
function uniqueTag(info: { parallelIndex: number }): string {
  return `w${info.parallelIndex}-${randomUUID().slice(0, 8)}`;
}

interface OpenCase {
  label: string;
  chassis: string;
  model: string;
  family: string;
  shell:
    | 'customizer-workbench'
    | 'vehicle-customizer'
    | 'aerospace-customizer'
    | 'protomech-customizer'
    | 'battlearmor-customizer'
    | 'infantry-customizer';
  bv?: string;
  panel?: 'six-side' | 'dual-turret' | 'fixed-wing-support' | 'omni';
  narrow?: true;
  tabs: string[];
  tonnage: string;
  armor: string;
  movement: string;
}

const OPEN_CASES: OpenCase[] = [
  {
    label: 'large support tank',
    chassis: 'Brunel Dump Truck',
    model: '',
    family: 'Vehicles',
    shell: 'vehicle-customizer',
    tabs: [...COMMON_TABS.slice(0, 3), 'Turret', 'Equipment', ...TAIL_TABS],
    tonnage: '150.0 t',
    armor: '83',
    movement: '3/5',
    panel: 'six-side',
    narrow: true,
  },
  {
    label: 'Omni vehicle',
    chassis: 'Gulltoppr OmniMonitor',
    model: '(Prime)',
    family: 'Vehicles',
    shell: 'vehicle-customizer',
    tabs: [...COMMON_TABS.slice(0, 3), 'Turret', 'Equipment', ...TAIL_TABS],
    tonnage: '190.0 t',
    armor: '704',
    movement: '2/3',
    panel: 'omni',
  },
  {
    label: 'fixed-wing support',
    chassis: 'Boomerang Spotter Plane',
    model: '',
    family: 'Aerospace',
    shell: 'aerospace-customizer',
    tabs: [...COMMON_TABS, 'Velocity', ...TAIL_TABS],
    tonnage: '4,999 kg',
    armor: '0',
    movement: '4/6',
    panel: 'fixed-wing-support',
    narrow: true,
  },
  {
    label: 'SuperHeavy vehicle',
    chassis: 'Burke II Superheavy Tank',
    model: '',
    family: 'Vehicles',
    shell: 'vehicle-customizer',
    tabs: [...COMMON_TABS.slice(0, 3), 'Turret', 'Equipment', ...TAIL_TABS],
    tonnage: '140.0 t',
    armor: '107',
    movement: '2/3',
    panel: 'six-side',
  },
  {
    label: 'dual-turret vehicle',
    chassis: 'Arrow IV Assault Vehicle',
    model: '',
    family: 'Vehicles',
    shell: 'vehicle-customizer',
    tabs: [...COMMON_TABS.slice(0, 3), 'Turret', 'Equipment', ...TAIL_TABS],
    tonnage: '80.0 t',
    armor: '267',
    movement: '3/5',
    panel: 'dual-turret',
    narrow: true,
  },

  {
    label: 'infantry',
    chassis: 'AA Jump Infantry',
    model: '292nd League Regulars',
    family: 'Infantry',
    shell: 'infantry-customizer',
    tabs: [
      'Overview',
      'Platoon',
      'Primary Weapon',
      'Secondary Weapons',
      'Specialization',
      'Preview',
      'Fluff',
    ],
    tonnage: '21',
    armor: '1',
    movement: '1/2J/0U',
    bv: '98',
    narrow: true,
  },
  {
    label: 'ProtoMech',
    chassis: 'Centaur',
    model: '',
    family: 'ProtoMechs',
    shell: 'protomech-customizer',
    tabs: [
      'Overview',
      'Structure',
      'Armor',
      'Main Gun',
      'Equipment',
      'Preview',
      'Fluff',
    ],
    tonnage: '/ 5,000 kg',
    armor: '20',
    movement: '6/9',
    bv: '190',
    narrow: true,
  },
  {
    label: 'battle armor',
    chassis: 'Achileus Light Battle Armor',
    model: '(WoB)(Sqd4)',
    family: 'Battle Armor',
    shell: 'battlearmor-customizer',
    tabs: [
      'Overview',
      'Chassis',
      'Squad',
      'Manipulators',
      'Modular Weapons',
      'AP Weapons',
      'Jump/UMU',
      'Preview',
      'Fluff',
    ],
    tonnage: '4',
    armor: '6',
    movement: '1/3J/0U',
    // UL-16b oracle (MegaMek 48fcb2f64): (16 + 2 sensors/ECM) * 1.6 * 5.2.
    bv: '150',
    narrow: true,
  },
  {
    label: 'BattleMech',
    chassis: 'Atlas',
    model: 'AS7-D',
    family: 'BattleMechs',
    shell: 'customizer-workbench',
    // The mech shell uses DEFAULT_CUSTOMIZER_TABS, which puts Fluff before Preview.
    tabs: [...COMMON_TABS, 'Critical Slots', 'Fluff', 'Preview'],
    tonnage: '100',
    armor: '304',
    movement: 'Movement: walk 3, run 5, jump 0 MP',
    narrow: true,
  },
  {
    label: 'combat vehicle',
    chassis: 'Manticore Heavy Tank',
    model: '',
    family: 'Vehicles',
    shell: 'vehicle-customizer',
    tabs: [...COMMON_TABS.slice(0, 3), 'Turret', 'Equipment', ...TAIL_TABS],
    tonnage: '60.0 t',
    armor: '176',
    movement: '4/6',
  },
  {
    label: 'support vehicle',
    chassis: 'Air Car',
    model: '',
    family: 'Vehicles',
    shell: 'vehicle-customizer',
    tabs: [...COMMON_TABS.slice(0, 3), 'Turret', 'Equipment', ...TAIL_TABS],
    tonnage: '40.0 t',
    armor: '32',
    movement: '11/17',
  },
  {
    label: 'fighter',
    chassis: 'Shilone',
    model: 'SL-17',
    family: 'Aerospace',
    shell: 'aerospace-customizer',
    tabs: [...COMMON_TABS, 'Velocity', 'Bombs', ...TAIL_TABS],
    tonnage: '65.0 t',
    armor: '184',
    movement: '6/9',
  },
  {
    label: 'small craft',
    chassis: 'Aquarius Escort',
    model: '',
    family: 'Aerospace',
    shell: 'aerospace-customizer',
    tabs: [...COMMON_TABS, 'Velocity', 'Bombs', ...TAIL_TABS],
    tonnage: '200.0 t',
    armor: '608',
    movement: '4/6',
  },
];

// Committed capital catalog, calculated by calculateBattleValueForUnit with
// contractUnitToBVUnit; also pinned in CapitalShipCustomizer.test.tsx.
const CAPITAL_CASES = [
  { chassis: 'Crucible Station', model: '', scope: 'complete', bv: '2,004' },
  {
    chassis: 'Gaajian System Patrol Boat',
    model: '(2485)',
    scope: 'complete',
    bv: '3,426',
  },
  {
    chassis: 'Gaajian System Patrol Boat',
    model: '(2485)',
    scope: 'defensive-only',
    bv: '1,864',
    unsupportedHull: true,
  },
] as const;

async function expectNoCapitalEdits(shell: ReturnType<Page['getByTestId']>) {
  for (const role of [
    'textbox',
    'searchbox',
    'combobox',
    'spinbutton',
    'checkbox',
    'radio',
    'slider',
    'switch',
  ] as const)
    await expect(shell.getByRole(role, { disabled: false })).toHaveCount(0);
  for (const button of await shell
    .getByRole('button', { disabled: false })
    .all())
    await expect(button).toHaveAccessibleName(
      /^(Section: (Overview|Structure|Preview), [123] of 3|Scroll tabs (left|right))$/,
    );
}

/** Opens the library, finds the one row for the unit and returns it. */
async function findRow(page: Page, unit: { chassis: string; model: string }) {
  await page.goto('/customizer');
  await page
    .getByRole('button', { name: 'Load from Library', exact: true })
    .click();
  const dialog = page.getByRole('dialog', { name: 'Add Unit', exact: true });
  await expect(dialog.getByText('Loading units...')).toBeHidden({
    timeout: 60_000,
  });
  await dialog
    .getByPlaceholder('Search by chassis or variant...')
    .fill(`${unit.chassis} ${unit.model}`.trim());
  const row = libraryRow(page, dialog, unit);
  await expect(row).toHaveCount(1);
  return { dialog, row };
}

/** Chassis/model are the first two cells at both responsive layouts. */
function libraryRow(
  page: Page,
  dialog: Locator,
  unit: { chassis: string; model: string },
) {
  const cell = (n: number, text: string) =>
    page.locator(`td:nth-child(${n})`, {
      hasText: new RegExp(
        `^\\s*${text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`,
      ),
    });
  return dialog
    .getByRole('row')
    .filter({ has: cell(1, unit.chassis) })
    .filter({ has: cell(2, unit.model || '—') });
}

function statusItem(shell: Page | Locator, label: string) {
  // A per-trooper label can contain a soft break. Match its complete text.
  return shell
    .getByText(label, { exact: true })
    .and(shell.locator('div > span'))
    .first()
    .locator('..');
}

async function expectStatsFit(bar: Locator) {
  // A clipped row can leave the document's own scrollWidth unchanged.
  const clipped = await bar.evaluate((node) => {
    const rect = node.getBoundingClientRect();
    const start = Math.max(0, rect.left);
    const end = Math.min(innerWidth, rect.right);
    return [...node.children]
      .filter((item) => {
        const bounds = item.getBoundingClientRect();
        return (
          bounds.left < start - 1 ||
          bounds.right > end + 1 ||
          item.scrollWidth > item.clientWidth + 1
        );
      })
      .map((item) => item.textContent);
  });
  expect(clipped).toEqual([]);
}

async function expectPersonnelStats(page: Page, expectedRows: number[]) {
  const bar = page.getByRole('group', { name: 'Unit statistics' });
  await expectStatsFit(bar);
  const layout = await bar.evaluate((node) => {
    const centers: number[] = [];
    const rows: number[] = [];
    const split: string[] = [];
    for (const item of node.children) {
      const box = item.getBoundingClientRect();
      const center = (box.top + box.bottom) / 2;
      const row = centers.findIndex((y) => Math.abs(center - y) < 2);
      if (row < 0) {
        centers.push(center);
        rows.push(1);
      } else rows[row]++;
      const walker = document.createTreeWalker(item, NodeFilter.SHOW_TEXT);
      for (let text = walker.nextNode(); text; text = walker.nextNode()) {
        for (const word of (text.textContent ?? '').matchAll(/[A-Za-z]+/g)) {
          const range = document.createRange();
          range.setStart(text, word.index);
          range.setEnd(text, word.index + word[0].length);
          if (range.getClientRects().length > 1) split.push(word[0]);
        }
      }
    }
    return { rows, split };
  });
  expect(layout).toEqual({ rows: expectedRows, split: [] });
  const checks = page.getByRole('button', {
    name: /^Review (infantry|Battle Armor) checks,/,
  });
  await expect(checks).toBeVisible();
  const section = page.getByRole('button', { name: /^Section:/ });
  const [trigger, picker] = await Promise.all([
    checks.boundingBox(),
    section.boundingBox(),
  ]);
  expect(trigger!.height).toBeGreaterThanOrEqual(44);
  expect(trigger!.width).toBeGreaterThanOrEqual(44);
  expect(trigger!.x).toBeGreaterThanOrEqual(picker!.x + picker!.width - 0.5);
  expect(trigger!.x + trigger!.width).toBeLessThanOrEqual(
    page.viewportSize()!.width + 0.5,
  );
  expect(Math.abs(trigger!.y - picker!.y)).toBeLessThanOrEqual(1);
  await checks.click();
  const panel = page.getByRole('dialog', { name: /Legal/ });
  await expect(panel).toBeVisible();
  expect(
    await panel.evaluate((node) => {
      const box = node.getBoundingClientRect();
      return (
        box.left >= 0 &&
        box.right <= innerWidth &&
        node.scrollWidth <= node.clientWidth
      );
    }),
  ).toBe(true);
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await expect(checks).toBeFocused();
}

/** The Gulltoppr OmniMonitor (Prime) Turret section figures. */
async function expectOmniTurretFigures(page: Page) {
  for (const [name, allowance, required, remaining] of [
    ['Primary Turret', '2.5 t', '2.5 t', '0.0 t'],
    ['Secondary Turret', '3 t', '3.0 t', '0.0 t'],
  ]) {
    const panel = page.getByRole('region', { name: name + ' Figures' });
    for (const [label, expected] of [
      ['Omni Allowance', allowance],
      ['Required Mechanism Mass', required],
      ['Remaining Allowance', remaining],
    ])
      await expect(
        panel
          .getByText(label, { exact: true })
          .locator('..')
          .getByRole('definition'),
      ).toHaveText(expected);
  }
}

for (const viewport of VIEWPORTS) {
  test.describe(`library open, ${viewport.name} layout`, () => {
    test.use({ viewport: { width: viewport.width, height: viewport.height } });

    test('an unsupported configuration explains the refusal inside Add Unit and lets the player choose again @customizer', async ({
      page,
    }, info) => {
      // Alter only this response. Keep the library index and the next selection real.
      await page.route(
        /\/data\/units\/battlearmor\/Achileus.*\.json/i,
        async (route) => {
          const response = await route.fetch();
          const unit = await response.json();
          expect(unit.id).toBe('achileus-light-battle-armor-wobsqd4');
          unit.manipulators.leftArm = 'BAModularEquipmentAdaptor';
          await route.fulfill({ response, json: unit });
        },
      );
      const { row, dialog } = await findRow(page, {
        chassis: 'Achileus Light Battle Armor',
        model: '(WoB)(Sqd4)',
      });
      await row.dblclick();
      const message =
        'The battle armor editor cannot open this manipulator type yet.';
      const refusal = dialog.getByRole('alert').filter({ hasText: message });
      await expect(refusal).toBeVisible();
      await expect(refusal).toBeInViewport({ ratio: 1 });
      // A toast behind the modal can have a visible bounding box but be covered.
      expect(
        await refusal.evaluate((el) => {
          const box = el.getBoundingClientRect();
          return el.contains(
            document.elementFromPoint(
              box.left + box.width / 2,
              box.top + box.height / 2,
            ),
          );
        }),
      ).toBe(true);
      await expect(page.getByText(message, { exact: true })).toHaveCount(1);
      await expect(
        dialog.getByRole('button', { name: 'Load Unit', exact: true }),
      ).toHaveAccessibleDescription(message);
      await expect(page.getByTestId('battlearmor-customizer')).toHaveCount(0);
      await expect(page.getByTestId('customizer-workbench')).toHaveCount(0);
      await page.screenshot({
        path: info.outputPath('unsupported.png'),
        animations: 'disabled',
      });
      await dialog
        .getByPlaceholder('Search by chassis or variant...')
        .fill('Centaur');
      await expect(refusal).toHaveCount(0);
      await libraryRow(page, dialog, {
        chassis: 'Centaur',
        model: '',
      }).dblclick();
      await expect(dialog).toBeHidden();
      await expect(page.getByTestId('protomech-customizer')).toBeVisible();
    });

    test('edits Ajax armor above the former location limit @customizer', async ({
      page,
    }, testInfo) => {
      const { dialog, row } = await findRow(page, {
        chassis: 'Ajax Assault Tank',
        model: 'Prime',
      });
      await row.dblclick();
      await expect(dialog).toBeHidden();
      const shell = page.getByTestId('vehicle-customizer');
      await expect(shell).toBeVisible();
      await section(page, 'Armor');
      const front = shell.getByRole('spinbutton', {
        name: 'Front armor allocation',
        exact: true,
      });
      await expect(shell.getByTestId('vehicle-armor-summary')).toContainText(
        '355',
      );
      await expect(front).toHaveValue('76');
      await expect(front).not.toHaveAttribute('max');
      await fill(page, front, '80', viewport.name === 'narrow', '76');
      await expect(front).toHaveValue('80');
      await fill(page, front, '82', viewport.name === 'narrow', '80');
      await expect(front).toHaveValue('82');
      // MekStation reprices point edits to preserve the allocation on reload.
      // Half-ton rounding gives 312 points for 310 allocated
      // (MegaMek 48fcb2f64 RoundWeight.java:62-68,92-96).
      const armor = statusItem(shell, 'Armor');
      await expect(armor).toContainText('310');
      await expect(armor).toContainText('/ 355');
      await expect(armor).toHaveAttribute('title', /310 of 312 available/);
      await page.reload();
      await expect(shell).toBeVisible();
      await section(page, 'Armor');
      await expect(front).toHaveValue('82');
      await expect(armor).toContainText('310');
      await expect(armor).toContainText('/ 355');
      await expect(armor).toHaveAttribute('title', /310 of 312 available/);
      await page.screenshot({
        path: testInfo.outputPath(`ajax-armor-${viewport.name}.png`),
        fullPage: true,
        animations: 'disabled',
      });
    });

    test('waits for cold equipment before opening an Omni vehicle @customizer', async ({
      page,
    }, info) => {
      let release!: () => void;
      let blocked = false;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      const pattern = '**/data/equipment/official/weapons/ballistic-other.json';
      await page.route(pattern, async (route) => {
        blocked = true;
        await gate;
        await route.continue();
      });
      try {
        const unit = OPEN_CASES.find((candidate) => candidate.panel === 'omni');
        if (!unit) throw Error('Missing Omni catalog fixture');
        const { dialog, row } = await findRow(page, unit);
        await page.addStyleTag({ content: 'nextjs-portal { display: none; }' });
        await expect.poll(() => blocked).toBe(true);
        const definition = page.waitForResponse((response) =>
          /gulltoppr/i.test(response.url()),
        );
        await row.dblclick();
        await (await definition).finished();
        await page.evaluate(
          () =>
            new Promise<void>((resolve) =>
              requestAnimationFrame(() => resolve()),
            ),
        );
        await expect(
          dialog.getByRole('button', { name: /Loading Unit/ }),
        ).toBeVisible();
        release();
        await expect(dialog).toBeHidden();
        await section(page, 'Turret');
        await expectOmniTurretFigures(page);
        await page
          .getByRole('region', { name: 'Primary Turret Figures' })
          .screenshot({
            path: info.outputPath(`cold-equipment-${viewport.name}.png`),
            animations: 'disabled',
          });
      } finally {
        release();
        await page.unroute(pattern);
      }
    });

    const openCases =
      viewport.name === 'wide'
        ? OPEN_CASES
        : OPEN_CASES.filter((unit) => unit.narrow);

    for (const unit of openCases) {
      test(`opens a ${unit.label} with its own shell and figures @customizer`, async ({
        page,
      }, testInfo) => {
        const { dialog, row } = await findRow(page, unit);
        await page.addStyleTag({ content: 'nextjs-portal { display: none; }' });
        await expect(row).toContainText(unit.family);
        await row.dblclick();
        await expect(dialog).toBeHidden();
        await expect(page).toHaveURL(/customizer\/[a-f0-9-]+\//);

        const shell = page.getByTestId(unit.shell);
        await expect(shell).toBeVisible();
        for (const other of [
          'customizer-workbench',
          'vehicle-customizer',
          'aerospace-customizer',
          'protomech-customizer',
          'battlearmor-customizer',
          'infantry-customizer',
        ].filter((id) => id !== unit.shell))
          await expect(page.getByTestId(other)).toHaveCount(0);

        const tabs = page.getByRole('tablist', {
          name: 'Unit configuration tabs',
          includeHidden: true,
        });
        await expect
          .poll(() =>
            tabs
              .locator('[role="tab"]')
              .evaluateAll((els) => els.map((el) => el.ariaLabel)),
          )
          .toEqual(unit.tabs);

        if (unit.shell === 'customizer-workbench') {
          await expect(page.getByTestId('unit-info-stat-weight')).toContainText(
            unit.tonnage,
          );
          await expect(page.getByTestId('unit-info-stat-armor')).toContainText(
            unit.armor,
          );
          await expect(
            page.getByTestId('unit-info-stat-movement'),
          ).toHaveAttribute('aria-label', unit.movement);
        } else {
          const movementLabel =
            unit.shell === 'aerospace-customizer' ? 'Thrust' : 'Movement';
          await expectStatsFit(statusItem(shell, movementLabel).locator('..'));
          await expect(
            statusItem(
              shell,
              ['battlearmor-customizer', 'infantry-customizer'].includes(
                unit.shell,
              )
                ? 'Troopers'
                : 'Weight',
            ),
          ).toContainText(unit.tonnage);
          await expect(
            statusItem(
              shell,
              unit.shell === 'infantry-customizer'
                ? 'Protection'
                : unit.shell === 'battlearmor-customizer'
                  ? 'Armor/Trooper'
                  : 'Armor',
            )
              .locator(':scope > span')
              .nth(1),
          ).toHaveText(new RegExp(`^${unit.armor}(?!\\d)`));
          await expect(statusItem(shell, movementLabel)).toHaveText(
            new RegExp(`^${movementLabel}\\s*${unit.movement}`),
          );
        }

        if (unit.bv)
          await expect(
            statusItem(shell, 'BV').locator('span').nth(1),
          ).toHaveText(unit.bv);

        if (unit.panel === 'omni') {
          await section(page, 'Turret');
          await expectOmniTurretFigures(page);
          for (const name of ['Primary Turret', 'Secondary Turret']) {
            const panel = page.getByRole('region', { name: name + ' Figures' });
            await panel.screenshot({
              path: testInfo.outputPath(
                `${name.replaceAll(' ', '-')}-${viewport.name}.png`,
              ),
              animations: 'disabled',
            });
          }
        } else if (unit.panel === 'fixed-wing-support') {
          await section(page, 'Structure');
          const fields = page.getByTestId('fixed-wing-support-fields');
          await expect(
            fields.getByRole('combobox', { name: 'BAR', exact: true }),
          ).toHaveValue('2');
          // Boomerang's catalog record supplies all three ratings. The armor
          // rating is set on the Armor tab.
          await expect(
            fields.getByTestId('fixed-wing-armor-tech-rating'),
          ).toHaveText('D');
          for (const label of ['Structural', 'Engine']) {
            const rating = fields.getByRole('combobox', {
              name: `${label} Tech Rating`,
            });
            await expect(rating).toHaveValue('3');
            await expect(rating.locator('option:checked')).toHaveText('D');
          }
          await expect(
            fields.getByRole('spinbutton', {
              name: 'Fixed-Wing Support Tonnage',
            }),
          ).toHaveValue('4.999');
          await expect(fields.getByLabel('Available Item Slots')).toHaveText(
            '5',
          );
          await expect(fields.getByLabel('Fire-Control Type')).toHaveText(
            'None',
          );
          for (const height of await fields
            .locator('input,select')
            .evaluateAll((nodes) =>
              nodes.map((node) => node.getBoundingClientRect().height),
            ))
            expect(height).toBeGreaterThanOrEqual(
              viewport.name === 'narrow' ? 44 : 32,
            );
          for (const [index, name] of [
            'tonnage',
            'bar',
            'structure-tech',
            'engine-tech',
          ].entries())
            await fields
              .locator('label')
              .nth(index)
              .screenshot({
                path: testInfo.outputPath(`fws-${name}-${viewport.name}.png`),
                animations: 'disabled',
              });
          await fields.screenshot({
            path: testInfo.outputPath(`fws-fields-${viewport.name}.png`),
            animations: 'disabled',
          });
        } else if (unit.panel) {
          await section(page, 'Armor');
          const allocation = page.getByTestId(
            'vehicle-armor-allocation-section',
          );
          const diagram = page
            .getByTestId('vehicle-armor-tab')
            .getByTestId('vehicle-armor-diagram');
          // The locations are edited in one place; the diagram only shows them.
          await expect(diagram.getByRole('spinbutton')).toHaveCount(0);
          const captions = diagram.locator(
            ':scope > .grid [aria-label*=" armor:"] > div > span:first-child',
          );
          await expect(captions).not.toHaveCount(0);
          for (const caption of await captions.all())
            await expect(caption).toHaveCSS('text-transform', 'none');
          if (unit.panel === 'six-side') {
            await expect(
              diagram.getByTestId('vehicle-six-side-armor-diagram'),
            ).toBeVisible();
            for (const label of [
              'Front',
              'Front Right',
              'Front Left',
              'Rear Right',
              'Rear Left',
              'Rear',
            ])
              await expect(
                allocation.getByRole('spinbutton', {
                  name: label + ' armor allocation',
                  exact: true,
                }),
              ).toBeEnabled();
            const offsets = await diagram
              .getByTestId('six-side-label')
              .evaluateAll((nodes) =>
                nodes.map((node) => {
                  const rect = node.getBoundingClientRect(),
                    region = node
                      .closest('g')
                      ?.querySelector('polygon')
                      ?.getBoundingClientRect();
                  if (!region) throw Error('Missing rendered label region');
                  return {
                    x: Math.abs(
                      rect.left +
                        rect.width / 2 -
                        region.left -
                        region.width / 2,
                    ),
                    y: Math.abs(
                      rect.top +
                        rect.height / 2 -
                        region.top -
                        region.height / 2,
                    ),
                  };
                }),
              );
            expect(offsets).toHaveLength(6);
            for (const offset of offsets) {
              expect(offset.x).toBeLessThanOrEqual(1.5);
              expect(offset.y).toBeLessThanOrEqual(1.5);
            }
          } else {
            await expect(
              allocation.getByRole('spinbutton', {
                name: 'Rear Turret armor allocation',
                exact: true,
              }),
            ).toHaveValue('52');
            await expect(
              allocation.getByRole('spinbutton', {
                name: 'Front Turret armor allocation',
                exact: true,
              }),
            ).toHaveValue('32');
          }
          for (const height of await allocation
            .getByRole('spinbutton')
            .evaluateAll((nodes) =>
              nodes.map((node) => node.getBoundingClientRect().height),
            ))
            expect(height).toBeGreaterThanOrEqual(
              viewport.name === 'narrow' ? 44 : 28,
            );
          const graphic =
            unit.panel === 'six-side'
              ? diagram.getByTestId('vehicle-six-side-armor-diagram')
              : diagram.locator('svg[aria-hidden="true"]');
          await graphic.screenshot({
            path: testInfo.outputPath(`armor-diagram-${viewport.name}.png`),
            animations: 'disabled',
          });
          await diagram.locator(':scope > .grid').screenshot({
            path: testInfo.outputPath(`armor-controls-${viewport.name}.png`),
            animations: 'disabled',
          });
        }

        if (unit.shell === 'aerospace-customizer') {
          await section(page, 'Velocity');
          const velocity = shell.getByTestId('aerospace-velocity-tab');
          const thrust = velocity.getByTestId('aerospace-safe-thrust-input');
          const editedThrust = String(Number(await thrust.inputValue()) + 1);
          await activate(
            page,
            velocity.getByTestId('aerospace-thrust-increase'),
            true,
          );
          await expect(thrust).toHaveValue(editedThrust);
          const maximum = await velocity
            .getByTestId('aerospace-max-thrust')
            .innerText();
          await section(page, 'Structure');
          await expect(
            shell.getByTestId('aerospace-structure-thrust'),
          ).toHaveText(`${editedThrust} / ${maximum}`);
          // Boomerang uses a small support chassis, a D-rated engine and a
          // propeller. Each fuel point costs 12 kg (MegaMek 48fcb2f64,
          // FixedWingSupport.java:157-179). Edit a whole number of points.
          const support = unit.panel === 'fixed-wing-support';
          const fuel = support
            ? shell.getByRole('spinbutton', { name: 'Fuel Mass (kg)' })
            : shell.getByTestId('aerospace-fuel-tons-input');
          const editedMass = support ? '2496' : '2.5';
          await fill(page, fuel, editedMass, true, await fuel.inputValue());
          const points = support
            ? shell.getByRole('spinbutton', { name: 'Fuel Points' })
            : shell.getByText(/fuel points \(/);
          if (support) await expect(points).toHaveValue('208');
          const pointSummary = support ? undefined : await points.innerText();
          await section(page, 'Velocity');
          await expect(thrust).toHaveValue(editedThrust);
          await section(page, 'Structure');
          await expect(fuel).toHaveValue(editedMass);
          if (pointSummary === undefined)
            await expect(points).toHaveValue('208');
          else await expect(points).toHaveText(pointSummary);
          await section(page, 'Velocity');
          await expect(thrust).toHaveValue(editedThrust);
          expect(
            await velocity.evaluate(
              (element) => element.scrollWidth <= element.clientWidth,
            ),
          ).toBe(true);
          await velocity.screenshot({
            path: testInfo.outputPath(
              `velocity-${unit.label.replace(/ /g, '-')}-${viewport.name}.png`,
            ),
            animations: 'disabled',
          });
        }

        await page.screenshot({
          path: testInfo.outputPath(
            `${unit.label.replace(/ /g, '-')}-${viewport.name}.png`,
          ),
          animations: 'disabled',
        });
      });
    }

    for (const unit of CAPITAL_CASES) {
      test(`opens ${unit.chassis} ${unit.scope} read-only @customizer`, async ({
        page,
      }, testInfo) => {
        if ('unsupportedHull' in unit) {
          await page.route('**/data/units/capital/Gaajian*', async (route) => {
            const response = await route.fetch();
            const definition = await response.json();
            definition.equipment.push({
              id: 'unsupported-hull-fixture',
              location: 'HULL',
            });
            await route.fulfill({ response, json: definition });
          });
        }
        const { dialog, row } = await findRow(page, unit);
        await expect(row).toContainText('Capital Ships');
        await row.dblclick();
        await expect(dialog).toBeHidden();
        await expect(page).toHaveURL(/customizer\/[a-f0-9-]+\//);
        const shell = page.getByTestId('capital-ship-customizer');
        await expect(shell).toBeVisible();
        for (const other of [
          'customizer-workbench',
          'vehicle-customizer',
          'aerospace-customizer',
        ])
          await expect(page.getByTestId(other)).toHaveCount(0);
        await expect(shell.getByText(/^Read-Only$/)).toBeVisible();
        const tabs = shell.getByRole('tab', { includeHidden: true });
        await expect(tabs).toHaveCount(3);
        const panel = shell.getByRole('tabpanel');
        const label =
          unit.scope === 'complete' ? 'Battle Value' : 'Defensive BV';
        const term = panel
          .getByRole('term')
          .filter({ hasText: new RegExp(`^${label}$`) });
        await expect(term).toHaveCount(1);
        await expect
          .poll(() => term.evaluate((el) => el.nextElementSibling?.textContent))
          .toBe(unit.bv);
        const note = panel.getByText(
          'Full battle value is not available yet. Only the defensive value is calculated for this ship.',
          { exact: true },
        );
        if (unit.scope === 'complete') {
          await expect(note).toHaveCount(0);
          await expect(
            panel.getByRole('term').filter({ hasText: /^Defensive BV$/ }),
          ).toHaveCount(0);
        } else {
          await expect(note).toBeVisible();
          await expect(
            panel
              .getByRole('term')
              .filter({ hasText: /^(Battle Value|Total|Offensive)$/ }),
          ).toHaveCount(0);
          // The section heading remains Battle Value; no total label in the status bar.
          await expect(
            shell.getByText('Battle Value', { exact: true }),
          ).toHaveCount(1);
        }
        for (const section of ['Overview', 'Structure'] as const) {
          if (section === 'Structure') {
            if (viewport.name === 'narrow')
              await shell
                .getByRole('button', { name: /^Section: Overview,/ })
                .click();
            await expect(tabs.nth(0)).toHaveAccessibleName('Overview');
            await expect(tabs.nth(1)).toHaveAccessibleName('Structure');
            await shell
              .getByRole('tab', { name: section, exact: true })
              .click();
            await expect(
              panel.getByRole('heading', {
                name: 'Hull',
                level: 3,
                exact: true,
              }),
            ).toBeVisible();
          }
          await expectNoCapitalEdits(shell);
          await page.screenshot({
            path: testInfo.outputPath(
              `capital-${unit.scope}-${section}-${viewport.name}.png`,
            ),
            animations: 'disabled',
          });
        }
      });
    }
  });
}

async function section(page: Page, name: string, keyboard = false) {
  const selector = page.getByRole('button', { name: /^Section:/ });
  // A successful library response can precede the editor mounting. Wait
  // for the appropriate navigation control instead of sampling too early.
  const narrow = (page.viewportSize()?.width ?? 0) < 640;
  if (narrow) await activate(page, selector, keyboard);
  const tabs = page.getByRole('tablist', { name: 'Unit configuration tabs' });
  const target = tabs.getByRole('tab', { name, exact: true });
  if (!keyboard) return target.click();
  // The section tablist uses roving tabindex.
  await tabTo(page, tabs.getByRole('tab', { selected: true }));
  for (
    let i = 0;
    i < 12 && !(await target.evaluate((el) => el === document.activeElement));
    i++
  ) {
    const before = await page.evaluate(() => document.activeElement?.id);
    await page.keyboard.press(narrow ? 'ArrowDown' : 'ArrowRight');
    // Mech tab changes go through the router; wait for focus to move before the next key.
    await expect
      .poll(() => page.evaluate(() => document.activeElement?.id))
      .not.toBe(before);
  }
  await expect(target).toBeFocused();
  await page.keyboard.press('Enter');
}

test.describe('keyboard input helper', () => {
  test.setTimeout(20_000);

  test('replaces text and numeric values through keyboard navigation', async ({
    page,
  }) => {
    await page.setContent(`
      <label>Chassis Name<input value="Shilone"></label>
      <label>Armor<input type="number" value="18"></label>
      <button>Save</button>
    `);
    const chassis = page.getByRole('textbox', { name: 'Chassis Name' });
    const armor = page.getByRole('spinbutton', { name: 'Armor' });
    await fill(page, chassis, 'Flow Shilone', true, 'Shilone');
    await expect(chassis).toHaveValue('Flow Shilone');
    await expect(armor).toBeFocused();
    await fill(page, armor, '17', true, '18');
    await expect(armor).toHaveValue('17');
    await expect(page.getByRole('button', { name: 'Save' })).toBeFocused();
  });
  test('rejects a retained old prefix before leaving the field', async ({
    page,
  }) => {
    await page.setContent(`
      <label>Chassis Name<input value="Shilone"></label>
      <button>Save</button>
      <script>
        const input = document.querySelector('input');
        input.addEventListener('keydown', (event) => {
          if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'a') {
            // Inject a lost selection; the retained hosted context shows this
            // prefix outcome, without proving the event that caused it there.
            event.preventDefault();
            input.setSelectionRange(input.value.length, input.value.length);
          }
        });
      </script>
    `);
    const chassis = page.getByRole('textbox', { name: 'Chassis Name' });
    const failure = await fill(
      page,
      chassis,
      'Flow Shilone',
      true,
      'Shilone',
    ).then(
      () => undefined,
      (error: unknown) => error,
    );
    expect(failure instanceof Error).toBe(true);
    if (failure instanceof Error)
      expect(failure.message).toContain('toHaveValue');
    await expect(chassis).toHaveValue('ShiloneFlow Shilone');
    await expect(chassis).toBeFocused();
  });

  test('waits for the initial value before selecting and replacing text', async ({
    page,
  }, info) => {
    await page.setContent(`
      <label>Chassis Name<input value=""></label>
      <button>Save</button>
      <script>
        const input = document.querySelector('input');
        window.fillEvents = [];
        let initialized = false;
        const record = (event) => window.fillEvents.push({
          event, value: input.value,
          start: input.selectionStart, end: input.selectionEnd,
        });
        const initialize = () => {
          if (initialized) return;
          initialized = true;
          input.value = 'AA Jump Infantry';
          record('initial value committed');
        };
        input.addEventListener('focus', () => {
          record('focused before initial value');
          // Model the dialog's pending controlled-value initialization. It can
          // commit after selection; no product behavior is changed by this fixture.
          setTimeout(initialize, 1000);
        }, { once: true });
        input.addEventListener('keyup', (event) => {
          if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'a') {
            record('select all');
            initialize();
          }
        });
        input.addEventListener('input', () => record('input'));
      </script>
    `);
    const chassis = page.getByRole('textbox', { name: 'Chassis Name' });
    try {
      await fill(
        page,
        chassis,
        'Flow AA Jump Infantry',
        true,
        'AA Jump Infantry',
      );
      await expect(chassis).toHaveValue('Flow AA Jump Infantry');
      await expect(page.getByRole('button', { name: 'Save' })).toBeFocused();
      const events = await page.evaluate(() =>
        (
          window as typeof window & { fillEvents: { event: string }[] }
        ).fillEvents.map((entry) => entry.event),
      );
      expect(events.indexOf('initial value committed')).toBeLessThan(
        events.indexOf('select all'),
      );
    } finally {
      const events = await page.evaluate(
        () => (window as typeof window & { fillEvents: unknown[] }).fillEvents,
      );
      await info.attach('initial-value-event-order', {
        body: JSON.stringify(events, null, 2),
        contentType: 'application/json',
      });
    }
  });

  test('waits for the initial value before pointer fill selects the field', async ({
    page,
  }, info) => {
    await page.setContent(`
      <label>Chassis Name<input value=""></label>
      <button>Save</button>
      <script>
        const input = document.querySelector('input');
        window.fillEvents = [];
        let initialized = false;
        const record = (event) => window.fillEvents.push({
          event, value: input.value,
          start: input.selectionStart, end: input.selectionEnd,
        });
        const initialize = () => {
          if (initialized) return;
          initialized = true;
          input.value = 'Shilone';
          record('initial value committed');
        };
        // A pending controlled-value commit is independent of input focus.
        setTimeout(initialize, 1000);
        input.addEventListener('beforeinput', () => {
          record('pointer before input');
          // Native selection has completed; commit before replacement inserts.
          initialize();
        });
        input.addEventListener('input', () => record('input'));
      </script>
    `);
    const chassis = page.getByRole('textbox', { name: 'Chassis Name' });
    try {
      await fill(page, chassis, 'Flow Shilone', false, 'Shilone');
      await expect(chassis).toHaveValue('Flow Shilone');
      const events = await page.evaluate(() =>
        (
          window as typeof window & { fillEvents: { event: string }[] }
        ).fillEvents.map((entry) => entry.event),
      );
      expect(events.indexOf('initial value committed')).toBeLessThan(
        events.indexOf('pointer before input'),
      );
    } finally {
      const events = await page.evaluate(
        () => (window as typeof window & { fillEvents: unknown[] }).fillEvents,
      );
      await info.attach('initial-value-event-order', {
        body: JSON.stringify(events, null, 2),
        contentType: 'application/json',
      });
    }
  });

  test('replaces an explicitly empty field in both input modes', async ({
    page,
  }) => {
    for (const keyboard of [true, false]) {
      await page.setContent(`
        <label>Variant Designation<input value=""></label>
        <button>Save</button>
      `);
      const variant = page.getByRole('textbox', {
        name: 'Variant Designation',
      });
      await fill(page, variant, 'Saved 390', keyboard, '');
      await expect(variant).toHaveValue('Saved 390');
    }
  });
});

test.describe('library persistence and printing', () => {
  // Real catalog, SQLite save API and sheet renderer throughout. The print
  // harness only records the real popup document instead of opening an OS dialog.
  test.use({ serviceWorkers: 'block' });
  test.setTimeout(120_000);
  test.describe.configure({ retries: 0 });
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() =>
      Reflect.deleteProperty(Navigator.prototype, 'serviceWorker'),
    );
    await installPrintHarness(page);
  });

  const cases = [
    {
      family: 'mech',
      chassis: 'Atlas',
      model: 'AS7-D',
      section: 'Armor',
      total: 304,
      sheet: 'textArmor_HD',
    },
    {
      family: 'combat vehicle',
      chassis: 'Manticore Heavy Tank',
      model: '',
      section: 'Armor',
      total: 176,
      edit: 13,
      sheet: 'textArmor_RR',
    },
    {
      family: 'rail support vehicle',
      chassis: 'Flatbed Railcar',
      model: '',
      section: 'Structure',
      total: 64,
      edit: 121,
      sheet: 'textArmor_LS',
    },
    {
      family: 'support vehicle',
      chassis: 'Air Car',
      model: '',
      section: 'Armor',
      total: 32,
      sheet: 'textArmor_RR',
    },
    {
      family: 'fighter',
      chassis: 'Shilone',
      model: 'SL-17',
      section: 'Armor',
      total: 184,
      sheet: 'textArmor_NOS',
    },
    {
      family: 'small craft',
      chassis: 'Aquarius Escort',
      model: '',
      section: 'Armor',
      total: 608,
      edit: 55,
      sheet: 'textArmor_NOS',
    },
    {
      family: 'battle armor',
      chassis: 'Achileus Light Battle Armor',
      model: '(WoB)(Sqd4)',
      section: 'Squad',
      total: 6,
      sheet: 'circle.ba-armor',
    },
    {
      family: 'infantry',
      chassis: 'AA Jump Infantry',
      model: '292nd League Regulars',
      section: 'Platoon',
      total: 21,
      sheet: '[id^="soldier_"][visibility="visible"].platoon-trooper',
    },
    {
      family: 'ProtoMech',
      chassis: 'Centaur',
      model: '',
      section: 'Armor',
      total: 20,
      sheet: 'armorPipsHD',
    },
  ] as const;
  type FlowCase = (typeof cases)[number];

  async function library(
    page: Page,
    chassis: string,
    model: string,
    {
      savedId,
      keyboard = false,
    }: { savedId?: string; keyboard?: boolean } = {},
  ) {
    const saved = savedId !== undefined;
    await activate(
      page,
      page.getByRole('button', {
        name: /^(Load from Library|Add Unit \(Ctrl\+O\))$/,
      }),
      keyboard,
    );
    const dialog = page.getByRole('dialog', { name: 'Add Unit', exact: true });
    await expect(dialog.getByText('Loading units...')).toBeHidden({
      timeout: 60_000,
    });
    const source = dialog.getByRole('combobox').first();
    await fill(
      page,
      dialog.getByPlaceholder('Search by chassis or variant...'),
      `${chassis} ${model}`.trim(),
      keyboard,
      '',
    );
    if (keyboard) {
      await tabTo(page, source);
      await page.keyboard.press('Home');
      await page.keyboard.press(saved ? 'ArrowDown' : 'End');
      await page.keyboard.press('Tab');
    } else await source.selectOption(saved ? 'custom' : 'canonical');
    await expect(source).toHaveValue(saved ? 'custom' : 'canonical');
    const row = libraryRow(page, dialog, { chassis, model });
    await expect(row).toHaveCount(1);
    await activate(page, row, keyboard);
    const load = dialog.getByRole('button', { name: 'Load Unit', exact: true });
    await expect(load).toBeEnabled();
    // Loading the catalog and selecting a row can outlast the response
    // timeout. Only Load Unit requests the saved copy.
    const [response] = await Promise.all([
      saved
        ? page.waitForResponse(
            (r) =>
              r.request().method() === 'GET' &&
              r
                .url()
                .endsWith(`/api/units/custom/${encodeURIComponent(savedId)}`),
          )
        : undefined,
      activate(page, load, keyboard),
    ]);
    if (response) {
      expect(
        response.ok(),
        `Load Unit returned HTTP ${response.status()}`,
      ).toBe(true);
    }
    await expect(dialog).toBeHidden();
  }

  /** Compare the actual, edited reading view with the browser print document. */
  async function readPhoneSheet(
    page: Page,
    unit: FlowCase,
    name: string,
    edited: number,
  ) {
    const quick = await expectQuickSheet(page);
    await expect(quick.getByRole('heading', { level: 2 })).toHaveText(name);
    // Check on entry, before the confirmation can expire on its own.
    expect(await page.getByText(/^Unit ".*" loaded$/).isVisible()).toBe(false);
    const facts = await quick.locator('dt').evaluateAll((terms) =>
      Object.fromEntries(
        terms.map((term) => {
          const label = term.textContent?.trim();
          const value = term.nextElementSibling?.textContent?.trim();
          if (!label || !value)
            throw new Error(`Missing Quick Sheet value for ${label}`);
          return [label, value] as const;
        }),
      ),
    );
    const protection = (name: string) =>
      quick
        .getByRole('row')
        .filter({ has: page.getByRole('rowheader', { name, exact: true }) })
        .getByRole('cell');
    if (unit.family === 'mech' || unit.family === 'ProtoMech') {
      await expect(protection('Head').first()).toHaveText(String(edited));
    } else if (unit.family === 'infantry') {
      expect(facts.Troopers).toBe('18');
    } else if (unit.family === 'battle armor') {
      expect(facts['Trooper 1']).toBe(String(edited));
    } else if (unit.family === 'rail support vehicle') {
      for (const side of ['Left Side', 'Right Side'])
        await expect(protection(side)).toHaveText(['16', '13']);
      expect(facts.Motion).toBe('Rail');
    } else if (
      unit.family === 'combat vehicle' ||
      unit.family === 'support vehicle'
    ) {
      await expect(protection('Rear').first()).toHaveText(String(edited));
      if (unit.family === 'combat vehicle') {
        await expect(protection('Rear').last()).toHaveText('6');
      }
    } else {
      expect(facts.Nose).toBe(String(edited));
      expect(
        Object.keys(facts).slice(
          Object.keys(facts).indexOf('Nose'),
          Object.keys(facts).indexOf('Nose') + 2,
        ),
      ).toEqual(['Nose', 'Aft']);
    }
    const fields: Record<string, string> = { type: name, bv: facts.BV };
    if (unit.family === 'battle armor') {
      fields.mpWalk = facts.Ground;
      fields.mp_2 = facts.Jump;
    } else if (unit.family === 'infantry') {
      fields.mp_1 = facts.Jump;
      fields.mp_2 = facts.Ground;
    } else {
      fields.mpWalk = facts.Walk ?? facts.Cruise ?? facts['Safe Thrust'];
      fields.mpRun = facts.Run ?? facts.Flank ?? facts['Max Thrust'];
    }
    for (const value of Object.values(fields)) expect(value).toBeTruthy();
    return fields;
  }

  async function printCurrentSheet(page: Page, keyboard: boolean) {
    await openPrintOptions(page, keyboard);
    const popup = page.waitForEvent('popup');
    await activate(
      page,
      page.getByRole('button', { name: 'Print', exact: true }),
      keyboard,
    );
    await expect.poll(async () => (await printCaptures(page)).length).toBe(1);
    const svg = await (
      await popup
    )
      .locator('body > svg')
      .evaluate((el) => el.outerHTML);
    await expectPrintWindowClosesAfterPrint(page);
    expect(svg).not.toMatch(/Lorem Ipsum|%d|%s DATA/);
    return svg;
  }

  async function expectRailcarSheet(page: Page, svg: string) {
    const shell = page.getByTestId('vehicle-customizer');
    const bv = (
      await statusItem(shell, 'BV').locator('span').nth(1).textContent()
    )?.trim();
    expect(bv).toMatch(/^\d+$/);
    const printed = await page.evaluate((source) => {
      const doc = new DOMParser().parseFromString(source, 'image/svg+xml');
      const value = (id: string) => doc.getElementById(id)?.textContent?.trim();
      return {
        movement: value('movementType'),
        mass: value('tonnage'),
        bv: value('bv'),
        sides: ['LS', 'RS'].map((side) => ({
          label: value('textArmor_' + side),
          pips: doc.querySelectorAll('#armorPips' + side + ' circle').length,
        })),
      };
    }, svg);
    expect(printed).toEqual({
      movement: 'Rail',
      mass: '121',
      bv,
      sides: [
        { label: '16', pips: 16 },
        { label: '16', pips: 16 },
      ],
    });
  }

  function editInput(page: Page, unit: FlowCase) {
    if (unit.family === 'rail support vehicle')
      return page.getByTestId('vehicle-tonnage-input');
    if (unit.family.includes('vehicle'))
      return page
        .getByTestId('vehicle-armor-allocation-section')
        .getByRole('spinbutton', {
          name: 'Rear armor allocation',
          exact: true,
        });
    if (unit.family === 'fighter' || unit.family === 'small craft')
      return page.getByTestId('aerospace-arc-input-Nose');
    if (unit.family === 'battle armor' || unit.family === 'infantry')
      return page
        .locator(
          `div:has(> label:text-is("${unit.family === 'infantry' ? 'Troopers / Squad' : 'Armor/Trooper'}"))`,
        )
        .getByRole('spinbutton');
    if (unit.family === 'ProtoMech')
      return page.getByRole('spinbutton', {
        name: 'Head armor points',
        exact: true,
      });
    return page.getByRole('spinbutton', {
      name: 'Head front armor',
      exact: true,
    });
  }

  function figure(page: Page, unit: FlowCase) {
    if (unit.family === 'mech') return page.getByTestId('unit-info-stat-armor');
    const label =
      unit.family === 'infantry'
        ? 'Troopers'
        : unit.family === 'battle armor'
          ? 'Armor/Trooper'
          : 'Armor';
    return statusItem(page, label);
  }

  async function keyFigures(page: Page, unit: FlowCase) {
    const labels =
      unit.family === 'mech'
        ? ['weight', 'armor', 'movement', 'bv']
        : [
            unit.family === 'battle armor' || unit.family === 'infantry'
              ? 'Troopers'
              : 'Weight',
            unit.family === 'fighter' || unit.family === 'small craft'
              ? 'Thrust'
              : 'Movement',
            unit.family === 'fighter' || unit.family === 'small craft'
              ? 'Battle Value'
              : 'BV',
          ];
    return Promise.all(
      labels.map(async (label) => {
        const stat =
          unit.family === 'mech'
            ? page.getByTestId(`unit-info-stat-${label}`)
            : statusItem(page, label);
        await expect(stat).toContainText(/\d/);
        return (await stat.textContent())?.replace(/\s+/g, ' ').trim();
      }),
    );
  }

  async function noOverflow(page: Page) {
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  }

  /** The unit tab keeps a long name inside its box (or ellipsized) and its close button on screen. */
  async function longLabelFits(page: Page, name: string) {
    const label = page
      .getByRole('tab', { name, exact: true })
      .locator('[data-unit-tab-name]');
    await expect(label).toHaveText(name);
    expect(
      await label.evaluate((el) => {
        const style = getComputedStyle(el);
        return (
          el.scrollWidth <= el.clientWidth ||
          (style.textOverflow === 'ellipsis' && style.overflowX === 'hidden')
        );
      }),
    ).toBe(true);
    const close = page.getByRole('button', {
      name: `Close ${name}`,
      exact: true,
    });
    await expect(close).toBeInViewport();
    // The name must not run under the close button.
    const [text, button] = await Promise.all([
      label.boundingBox(),
      close.boundingBox(),
    ]);
    expect(text!.x + text!.width).toBeLessThanOrEqual(button!.x + 0.5);
  }

  const viewports = [
    { width: 390, height: 844 },
    { width: 1440, height: 900 },
  ];
  for (const viewport of viewports) {
    test.describe(`library flows ${viewport.width}`, () => {
      test.use({ viewport });

      for (const design of [
        {
          chassis: 'AA Jump Infantry',
          model: '292nd League Regulars',
          infantry: true,
        },
        {
          chassis: 'Achileus Light Battle Armor',
          model: '(WoB)(Sqd4)',
          infantry: false,
        },
      ]) {
        test(`focused editor sections for ${design.chassis} survive save and reopen @customizer`, async ({
          page,
          request,
        }, info) => {
          let savedId: string | undefined;
          const name = 'Draft ' + uniqueTag(info);
          const model = 'Section Check';
          const combo = (name: string) =>
            page.getByRole('combobox', { name, exact: true });
          const move = async (name: string) => {
            await section(page, name);
            const pane = page.getByRole('tabpanel', { name, exact: true });
            await expect(pane).toBeVisible();
            if (viewport.width < 640) {
              // Check immediately, before the load confirmation expires on its own.
              expect(
                await page.getByText(/^Unit ".*" loaded$/).isVisible(),
              ).toBe(false);
            }
            await expect(pane).not.toContainText(
              /coming soon|will populate|will be wired/i,
            );
            await noOverflow(page);
            return pane;
          };
          const capture = async (label: string) => {
            await page.screenshot({
              path: info.outputPath(label + '-' + viewport.width + '.png'),
              animations: 'disabled',
            });
            if (viewport.width === 390) {
              await expectPersonnelStats(page, [5]);
              await page.setViewportSize({ width: 320, height: 568 });
              await expectPersonnelStats(page, [3, 2]);
              await page.screenshot({
                path: info.outputPath(label + '-320.png'),
                animations: 'disabled',
              });
              await page.setViewportSize(viewport);
            }
          };
          async function inspectSections(edit: boolean) {
            if (design.infantry) {
              await move('Primary Weapon');
              const primary = combo('Primary Weapon');
              if (edit) {
                await expect(primary.locator('option:checked')).toHaveText(
                  'Auto-Rifle (Modern, Generic)',
                );
                await primary.selectOption('inf-rifle');
              }
              await expect(primary).toHaveValue('inf-rifle');
              await expect(primary.locator('option:checked')).toHaveText(
                'Rifle',
              );
              await expect(
                primary.getByRole('option', {
                  name: 'Laser Rifle',
                  exact: true,
                }),
              ).toHaveCount(1);
              const secondaryPanel = await move('Secondary Weapons');
              const secondary = combo('Secondary Weapon (Optional)');
              if (edit) {
                await expect(secondaryPanel).toContainText('2 per squad');
                await secondary.selectOption('inf-srm2');
              }
              await expect(secondary).toHaveValue('inf-srm2');
              await expect(secondaryPanel).toContainText('1 per squad');
              await expect(secondaryPanel.getByRole('note')).toHaveCount(0);
              if (edit) await capture('secondary');
              await move('Specialization');
              const specialization = combo('Specialization');
              if (edit) await specialization.selectOption('Marine');
              await expect(specialization).toHaveValue('Marine');
            } else {
              await move('Manipulators');
              const right = combo('Right Manipulator');
              if (edit) await right.selectOption('None');
              await expect(right).toHaveValue('None');
              await expect(combo('Left Manipulator')).toHaveValue('Basic');
              await move('Jump/UMU');
              const jump = page.getByRole('spinbutton', { name: 'Jump MP' });
              if (edit) await jump.fill('2');
              await expect(jump).toHaveValue('2');
              const ap = await move('AP Weapons');
              await expect(
                ap.getByRole('checkbox', { name: 'Anti-Personnel Mount' }),
              ).toBeDisabled();
              await expect(ap).toContainText('Auto-Rifle (Modern, Generic)');
              await expect(ap).toContainText('Left Arm');
              if (edit) await capture('mounts');
              const modular = await move('Modular Weapons');
              await expect(modular).toContainText(
                /individual modular assignments are not supported/i,
              );
              const enabled = modular.getByRole('checkbox', {
                name: 'Modular Mount',
              });
              if (edit) await enabled.check();
              await expect(enabled).toBeChecked();
            }
          }
          try {
            await page.goto('/customizer');
            await library(page, design.chassis, design.model);
            await inspectSections(true);
            await page
              .getByRole('button', { name: 'Save active unit to library' })
              .click();
            const save = page.getByRole('dialog', {
              name: 'Save Unit',
              exact: true,
            });
            await fill(
              page,
              save.getByLabel('Chassis Name'),
              name,
              false,
              design.chassis,
            );
            await fill(
              page,
              save.getByLabel('Variant Designation'),
              model,
              false,
              design.model,
            );
            const posted = page.waitForResponse(
              (r) =>
                r.url().endsWith('/api/units/custom') &&
                r.request().method() === 'POST',
            );
            await save
              .getByRole('button', { name: 'Save', exact: true })
              .click();
            const result = await posted;
            expect(result.ok()).toBe(true);
            savedId = (await result.json()).data.id;
            expect(savedId).toBeTruthy();
            await expect(save).toBeHidden();
            await page.reload();
            const close = page.getByRole('button', {
              name: `Close ${name} ${model}`,
              exact: true,
            });
            await expect(close).toBeVisible();
            await close.click();
            await library(page, name, model, { savedId });
            await inspectSections(false);
            await move('Preview');
            if (viewport.width < 640) {
              const quick = await expectQuickSheet(page);
              await expect(quick).toContainText(
                design.infantry
                  ? '1 per squad'
                  : 'Auto-Rifle (Modern, Generic)',
              );
              await expect(quick).not.toContainText(
                /InfantryAssaultRifle|inf-srm2/,
              );
              if (design.infantry) {
                await expect(quick).toContainText('SRM Launcher');
                await expect(quick).not.toContainText(/BV\s*unavailable/i);
              }
            }
          } finally {
            if (savedId) await request.delete('/api/units/custom/' + savedId);
          }
        });
      }

      test('vehicle checks show every reason, navigate and recover @customizer', async ({
        page,
      }) => {
        await page.goto('/customizer');
        await library(page, 'Manticore Heavy Tank', '');
        await section(page, 'Structure');
        const shell = page.getByTestId('vehicle-customizer');
        const input = page.getByTestId('vehicle-tonnage-input');
        await expect(input).toHaveValue('60');
        await input.fill('20');
        await expect(statusItem(shell, 'Weight')).toContainText(
          /40\.5\s*\/ 20\.0 t/,
        );
        const bar = shell.locator(':scope > div').first();
        await expectStatsFit(bar);
        await expect(statusItem(shell, 'Armor')).toContainText(/176\s*\/ 110/);
        await expect(statusItem(shell, 'Movement')).toContainText('Tracked');
        const checks = shell.getByRole('button', {
          name: /Review vehicle checks, 2 errors/,
        });
        await expect(checks).toBeInViewport({ ratio: 1 });
        await expect(
          shell.getByRole('button', { name: 'Show Battle Value breakdown' }),
        ).toBeInViewport({ ratio: 1 });
        await checks.click();
        const dialog = page.getByRole('dialog', { name: /Build Status/ });
        const rows = dialog.getByRole('listitem');
        await expect(rows).toHaveCount(2);
        const weight = rows.filter({ hasText: 'Overweight by 20.5 t' });
        await expect(weight).toContainText('40.5 t of 20.0 t used');
        const armor = rows.filter({ hasText: 'Armor over by 66 points' });
        await expect(armor).toContainText('176 allocated, limit 110');
        for (const row of [armor, weight]) {
          await expect(row).toHaveCSS('text-align', 'left');
          const action = row.getByRole('button');
          await expect(action).toHaveCount(1);
          await expect(action).toBeInViewport({ ratio: 1 });
          expect((await action.boundingBox())!.height).toBeGreaterThanOrEqual(
            44,
          );
        }
        if (viewport.width < 640) {
          expect((await dialog.boundingBox())!.height).toBeLessThanOrEqual(280);
        }
        await expect(dialog.locator('details dl')).toBeHidden();
        await dialog.getByText('Weight breakdown').click();
        await expect(dialog.locator('details dl')).toContainText('Engine');
        await expect(dialog.locator('details dl')).not.toContainText(
          /Secondary turret mechanism|Power amplifiers|Lift/,
        );
        await expect(dialog.locator('details')).toContainText(
          '40.5 t of 20.0 t used',
        );
        await armor.getByRole('button', { name: 'Go to Armor' }).click();
        await expect(dialog).toBeHidden();
        await expect(shell.getByTestId('vehicle-armor-tab')).toBeVisible();
        await expect(
          shell.getByRole('tabpanel', { name: 'Armor' }),
        ).toBeFocused();
        await expect(shell.getByTestId('vehicle-armor-summary')).toContainText(
          'Armor over by 66 points',
        );
        await checks.click();
        await weight.getByRole('button', { name: 'Go to Structure' }).click();
        await expect(
          shell.getByRole('tabpanel', { name: 'Structure' }),
        ).toBeFocused();
        await expect(input).toHaveAccessibleDescription(
          /Overweight by 20\.5 t/,
        );
        await input.fill('60');
        await expect(input).not.toHaveAccessibleDescription(/Overweight/);
        const ok = shell.getByRole('button', {
          name: /Review vehicle checks, Ready/,
        });
        await ok.click();
        await expect(dialog).toHaveAccessibleName(/Build Status.*Legal.*Ready/);
        await expect(dialog.getByRole('listitem')).toHaveCount(0);
        await page.keyboard.press('Escape');
        await expect(ok).toBeFocused();
      });

      test('vehicle checks let the player correct only the Air Car fuel error @customizer', async ({
        page,
      }) => {
        await page.goto('/customizer');
        await library(page, 'Air Car', '');
        await section(page, 'Overview');
        const shell = page.getByTestId('vehicle-customizer');
        await shell
          .getByRole('button', { name: /Review vehicle checks, 4 errors/ })
          .click({ timeout: 5000 });
        const dialog = page.getByRole('dialog', { name: /Build Status/ });
        const fuel = dialog
          .getByRole('listitem')
          .filter({ hasText: /must allocate some weight for fuel/ });
        await fuel.getByRole('button', { name: 'Go to Structure' }).click();
        await expect(
          shell.getByRole('tabpanel', { name: 'Structure' }),
        ).toBeFocused();
        const field = shell.getByRole('spinbutton', { name: 'Fuel mass (t)' });
        await expect(field).toHaveValue('0');
        await field.fill('0.125');
        await shell
          .getByRole('button', { name: /Review vehicle checks, 3 errors/ })
          .click();
        await expect(fuel).toHaveCount(0);
        await expect(dialog.getByText(/Armor allocated \(32\)/)).toBeVisible();
      });

      for (const unit of [
        {
          chassis: 'HTE Micro-Copter',
          initial: '0.04',
          edited: '0.041',
          mass: '41 kg',
        },
        {
          chassis: 'Boomerang Spotter Plane',
          initial: '4.999',
          edited: '4.875',
          mass: '4,875 kg',
        },
      ]) {
        test(`fractional mass set on Structure and shown on Overview for ${unit.chassis} @customizer`, async ({
          page,
        }) => {
          await page.goto('/customizer');
          await library(page, unit.chassis, '');
          await section(page, 'Structure');
          const field = page.getByRole('spinbutton', { name: /Tonnage$/ });
          await expect(field).toHaveValue(unit.initial);
          await field.fill('');
          await field.pressSequentially(unit.edited);
          await expect(field).toHaveValue(unit.edited);
          await expect(
            statusItem(page.locator('body'), 'Weight'),
          ).toContainText(unit.mass);
          await section(page, 'Overview');
          await expect(page.getByTestId('non-mech-tonnage')).toHaveText(
            `${unit.edited} t`,
          );
          await section(page, 'Structure');
          await expect(field).toHaveValue(unit.edited);
        });
      }

      for (const unit of cases) {
        test(`${unit.family}: edit, save, reload, reopen and print @customizer`, async ({
          page,
          request,
        }, info) => {
          // Keyboard-only at the wide width for every family; battle armor at both.
          const keyboard =
            viewport.width === 1440 || unit.family === 'battle armor';
          let savedId: string | undefined;
          try {
            await page.goto('/customizer');
            await library(page, unit.chassis, unit.model, { keyboard });
            await expect(figure(page, unit)).toContainText(String(unit.total));
            await section(page, unit.section, keyboard);
            if (unit.family === 'mech')
              await activate(
                page,
                page.getByRole('button', { name: /^Head armor:/ }),
                keyboard,
              );
            const input = editInput(page, unit);
            const initialValue = await input.inputValue();
            const original = Number(initialValue);
            expect(original).toBeGreaterThan(0);
            // mm-data 50f7efef Shilone SL-17.blk:91-96. A change from 60
            // to 59 detects an obsolete per-arc clamp (MegaMek 48fcb2f64
            // TestAero.java:604-626, MegaMekLab 62bf1936 UnitUtil.java:900-916).
            if (unit.family === 'fighter') expect(original).toBe(60);
            const edited = 'edit' in unit ? unit.edit : original - 1;
            await fill(page, input, String(edited), keyboard, initialValue);
            await expect(input).toHaveValue(String(edited));
            const total =
              unit.family === 'rail support vehicle'
                ? unit.total
                : unit.family === 'infantry'
                  ? 18
                  : unit.total - original + edited;
            if (unit.family === 'rail support vehicle') {
              expect(original).toBe(120);
              await expect
                .soft(page.getByTestId('vehicle-motion-type-select'))
                .toHaveValue('Rail', { timeout: 1500 });
              // The legacy loader could repair the stale hull at reopen. Check the live edit too.
              await section(page, 'Preview', keyboard);
              if (viewport.width < 640) {
                const quick = await expectQuickSheet(page);
                await expect(quick).toContainText('121 t');
                await expect(quick).toContainText('Rail');
                for (const side of ['Left Side', 'Right Side'])
                  await expect(
                    quick.getByRole('row', {
                      name: `${side} 16 13`,
                      exact: true,
                    }),
                  ).toBeVisible();
              }
              await openPaperView(page, keyboard);
              await expect(
                page.locator('canvas[data-testid$="record-sheet-canvas"]'),
              ).toBeVisible();
              await expectRailcarSheet(
                page,
                await printCurrentSheet(page, keyboard),
              );
            }
            await expect(figure(page, unit)).toContainText(String(total));
            // The Armor tab's own running total follows the edit.
            if (unit.family === 'ProtoMech')
              await expect(
                page.getByTestId('protomech-armor-total-used'),
              ).toHaveText(String(total));
            const figures =
              (await figure(page, unit).textContent())
                ?.replace(/\s+/g, ' ')
                .trim() ?? '';
            const metrics = await keyFigures(page, unit);
            await activate(
              page,
              page.getByRole('button', { name: 'Save active unit to library' }),
              keyboard,
            );
            const save = page.getByRole('dialog', {
              name: 'Save Unit',
              exact: true,
            });
            // A deliberately long saved name exercises long-label layout.
            const chassis = `Flow ${unit.chassis} Long Label Layout Check ${uniqueTag(info)}`;
            const model = `Saved ${viewport.width}`;
            await fill(
              page,
              save.getByLabel('Chassis Name'),
              chassis,
              keyboard,
              unit.chassis,
            );
            await fill(
              page,
              save.getByLabel('Variant Designation'),
              model,
              keyboard,
              unit.model,
            );
            const button = save.getByRole('button', {
              name: 'Save',
              exact: true,
            });
            await expect(button).toBeEnabled();
            const posted = page.waitForResponse(
              (r) =>
                r.url().endsWith('/api/units/custom') &&
                r.request().method() === 'POST',
            );
            await activate(page, button, keyboard);
            const response = await posted;
            expect(response.ok()).toBe(true);
            savedId = (await response.json()).data.id;
            expect(savedId).toBeTruthy();
            await expect(save).toBeHidden();
            await page.reload();
            await expect(figure(page, unit)).toHaveText(figures);
            await expect.poll(() => keyFigures(page, unit)).toEqual(metrics);
            // Close the draft so the library must fetch the saved server copy.
            await activate(
              page,
              page.getByRole('button', {
                name: `Close ${chassis} ${model}`,
                exact: true,
              }),
              keyboard,
            );
            await library(page, chassis, model, { savedId, keyboard });
            await section(page, unit.section, keyboard);
            if (unit.family === 'mech')
              await activate(
                page,
                page.getByRole('button', { name: /^Head armor:/ }),
                keyboard,
              );
            await expect(editInput(page, unit)).toHaveValue(String(edited));
            if (unit.family === 'rail support vehicle')
              await expect(
                page.getByTestId('vehicle-motion-type-select'),
              ).toHaveValue('Rail');
            if (unit.family === 'ProtoMech')
              await expect(
                page.getByTestId('protomech-armor-total-used'),
              ).toHaveText(String(total));
            await expect(figure(page, unit)).toHaveText(figures);
            await expect.poll(() => keyFigures(page, unit)).toEqual(metrics);
            await noOverflow(page);
            await longLabelFits(page, `${chassis} ${model}`);
            await page.screenshot({
              path: info.outputPath(
                `saved-${unit.family}-${viewport.width}.png`,
              ),
              animations: 'disabled',
            });
            await section(page, 'Preview', keyboard);
            const phoneSheet =
              viewport.width < 640
                ? await readPhoneSheet(
                    page,
                    unit,
                    `${chassis} ${model}`,
                    edited,
                  )
                : undefined;
            await openPaperView(page, keyboard);
            const canvas = page.locator(
              'canvas[data-testid$="record-sheet-canvas"]',
            );
            await expect(canvas).toBeVisible();
            // A painted sheet must contain non-white ink, not merely a canvas node.
            await expect
              .poll(() =>
                canvas.evaluate((node) => {
                  const c = node as HTMLCanvasElement;
                  const pixels = c
                    .getContext('2d')
                    ?.getImageData(0, 0, c.width, c.height).data;
                  return pixels
                    ? pixels.some(
                        (v, i) =>
                          i % 4 !== 3 && v < 128 && pixels[i - (i % 4) + 3] > 0,
                      )
                    : false;
                }),
              )
              .toBe(true);
            const svg = await printCurrentSheet(page, keyboard);
            if (unit.family === 'rail support vehicle')
              await expectRailcarSheet(page, svg);
            const { sheetFigure, printed } = await page.evaluate(
              ({ svg, selector, family, fields }) => {
                const doc = new DOMParser().parseFromString(
                  svg,
                  'image/svg+xml',
                );
                const field = (id: string) =>
                  doc.getElementById(id)?.textContent?.trim();
                const printed = Object.fromEntries(
                  fields.map((id) => [id, field(id)]),
                );
                // The ProtoMech template wraps long names onto a second line.
                if (family === 'ProtoMech')
                  printed.type = [field('type'), field('type2')]
                    .filter(Boolean)
                    .join(' ');
                const readFigure = () => {
                  if (family === 'battle armor' || family === 'infantry')
                    return doc.querySelectorAll(selector).length;
                  if (family === 'ProtoMech')
                    return doc
                      .getElementById(selector)
                      ?.querySelectorAll('circle').length;
                  const text = field(selector);
                  return family === 'mech' ? text : Number(text);
                };
                return { sheetFigure: readFigure(), printed };
              },
              {
                svg,
                selector: unit.sheet,
                family: unit.family,
                fields: phoneSheet ? Object.keys(phoneSheet) : ['type'],
              },
            );
            expect(sheetFigure).toBe(
              unit.family === 'rail support vehicle'
                ? 16
                : unit.family === 'battle armor'
                  ? 24
                  : unit.family === 'infantry'
                    ? 18
                    : unit.family === 'mech'
                      ? `( ${edited} )`
                      : edited,
            );
            expect(printed.type).toBe(`${chassis} ${model}`);
            if (phoneSheet) expect(printed).toEqual(phoneSheet);
            await noOverflow(page);
            await page.screenshot({
              path: info.outputPath(
                `print-${unit.family}-${viewport.width}.png`,
              ),
              animations: 'disabled',
            });
            // The removed reference is the real saved resource just deleted above.
            if (unit.family === 'infantry') {
              expect(
                (await request.delete(`/api/units/custom/${savedId}`)).ok(),
              ).toBe(true);
              await page.goto(`/units/${savedId}`);
              await expect(
                page.getByRole('heading', {
                  name: 'Unit Not Found',
                  exact: true,
                }),
              ).toBeVisible();
              await expect(
                page.getByText(
                  'This unit is not in your library. It may have been deleted.',
                  { exact: true },
                ),
              ).toBeVisible();
              await expect(page.getByRole('main')).not.toContainText(savedId!);
              await page.screenshot({
                path: info.outputPath(`removed-${viewport.width}.png`),
                animations: 'disabled',
              });
            }
          } finally {
            if (savedId) await request.delete(`/api/units/custom/${savedId}`);
          }
        });
      }

      test('an edited canonical unit cannot overwrite its official record @customizer', async ({
        page,
        request,
      }, info) => {
        // Row 4.2 canonical clone protection: the save dialog refuses the official
        // name (UnitNameValidator.checkCanonicalConflict), and saving the edit under
        // a new name leaves the canonical Atlas unchanged when reopened.
        const unit = cases[0];
        let savedId: string | undefined;
        try {
          await page.goto('/customizer');
          await library(page, unit.chassis, unit.model);
          await section(page, unit.section);
          await page.getByRole('button', { name: /^Head armor:/ }).click();
          const input = editInput(page, unit);
          const original = Number(await input.inputValue());
          await input.fill(String(original - 1));
          await expect(figure(page, unit)).toContainText(
            String(unit.total - 1),
          );
          await page
            .getByRole('button', { name: 'Save active unit to library' })
            .click();
          const save = page.getByRole('dialog', {
            name: 'Save Unit',
            exact: true,
          });
          await expect(save.getByLabel('Chassis Name')).toHaveValue(
            unit.chassis,
          );
          await expect(save.getByLabel('Variant Designation')).toHaveValue(
            unit.model,
          );
          await expect(
            save.getByText(
              `"${unit.chassis} ${unit.model}" is an official BattleTech unit and cannot be overwritten. Please choose a different name.`,
              { exact: true },
            ),
          ).toBeVisible();
          const button = save.getByRole('button', {
            name: 'Save',
            exact: true,
          });
          await expect(button).toBeDisabled();
          const model = `Clone ${uniqueTag(info)}`;
          await save.getByLabel('Variant Designation').fill(model);
          await expect(button).toBeEnabled();
          const posted = page.waitForResponse(
            (r) =>
              r.url().endsWith('/api/units/custom') &&
              r.request().method() === 'POST',
          );
          await button.click();
          const response = await posted;
          expect(response.ok()).toBe(true);
          savedId = (await response.json()).data.id;
          await expect(save).toBeHidden();
          await page
            .getByRole('button', {
              name: `Close ${unit.chassis} ${model}`,
              exact: true,
            })
            .click();
          // The official record reopens with its original armor.
          await library(page, unit.chassis, unit.model);
          await expect(figure(page, unit)).toContainText(String(unit.total));
        } finally {
          if (savedId) await request.delete(`/api/units/custom/${savedId}`);
        }
      });

      test('capital remains read-only and prints its record sheet @customizer', async ({
        page,
      }, info) => {
        await installPrintHarness(page);
        await page.goto('/customizer');
        await library(page, 'Crucible Station', '');
        const shell = page.getByTestId('capital-ship-customizer');
        await expect(
          shell.getByText('Read-Only', { exact: true }),
        ).toBeVisible();
        await expect(shell.locator('input, select, textarea')).toHaveCount(0);
        await expect(
          page.getByRole('button', { name: 'Save active unit to library' }),
        ).toHaveCount(0);
        if (process.env.RECORD_SHEET_PINNED_ASSETS)
          await page.route('**/record-sheets/**', async (route) => {
            const relative = new URL(route.request().url()).pathname.replace(
              '/record-sheets/',
              '',
            );
            await route.fulfill({
              contentType: 'image/svg+xml',
              body: readFileSync(
                path.join(process.env.RECORD_SHEET_PINNED_ASSETS!, relative),
              ),
            });
          });
        await expect(
          shell.getByRole('tab', { includeHidden: true }),
        ).toHaveCount(3);
        await section(page, 'Preview');
        if (viewport.width < 640) {
          const quick = await expectQuickSheet(page);
          await expect(quick).toContainText('Crucible Station');
          await expect(quick).toContainText('(15 shots)');
          await expect(quick).not.toContainText(/SRM-6:\d+/);
          await expect(quick).toContainText('Read-only');
          await expect(
            quick.getByRole('heading', { name: 'Bays' }),
          ).toBeVisible();
        }
        await openPaperView(page);
        // Its 56 mounts print as 12 bay rows, which fit the front page.
        await expect(
          shell.getByRole('img', {
            name: /Crucible Station.* record sheet page/,
          }),
        ).toHaveCount(1);
        // This station has more bays than the front page holds.
        await library(page, 'Capitol System Defense Station', '(3051)');
        await section(page, 'Preview');
        await openPaperView(page);
        const images = shell.getByRole('img', {
          name: /Capitol System Defense Station.* record sheet page/,
        });
        const count = 2;
        await expect(images).toHaveCount(count);
        const source = await images
          .first()
          .evaluate((el) =>
            decodeURIComponent((el as HTMLImageElement).src.split(',')[1]),
          );
        expect(source).toContain(
          'data-capital-template="spacestation_default"',
        );
        expect(source).toContain('(complete)');
        await openPrintOptions(page);
        await page.getByRole('button', { name: 'Print', exact: true }).click();
        await expect
          .poll(async () => (await printCaptures(page)).length)
          .toBe(1);
        const capture = (await printCaptures(page))[0];
        expect(capture.sheetCount).toBe(count);
        expect(capture.typeName).toBe('Capitol System Defense Station (3051)');
        await expectPrintWindowClosesAfterPrint(page);
        const downloadPromise = page.waitForEvent('download');
        await page
          .getByRole('button', { name: 'Download PDF', exact: true })
          .click();
        const download = await downloadPromise;
        const filename = info.outputPath('capital-record-sheets.pdf');
        await download.saveAs(filename);
        const pdf = readFileSync(filename).toString('latin1');
        expect(pdf.startsWith('%PDF')).toBe(true);
        expect(pdf.match(/\/Type\s*\/Page(?!s)/g)).toHaveLength(count);
        await noOverflow(page);
        await page.screenshot({
          path: info.outputPath(`capital-${viewport.width}.png`),
          animations: 'disabled',
        });
      });
    });
  }

  test('ProtoMech Armor: Clear then Auto places the legal total @customizer', async ({
    page,
  }) => {
    // Row 4.1 item a-3: Auto is MegaMekLab's allocation at the legal total. Centaur
    // is 5 t with a main gun, so the pinned cap is 24 + 3 = 27 (TestProtoMek.maxArmorFactor).
    await page.goto('/customizer');
    await library(page, 'Centaur', '');
    await section(page, 'Armor');
    const used = page.getByTestId('protomech-armor-total-used');
    await expect(page.getByTestId('protomech-armor-total-max')).toHaveText(
      '27',
    );
    await page.getByRole('button', { name: 'Clear', exact: true }).click();
    await expect(used).toHaveText('0');
    await page
      .getByRole('button', { name: 'Auto-Allocate', exact: true })
      .click();
    await expect(used).toHaveText('27');
    // 5 t: head 2 + 5/2, torso 2 x 5, arms 2, legs 2 x 3, main gun 3 x 1.
    await expect(page.getByLabel('Head armor points')).toHaveValue('4');
    await expect(page.getByLabel('Torso armor points')).toHaveValue('10');
    await expect(page.getByLabel('Right Arm armor points')).toHaveValue('2');
    await expect(page.getByLabel('Left Arm armor points')).toHaveValue('2');
    await expect(page.getByLabel('Legs armor points')).toHaveValue('6');
    await expect(page.getByLabel('Main Gun armor points')).toHaveValue('3');
    await noOverflow(page);
  });

  // MegaMek 48fcb2f64 ArmorType.java:1375-1420. The armor tab
  // shows whole kilograms for both EDP and standard ProtoMech armor.
  for (const variant of [
    { model: '', points: 32, mass: '2,400 kg', standardMass: '1,600 kg' },
    { model: 'B', points: 28, mass: '2,100 kg', standardMass: '1,400 kg' },
  ]) {
    test(`ProtoMech EDP armor: ${variant.model || 'base'} edit, save, reload and reopen @customizer`, async ({
      page,
      request,
    }, info) => {
      let savedId: string | undefined;
      try {
        await page.goto('/customizer');
        await library(page, 'Basilisk ProtoMech (Quad)', variant.model);
        await section(page, 'Armor');
        const type = page.getByLabel('Armor type', { exact: true });
        const weight = page.getByTestId('protomech-armor-weight');
        await expect(type).toHaveValue('18');
        await expect(page.getByTestId('protomech-armor-total-used')).toHaveText(
          String(variant.points),
        );
        await expect(weight).toHaveText(variant.mass);
        await type.selectOption('42');
        await expect(weight).toHaveText(variant.standardMass);
        await type.selectOption('18');
        await expect(weight).toHaveText(variant.mass);
        await page
          .getByRole('button', { name: 'Save active unit to library' })
          .click();
        const save = page.getByRole('dialog', {
          name: 'Save Unit',
          exact: true,
        });
        const chassis = `Flow EDP ${variant.model || 'base'} ${uniqueTag(info)}`;
        await save.getByLabel('Chassis Name').fill(chassis);
        await save.getByLabel('Variant Designation').fill('Saved Armor');
        const posted = page.waitForResponse(
          (r) =>
            r.url().endsWith('/api/units/custom') &&
            r.request().method() === 'POST',
        );
        await save.getByRole('button', { name: 'Save', exact: true }).click();
        const response = await posted;
        expect(response.ok()).toBe(true);
        savedId = (await response.json()).data.id;
        expect(savedId).toBeTruthy();
        await page.reload();
        await section(page, 'Armor');
        await expect(type).toHaveValue('18');
        await expect(weight).toHaveText(variant.mass);
        await page
          .getByRole('button', {
            name: `Close ${chassis} Saved Armor`,
            exact: true,
          })
          .click();
        await library(page, chassis, 'Saved Armor', { savedId });
        await section(page, 'Armor');
        await expect(type).toHaveValue('18');
        await expect(weight).toHaveText(variant.mass);
        await expect(page.getByTestId('protomech-armor-total-used')).toHaveText(
          String(variant.points),
        );
        await noOverflow(page);
      } finally {
        if (savedId) await request.delete(`/api/units/custom/${savedId}`);
      }
    });
  }

  test('ProtoMech Main Gun: remove the weapon, save, reload and reopen @customizer', async ({
    page,
    request,
  }, info) => {
    // Row 4.1 item a-2: the Main Gun tab reads the real mount, edits it, and the
    // edit survives the browser draft and the saved library copy.
    let savedId: string | undefined;
    try {
      await page.goto('/customizer');
      await library(page, 'Centaur', '');
      await section(page, 'Main Gun');
      const slots = page.getByTestId('protomech-main-gun-slots');
      await expect(page.getByLabel('Main Gun mount')).toBeChecked();
      await expect(slots).toHaveText('1 / 1');
      await expect(
        page.getByTestId('protomech-main-gun-contents'),
      ).toContainText('ER Micro Laser (Clan)');
      await page
        .getByRole('button', {
          name: 'Remove ER Micro Laser (Clan) from Main Gun',
        })
        .click();
      await expect(slots).toHaveText('0 / 1');
      await expect(page.getByTestId('protomech-main-gun-empty')).toBeVisible();

      await page
        .getByRole('button', { name: 'Save active unit to library' })
        .click();
      const save = page.getByRole('dialog', { name: 'Save Unit', exact: true });
      const chassis = `Flow Centaur Main Gun ${uniqueTag(info)}`;
      await save.getByLabel('Chassis Name').fill(chassis);
      await save.getByLabel('Variant Designation').fill('Saved Gun');
      const posted = page.waitForResponse(
        (r) =>
          r.url().endsWith('/api/units/custom') &&
          r.request().method() === 'POST',
      );
      await save.getByRole('button', { name: 'Save', exact: true }).click();
      const response = await posted;
      expect(response.ok()).toBe(true);
      savedId = (await response.json()).data.id;
      expect(savedId).toBeTruthy();

      await page.reload();
      await section(page, 'Main Gun');
      await expect(slots).toHaveText('0 / 1');

      // Close the draft so the library must fetch the saved server copy.
      await page
        .getByRole('button', {
          name: `Close ${chassis} Saved Gun`,
          exact: true,
        })
        .click();
      await library(page, chassis, 'Saved Gun', { savedId });
      await section(page, 'Main Gun');
      await expect(page.getByLabel('Main Gun mount')).toBeChecked();
      await expect(slots).toHaveText('0 / 1');
      await expect(page.getByTestId('protomech-main-gun-empty')).toBeVisible();
      await noOverflow(page);
    } finally {
      if (savedId) await request.delete(`/api/units/custom/${savedId}`);
    }
  });

  test('ProtoMech Equipment: add a weapon, place it, save, reload and reopen @customizer', async ({
    page,
    request,
  }, info) => {
    // Row 4.1 item b: the Equipment tab offers only what MegaMekLab's
    // ProtoMekUtil.isProtoMekEquipment accepts, places a mount in an arm, and the
    // placement survives the browser draft and the saved library copy. There is no
    // Glider tab (PMMainUI has none; glider is the Structure tab's chassis choice).
    let savedId: string | undefined;
    try {
      await page.goto('/customizer');
      await library(page, 'Centaur', '');
      await section(page, 'Equipment');
      const mounted = page.getByTestId('protomech-equipment-mounted');
      await page.getByLabel('Search equipment').fill('Heavy Flamer');
      // The catalog has an Inner Sphere and a Clan ProtoMech Heavy Flamer, so
      // their names carry the technology; either is a legal pick.
      const addFlamer = page
        .getByRole('button', { name: /^Add Heavy Flamer, / })
        .first();
      await expect(addFlamer).toBeVisible();
      await addFlamer.click();
      const location = mounted.getByLabel(/^Location of Heavy Flamer, /);
      await expect(location).toHaveValue('Torso');
      await location.selectOption('Right Arm');
      await expect(location).toHaveValue('Right Arm');
      // A weapon the pin excludes from ProtoMechs is not offered. The pin removes F_PROTO_WEAPON from the Bombast Laser (ISBombastLaser.java:94).
      await page.getByLabel('Search equipment').fill('Bombast Laser');
      await expect(
        page.getByRole('button', { name: 'Add Bombast Laser', exact: true }),
      ).toHaveCount(0);

      await page
        .getByRole('button', { name: 'Save active unit to library' })
        .click();
      const save = page.getByRole('dialog', { name: 'Save Unit', exact: true });
      const chassis = `Flow Centaur Equipment ${uniqueTag(info)}`;
      await save.getByLabel('Chassis Name').fill(chassis);
      await save.getByLabel('Variant Designation').fill('Saved Arm');
      const posted = page.waitForResponse(
        (r) =>
          r.url().endsWith('/api/units/custom') &&
          r.request().method() === 'POST',
      );
      await save.getByRole('button', { name: 'Save', exact: true }).click();
      const response = await posted;
      expect(response.ok()).toBe(true);
      savedId = (await response.json()).data.id;
      expect(savedId).toBeTruthy();

      await page.reload();
      await section(page, 'Equipment');
      await expect(
        page
          .getByTestId('protomech-equipment-mounted')
          .getByLabel(/^Location of Heavy Flamer, /),
      ).toHaveValue('Right Arm');

      // Close the draft so the library must fetch the saved server copy.
      await page
        .getByRole('button', {
          name: `Close ${chassis} Saved Arm`,
          exact: true,
        })
        .click();
      await library(page, chassis, 'Saved Arm', { savedId });
      await section(page, 'Equipment');
      await expect(
        page
          .getByTestId('protomech-equipment-mounted')
          .getByLabel(/^Location of Heavy Flamer, /),
      ).toHaveValue('Right Arm');
      await noOverflow(page);
    } finally {
      if (savedId) await request.delete(`/api/units/custom/${savedId}`);
    }
  });

  test('ProtoMech Structure: an ultraheavy keeps its jump through edit, save, reload and reopen @customizer', async ({
    page,
    request,
  }, info) => {
    // Row 4.1 item b3b: MegaMekLab locks only a glider's jump spinner
    // (MovementView.java:265-268), and its walk and jump limits are the motive minimum,
    // the engine and TestProtoMek.maxJumpMP, not weight-class caps. Sprite Ultraheavy 3
    // (walk 3, five Extended Jump Jets) jumps 5; the editor must show it, accept an edit
    // up to its limit, and keep it through the saved library copy.
    let savedId: string | undefined;
    try {
      await page.goto('/customizer');
      await library(page, 'Sprite Ultraheavy ProtoMech', '3');
      await section(page, 'Structure');
      const jump = page.getByLabel('Jump MP', { exact: true });
      await expect(jump).toBeEnabled();
      await expect(jump).toHaveValue('5');
      await expect(page.getByText('Light / Medium only')).toHaveCount(0);
      await expect(page.getByText('Light Only')).toHaveCount(0);
      await jump.fill('3');
      await expect(jump).toHaveValue('3');

      await page
        .getByRole('button', { name: 'Save active unit to library' })
        .click();
      const save = page.getByRole('dialog', { name: 'Save Unit', exact: true });
      const chassis = `Flow Sprite UH ${uniqueTag(info)}`;
      await save.getByLabel('Chassis Name').fill(chassis);
      await save.getByLabel('Variant Designation').fill('Saved Jump');
      const posted = page.waitForResponse(
        (r) =>
          r.url().endsWith('/api/units/custom') &&
          r.request().method() === 'POST',
      );
      await save.getByRole('button', { name: 'Save', exact: true }).click();
      const response = await posted;
      expect(response.ok()).toBe(true);
      savedId = (await response.json()).data.id;
      expect(savedId).toBeTruthy();

      await page.reload();
      await section(page, 'Structure');
      await expect(page.getByLabel('Jump MP', { exact: true })).toHaveValue(
        '3',
      );

      // Close the draft so the library must fetch the saved server copy.
      await page
        .getByRole('button', {
          name: `Close ${chassis} Saved Jump`,
          exact: true,
        })
        .click();
      await library(page, chassis, 'Saved Jump', { savedId });
      await section(page, 'Structure');
      const reopened = page.getByLabel('Jump MP', { exact: true });
      await expect(reopened).toBeEnabled();
      await expect(reopened).toHaveValue('3');
      await noOverflow(page);
    } finally {
      if (savedId) await request.delete(`/api/units/custom/${savedId}`);
    }
  });

  test('ProtoMech Structure: a 13 t quad keeps its motive and tonnage through re-select, edit, save, reload and reopen @customizer', async ({
    page,
    request,
  }, info) => {
    // Row 4.1 item b3d: ultraheavy is a mass above 9 t, not a chassis
    // (PMChassisView.java:205-207), and the tonnage spinner is 2-15 t for every motive
    // (PMChassisView.java:79). Boggart Ultraheavy 2 is a 13 t quad: re-selecting Quad
    // must not clamp it to 9 t, and the saved library copy must reopen as a quad.
    let savedId: string | undefined;
    const tonnage = (page: Page) =>
      page.locator('div:has(> label:text-is("Tonnage")) select');
    try {
      await page.goto('/customizer');
      await library(page, 'Boggart Ultraheavy ProtoMech', '2');
      await section(page, 'Structure');
      await expect(page.getByRole('radio', { name: 'Quad' })).toBeChecked();
      await expect(
        page.getByRole('group', { name: 'Chassis Type' }).getByRole('radio'),
      ).toHaveCount(3);
      await expect(tonnage(page)).toHaveValue('13');
      await expect(
        page.locator('div:has(> div:text-is("Weight Class"))'),
      ).toContainText('Ultraheavy');

      await page.getByRole('radio', { name: 'Quad' }).click();
      await expect(tonnage(page)).toHaveValue('13');
      await tonnage(page).selectOption('12');
      await expect(tonnage(page)).toHaveValue('12');

      await page
        .getByRole('button', { name: 'Save active unit to library' })
        .click();
      const save = page.getByRole('dialog', { name: 'Save Unit', exact: true });
      const chassis = `Flow Boggart UH ${uniqueTag(info)}`;
      await save.getByLabel('Chassis Name').fill(chassis);
      await save.getByLabel('Variant Designation').fill('Saved Mass');
      const posted = page.waitForResponse(
        (r) =>
          r.url().endsWith('/api/units/custom') &&
          r.request().method() === 'POST',
      );
      await save.getByRole('button', { name: 'Save', exact: true }).click();
      const response = await posted;
      expect(response.ok()).toBe(true);
      savedId = (await response.json()).data.id;
      expect(savedId).toBeTruthy();

      await page.reload();
      await section(page, 'Structure');
      await expect(page.getByRole('radio', { name: 'Quad' })).toBeChecked();
      await expect(tonnage(page)).toHaveValue('12');

      // Close the draft so the library must fetch the saved server copy.
      await page
        .getByRole('button', {
          name: `Close ${chassis} Saved Mass`,
          exact: true,
        })
        .click();
      await library(page, chassis, 'Saved Mass', { savedId });
      await section(page, 'Structure');
      await expect(page.getByRole('radio', { name: 'Quad' })).toBeChecked();
      await expect(tonnage(page)).toHaveValue('12');
      await noOverflow(page);
    } finally {
      if (savedId) await request.delete(`/api/units/custom/${savedId}`);
    }
  });

  for (const viewport of viewports) {
    test.describe(`library loading ${viewport.width}`, () => {
      test.use({ viewport });
      test('library shows its loading state while the real request is pending @customizer', async ({
        page,
      }, info) => {
        // Delay transport only: neither replace the response nor fabricate unit data.
        let release!: () => void;
        const gate = new Promise<void>((resolve) => {
          release = resolve;
        });
        await page.route('**/api/units/custom', async (route) => {
          await gate;
          await route.continue();
        });
        try {
          await page.goto('/customizer');
          await page
            .getByRole('button', { name: 'Load from Library', exact: true })
            .click();
          await expect(
            page.getByText('Loading units...', { exact: true }),
          ).toBeVisible();
          await page.screenshot({
            path: info.outputPath(`loading-${viewport.width}.png`),
            animations: 'disabled',
          });
        } finally {
          release();
        }
        await expect(
          page.getByText('Loading units...', { exact: true }),
        ).toBeHidden({
          timeout: 60_000,
        });
      });
    });
  }
});
