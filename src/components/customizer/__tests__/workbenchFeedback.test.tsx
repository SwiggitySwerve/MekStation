/**
 * @spec openspec/specs/unit-info-banner/spec.md
 * @spec openspec/specs/record-sheet-export/spec.md
 */
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';

import { ToastProvider } from '@/components/shared/Toast';
import { validateUnit } from '@/services/validation/UnitValidationOrchestrator';
import { createDefaultUnitState } from '@/stores/unitState';
import { createUnitStore, UnitStoreContext } from '@/stores/useUnitStore';
import { TechBase } from '@/types/enums/TechBase';

import { UnitEditorWithRouting } from '../UnitEditorWithRouting';

jest.mock('@/services/validation/UnitValidationOrchestrator', () => {
  const actual = jest.requireActual<
    typeof import('@/services/validation/UnitValidationOrchestrator')
  >('@/services/validation/UnitValidationOrchestrator');
  return { ...actual, validateUnit: jest.fn(actual.validateUnit) };
});
jest.mock('@/hooks/useEquipmentRegistry', () => ({
  useEquipmentRegistry: () => ({ isReady: false }),
}));
jest.mock('../campaign/CampaignRefitCommandBar', () => ({
  CampaignRefitCommandBar: () => null,
}));
jest.mock('../equipment/ResponsiveLoadoutTray', () => ({
  ResponsiveLoadoutTray: () => null,
}));
jest.mock('../preview/RecordSheetCanvasPreview', () => ({
  RecordSheetCanvasPreview: () => <canvas />,
  useRecordSheetCanvasRenderer: () => ({ current: null }),
  useRecordSheetToolbarActions: (_input: unknown, paperSize: string) => ({
    paperSize,
  }),
}));

function openEditor() {
  const store = createUnitStore(
    createDefaultUnitState({
      id: 'feedback',
      name: 'Feedback',
      tonnage: 50,
      techBase: TechBase.INNER_SPHERE,
    }),
  );
  const onNavigate = jest.fn();
  function editor(
    tab: React.ComponentProps<typeof UnitEditorWithRouting>['activeTabId'],
  ) {
    return (
      <ToastProvider>
        <UnitStoreContext.Provider value={store}>
          <UnitEditorWithRouting activeTabId={tab} onTabChange={onNavigate} />
        </UnitStoreContext.Provider>
      </ToastProvider>
    );
  }
  const { rerender } = render(editor('overview'));
  return {
    store,
    onNavigate,
    switchTo: (tab: Parameters<typeof editor>[0]) => rerender(editor(tab)),
  };
}

beforeEach(() => jest.mocked(validateUnit).mockClear());

it('validates one design once as the user moves between workbench sections', () => {
  const { switchTo } = openEditor();
  for (const tab of [
    'overview',
    'armor',
    'equipment',
    'preview',
    'overview',
  ] as const) {
    switchTo(tab);
    expect(screen.getByRole('tabpanel')).toHaveAttribute(
      'id',
      'tabpanel-' + tab,
    );
    expect(validateUnit).toHaveBeenCalledTimes(1);
  }
});

it('presents the latest edit and its fix through a single keyboard-accessible review', async () => {
  const user = userEvent.setup();
  const { switchTo, store, onNavigate } = openEditor();
  switchTo('preview');
  act(() => store.setState({ armorTonnage: 55 }));
  expect(
    screen.getByRole('group', { name: 'Unit validation' }),
  ).toHaveAttribute('aria-busy', 'false');
  const review = screen.getByRole('button', {
    name: /Review issues.*Overweight by/i,
  });
  expect(screen.getByRole('tabpanel')).not.toHaveTextContent(
    /validation issues/i,
  );
  review.focus();
  await user.keyboard('{Enter}');
  const panel = screen.getByRole('dialog', { name: /Build Status.*Not Legal/ });
  const heading = within(panel).getByRole('heading', { name: /Overweight by/ });
  expect(review).toHaveTextContent(
    heading.textContent!.replace(/^Critical error: |^Error: /, ''),
  );
  expect(panel).toHaveTextContent('Remove equipment or armor.');
  const fix = within(panel).getByRole('button', { name: 'Go to Equipment' });
  expect(fix).toHaveFocus();
  await user.keyboard('{Escape}');
  expect(review).toHaveFocus();
  await user.keyboard('{Enter}{Enter}');
  expect(onNavigate).toHaveBeenCalledWith('equipment');
});
