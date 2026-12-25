import { expect, test } from '@playwright/test';

import { TechBase } from '../packages/engine/src/types/enums/TechBase';
import {
  AerospaceMotionType,
  GroundMotionType,
} from '../packages/engine/src/types/unit/BaseUnitInterfaces';
import {
  MechConfiguration,
  UnitType,
} from '../packages/engine/src/types/unit/BattleMechInterfaces';
import { createDefaultAerospaceState } from '../packages/engine/src/unit-editor/aerospaceState';
import { createDefaultBattleArmorState } from '../packages/engine/src/unit-editor/battleArmorState';
import { createDefaultInfantryState } from '../packages/engine/src/unit-editor/infantryState';
import { createDefaultProtoMechState } from '../packages/engine/src/unit-editor/protoMechState';
import { createDefaultUnitState } from '../packages/engine/src/unit-editor/unitState';
import { createDefaultVehicleState } from '../packages/engine/src/unit-editor/vehicleState';

test.use({ serviceWorkers: 'block' });
test.setTimeout(120_000);
const id = '194fa6de-4dd7-44d8-8ff0-46a429ee3f1f';
const options = {
  id,
  name: 'Loading proof',
  tonnage: 50,
  techBase: TechBase.INNER_SPHERE,
};
const cases = [
  ...Object.values(MechConfiguration).map((configuration) => ({
    name: configuration,
    type: UnitType.BATTLEMECH,
    key: 'unit',
    state: { ...createDefaultUnitState(options), configuration },
    diagram: 'armor-diagram',
    shell: 'customizer-workbench',
  })),
  ...(
    [
      ['tank', UnitType.VEHICLE, GroundMotionType.TRACKED, false],
      ['VTOL', UnitType.VTOL, GroundMotionType.VTOL, false],
      ['naval', UnitType.VEHICLE, GroundMotionType.NAVAL, false],
      ['superheavy', UnitType.VEHICLE, GroundMotionType.TRACKED, true],
      ['support', UnitType.SUPPORT_VEHICLE, GroundMotionType.TRACKED, false],
    ] satisfies [string, UnitType, GroundMotionType, boolean][]
  ).map(([name, type, motionType, isSuperheavy]) => ({
    name,
    type,
    key: 'vehicle',
    state: {
      ...createDefaultVehicleState(options),
      unitType: type,
      motionType,
      isSuperheavy,
    },
    diagram: 'vehicle-armor-diagram',
    shell: 'vehicle-customizer',
  })),
  ...[false, AerospaceMotionType.AERODYNE, AerospaceMotionType.SPHEROID].map(
    (motion) => ({
      name: motion ? `small craft ${motion}` : 'fighter',
      type: motion ? UnitType.SMALL_CRAFT : UnitType.AEROSPACE,
      key: 'aerospace',
      state: {
        ...createDefaultAerospaceState({
          ...options,
          isSmallCraft: Boolean(motion),
        }),
        motionType: motion || AerospaceMotionType.AERODYNE,
      },
      diagram: 'aerospace-armor-diagram',
      shell: 'aerospace-customizer',
    }),
  ),
  {
    name: 'battle armor',
    type: UnitType.BATTLE_ARMOR,
    key: 'battlearmor',
    state: createDefaultBattleArmorState(options),
    diagram: 'battlearmor-pip-grid',
    shell: 'battlearmor-customizer',
  },
  {
    name: 'infantry',
    type: UnitType.INFANTRY,
    key: 'infantry',
    state: createDefaultInfantryState(options),
    diagram: 'infantry-platoon-counter',
    shell: 'infantry-customizer',
  },
  {
    name: 'ProtoMech',
    type: UnitType.PROTOMECH,
    key: 'protomech',
    state: createDefaultProtoMechState({ ...options, tonnage: 5 }),
    diagram: 'protomech-armor-diagram',
    shell: 'protomech-customizer',
  },
];

// A draft kept in the browser needs no unit file: its editor opens from the
// stored state and the app's own equipment lists.
for (const width of [390, 1440]) {
  test(`a stored draft of every type opens its own editor at ${width}px @customizer`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const drafts = cases.map((unit, index) => ({
      ...unit,
      id: `194fa6de-4dd7-44d8-8ff0-46a429ee${String(index).padStart(4, '0')}`,
    }));
    await page.addInitScript(
      ({ tabs, entries }) => {
        Reflect.deleteProperty(Navigator.prototype, 'serviceWorker');
        localStorage.setItem(
          'megamek-tab-manager',
          JSON.stringify({
            state: { tabs, activeTabId: tabs[0].id },
            version: 0,
          }),
        );
        for (const [key, state] of entries)
          localStorage.setItem(
            key,
            JSON.stringify({ state: JSON.parse(state), version: 0 }),
          );
      },
      {
        tabs: drafts.map((unit) => ({
          ...options,
          id: unit.id,
          name: unit.name,
          unitType: unit.type,
        })),
        entries: drafts.map((unit) => [
          `megamek-${unit.key}-${unit.id}`,
          JSON.stringify({ ...unit.state, id: unit.id }),
        ]),
      },
    );
    for (const unit of drafts)
      await test.step(unit.name, async () => {
        await page.goto(`/customizer/${unit.id}/armor`);
        const shell = page.getByTestId(unit.shell);
        await expect(shell).toBeVisible();
        const diagram = shell.getByTestId(unit.diagram).first();
        await expect(diagram).toBeVisible();
        if (unit.type === UnitType.SMALL_CRAFT) {
          await expect(diagram).toContainText('Left Side');
          await expect(diagram).not.toContainText('Left Wing');
        }
        expect(
          await shell.evaluate((node) => node.scrollWidth <= node.clientWidth),
        ).toBe(true);
      });
  });
}

