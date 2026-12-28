/**
 * A 'Mech with a partial wing jumps further than it has jump jets: by 2 up to
 * 55 tons and by 1 above (MegaMek 48fcb2f64 Mek.java:1854-1862). The editor
 * shows the jets and the total; a save keeps the file's convention.
 */
import { act, render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import React from 'react';

import { quickSheetVitals } from '@/components/customizer/preview/quickSheetFacts';
import { buildPreviewUnitConfig } from '@/components/customizer/tabs/PreviewTab.builders';
import { StructureTab } from '@/components/customizer/tabs/StructureTab';
import { UnitEditorWithRouting } from '@/components/customizer/UnitEditorWithRouting';
import { ToastProvider } from '@/components/shared/Toast';
import { catalogBattle } from '@/engine/__tests__/catalogBattle';
import { initializeEquipment } from '@/services/printing/__tests__/catalogRecordSheets.helpers';
import { RecordSheetService } from '@/services/printing/RecordSheetService';
import { parseUnit } from '@/services/units/unitLoaderService/unitContractAdapter';
import { unitLoaderService } from '@/services/units/unitLoaderService/unitLoader';
import { createUnitStore, UnitStoreContext } from '@/stores/unit/useUnitStore';
import { Era } from '@/types/temporal/Era';
import { JumpJetType } from '@/utils/construction/movementCalculations';
import { serializeCustomUnitState } from '@/utils/serialization/CustomUnitSerializer';

beforeAll(initializeEquipment);

const GYRFALCON = '6-dark-age/experimental/Gyrfalcon 2';
const JACKALOPE = "6-dark-age/experimental/Jackalope JLP-KW 'Wolpertinger'";
const JADE_HAWK = '6-dark-age/experimental/Jade Hawk JHK-03';

const stock = (file: string) =>
  JSON.parse(
    readFileSync(`public/data/units/battlemechs/${file}.json`, 'utf8'),
  );

const open = (definition: unknown) =>
  createUnitStore(
    unitLoaderService.mapToUnitState(parseUnit(definition), false),
  );

type Store = ReturnType<typeof open>;

const sheetJump = (store: Store): number =>
  buildPreviewUnitConfig(store.getState(), 1, 2, undefined).movement.jumpMP;

const quickSheetJump = (store: Store): string | number | undefined =>
  quickSheetVitals(
    new RecordSheetService().extractData(
      buildPreviewUnitConfig(store.getState(), 1, 2, undefined),
    ),
  ).find(([label]) => label === 'Jump')?.[1];

const savedJump = (store: Store): number | undefined =>
  serializeCustomUnitState(store.getState(), {
    id: 'winged',
    chassis: 'Winged',
    variant: 'Saved',
    era: Era.DARK_AGE,
  }).movement.jump;

async function show(store: Store, tab: React.ReactElement): Promise<void> {
  await act(async () => {
    render(
      <ToastProvider>
        <UnitStoreContext.Provider value={store}>
          {tab}
        </UnitStoreContext.Provider>
      </ToastProvider>,
    );
  });
}

it('shows the jets and the total jump in the status figures', async () => {
  const store = open(stock(GYRFALCON));
  await show(
    store,
    <UnitEditorWithRouting activeTabId="overview" onTabChange={() => {}} />,
  );

  for (const figure of screen.getAllByTestId('unit-info-stat-jump'))
    expect(figure).toHaveTextContent(/^7 \(5 Jets\)$/);
});

it('shows the total beside the jet control of the structure tab', async () => {
  const store = open(stock(GYRFALCON));
  await show(store, <StructureTab />);

  expect(screen.getByRole('spinbutton', { name: 'Jump Jets' })).toHaveValue(5);
  expect(screen.getByTitle('Final Jump MP')).toHaveTextContent('7');
  expect(screen.getByText(/Partial Wing: \+2 MP/)).toBeInTheDocument();
});

it('prints the total on the sheet, also after a jet is taken off', () => {
  const store = open(stock(JACKALOPE));
  expect(sheetJump(store)).toBe(7);

  act(() => store.getState().setJumpMP(4));
  expect(sheetJump(store)).toBe(6);
  expect(savedJump(store)).toBe(4);
});

it('prints the total of a file that states its jets', () => {
  const store = open(stock(GYRFALCON));
  expect(sheetJump(store)).toBe(7);
  // The file's own number is saved again.
  expect(savedJump(store)).toBe(5);
});

it('names the jets beside the total on the quick sheet', () => {
  expect(quickSheetJump(open(stock(GYRFALCON)))).toBe('7 (5 Jets)');
});

it('names one jet as one jet', () => {
  const store = open(stock(GYRFALCON));
  act(() => store.getState().setJumpMP(1));
  expect(quickSheetJump(store)).toBe('3 (1 Jet)');
});

// MegaMek 48fcb2f64 Mek.java:1890-1912: the wing lifts boosters too. They are
// no jets, so only the total is named.
it('adds the wing to mechanical jump boosters, as a battle does', () => {
  const store = open(stock(GYRFALCON));
  act(() => {
    store.getState().setJumpJetType(JumpJetType.MECHANICAL);
    store.getState().setJumpMP(4);
  });
  expect(sheetJump(store)).toBe(6);
  expect(quickSheetJump(store)).toBe(6);

  const saved = serializeCustomUnitState(store.getState(), {
    id: 'winged',
    chassis: 'Winged',
    variant: 'Boosted',
    era: Era.DARK_AGE,
  });
  const battle = catalogBattle(saved as never, 10);
  expect(battle.session.getMovementCapability('attacker')?.jumpMP).toBe(6);
});

it('counts a changed jet type as a change', () => {
  const store = open(stock(JACKALOPE));
  expect(savedJump(store)).toBe(7);

  act(() => store.getState().setJumpJetType(JumpJetType.STANDARD));
  expect(savedJump(store)).toBe(5);
  expect(sheetJump(store)).toBe(7);
});

it('keeps the stated jump of a winged FrankenMek on an unchanged save', () => {
  // A 75-ton center torso over 35-ton legs: four leg jets lift 2 MP, and the
  // wing adds 1.
  const hawk = stock(JADE_HAWK);
  const empty = (slots: readonly string[]) =>
    slots.map((slot) => (slot === 'Jump Jet' ? '-Empty-' : slot));
  const leg = (slots: readonly string[]) => [
    ...slots.slice(0, 4),
    'Jump Jet',
    'Jump Jet',
  ];
  const torsos = Object.fromEntries(
    [
      'HEAD',
      'CENTER_TORSO',
      'LEFT_TORSO',
      'RIGHT_TORSO',
      'LEFT_ARM',
      'RIGHT_ARM',
    ].map((location) => [location, 75]),
  );
  const store = open({
    ...hawk,
    structure: {
      ...hawk.structure,
      locationTonnage: { ...torsos, LEFT_LEG: 35, RIGHT_LEG: 35 },
    },
    criticalSlots: {
      ...hawk.criticalSlots,
      CENTER_TORSO: empty(hawk.criticalSlots.CENTER_TORSO),
      LEFT_TORSO: empty(hawk.criticalSlots.LEFT_TORSO),
      RIGHT_TORSO: empty(hawk.criticalSlots.RIGHT_TORSO),
      LEFT_LEG: leg(hawk.criticalSlots.LEFT_LEG),
      RIGHT_LEG: leg(hawk.criticalSlots.RIGHT_LEG),
    },
    movement: { ...hawk.movement, jump: 3 },
  });

  expect(store.getState().jumpMP).toBe(4);
  expect(sheetJump(store)).toBe(3);
  // The status bar names these jets, so the quick sheet does too.
  expect(quickSheetJump(store)).toBe('3 (4 Jets)');
  expect(savedJump(store)).toBe(3);
});