// After a reload, a capital ship's view is read from the library again. This
// is the loading outline that still waits for a request.
test('a capital ship shows its read-only outline while its file is on the way @customizer', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await page.addInitScript(() =>
    Reflect.deleteProperty(Navigator.prototype, 'serviceWorker'),
  );
  await page.goto('/customizer');
  await page
    .getByRole('button', { name: 'Load from Library', exact: true })
    .click();
  const dialog = page.getByRole('dialog', { name: 'Add Unit', exact: true });
  await dialog
    .getByPlaceholder('Search by chassis or variant...')
    .fill('Crucible Station');
  await dialog
    .getByRole('row')
    .filter({
      has: page.getByRole('cell', { name: 'Crucible Station', exact: true }),
    })
    .dblclick();
  await expect(page.getByTestId('capital-ship-customizer')).toBeVisible();

  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const isStation = (url: URL) =>
    decodeURIComponent(url.pathname).endsWith('/Crucible Station.json');
  await page.route(isStation, async (route) => {
    await gate;
    await route.continue();
  });
  await page.reload();
  const outline = page.getByTestId('customizer-loading-skeleton');
  await expect(outline).toHaveAttribute('data-family', UnitType.SPACE_STATION);
  await expect(outline).toContainText('Read-Only');
  await expect(outline.locator('input, select, textarea')).toHaveCount(0);
  expect(
    await outline.evaluate((node) => node.scrollWidth <= node.clientWidth),
  ).toBe(true);

  release();
  await expect(page.getByTestId('capital-ship-customizer')).toBeVisible();
  await expect(outline).toBeHidden();
});

// Two tabs of one family share a shell component; the editor is keyed per tab,
// so the second unit must not inherit the first unit's sub-tab.
test.describe('same-family tab switch', () => {
  test.use({ viewport: { width: 1440, height: 900 } });
  const secondId = '6b0f7d1e-2c3a-4e5f-9a8b-7c6d5e4f3a21';
  const second = { ...options, id: secondId, name: 'Second unit' };
  const pairs = [
    {
      name: 'vehicle on Armor -> second vehicle',
      key: 'vehicle',
      shell: 'vehicle-customizer',
      subTab: 'Armor',
      first: {
        type: UnitType.VEHICLE,
        state: createDefaultVehicleState(options),
      },
      next: {
        type: UnitType.VEHICLE,
        state: createDefaultVehicleState(second),
      },
    },
    {
      name: 'fighter on Bombs -> conventional fighter',
      key: 'aerospace',
      shell: 'aerospace-customizer',
      subTab: 'Bombs',
      first: {
        type: UnitType.AEROSPACE,
        state: createDefaultAerospaceState(options),
      },
      next: {
        type: UnitType.CONVENTIONAL_FIGHTER,
        state: createDefaultAerospaceState({ ...second, isConventional: true }),
      },
    },
  ];
  for (const pair of pairs) {
    test(`${pair.name} opens on Structure @customizer`, async ({ page }) => {
      await page.addInitScript(
        ({ tabs, entries }) => {
          Reflect.deleteProperty(Navigator.prototype, 'serviceWorker');
          localStorage.setItem(
            'megamek-tab-manager',
            JSON.stringify({
              state: { tabs, activeTabId: tabs[0].id },
              version: 0,
            }),
          );
          for (const [key, state] of entries)
            localStorage.setItem(
              key,
              JSON.stringify({ state: JSON.parse(state), version: 0 }),
            );
        },
        {
          tabs: [
            { ...options, unitType: pair.first.type },
            { ...second, unitType: pair.next.type },
          ],
          entries: [
            [`megamek-${pair.key}-${id}`, JSON.stringify(pair.first.state)],
            [
              `megamek-${pair.key}-${secondId}`,
              JSON.stringify(pair.next.state),
            ],
          ],
        },
      );
      await page.goto(`/customizer/${id}/structure`);
      const shell = page.getByTestId(pair.shell);
      await expect(shell).toBeVisible();
      const subTabs = shell.getByRole('tablist', {
        name: 'Unit configuration tabs',
      });
      await subTabs
        .getByRole('tab', { name: pair.subTab, exact: true })
        .click();
      await expect(
        subTabs.getByRole('tab', { name: pair.subTab, exact: true }),
      ).toHaveAttribute('aria-selected', 'true');

      const units = page.getByRole('tablist', { name: 'Open units' });
      await units.getByRole('tab', { name: 'Second unit' }).click();
      await expect(
        units.getByRole('tab', { name: 'Second unit' }),
      ).toHaveAttribute('aria-selected', 'true');

      const selected = subTabs.getByRole('tab', { selected: true });
      await expect(selected).toHaveCount(1);
      await expect(selected).toHaveAccessibleName('Structure');
    });
  }
});
