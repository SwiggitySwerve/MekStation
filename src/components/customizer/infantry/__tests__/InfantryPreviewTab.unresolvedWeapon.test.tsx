/**
 * An infantry design whose weapon cannot be resolved (a vault bundle from
 * another version, a hand edit) keeps the whole editor usable: the status bar
 * shows BV as unavailable with the named cause, and Preview, Print and
 * Download PDF still produce a sheet with BV unavailable, the bad weapon named
 * and no damage numbers for it.
 */

jest.mock('jspdf', () => ({
  jsPDF: jest.fn().mockImplementation(() => ({
    addImage: jest.fn(),
    save: jest.fn(),
  })),
}));

import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';

import type { RecordSheetPrintableData } from '@/services/printing/recordsheet/dispatchTarget';
import type { IInfantryRecordSheetData } from '@/types/printing';

import { CustomizerConfirmationProvider } from '@/components/customizer/dialogs/CustomizerConfirmationProvider';
import { getRecordSheetService } from '@/services/printing/RecordSheetService';
import { bindInfantry } from '@/services/printing/svgRecordSheetRenderer/infantry/bindings';
import {
  computeInfantryStateBV,
  createDefaultInfantryState,
  type InfantryState,
} from '@/stores/infantryState';
import { createInfantryStore } from '@/stores/useInfantryStore';

import { InfantryCustomizer } from '../InfantryCustomizer';

const UNRESOLVED =
  "Infantry weapon 'no-such-weapon' / 'Phaser' is not an editor or catalog infantry weapon";

/** An imported design: its stale BV came with it, its weapon resolves nowhere. */
function importedState(): InfantryState {
  const valid = createDefaultInfantryState({ chassis: 'Imported Platoon' });
  return {
    ...valid,
    bvBreakdown: computeInfantryStateBV(valid),
    primaryWeapon: 'Phaser',
    primaryWeaponId: 'no-such-weapon',
  };
}

function infantrySheet(
  data: RecordSheetPrintableData,
): IInfantryRecordSheetData {
  if (data.unitType !== 'infantry') throw new Error('Expected infantry data');
  return data;
}

function expectMarkedSheet(data: RecordSheetPrintableData): void {
  const sheet = infantrySheet(data);
  expect(sheet.header.battleValue).toBeUndefined();
  expect(sheet.primaryWeapon).toEqual({
    name: 'Phaser',
    damage: '-',
    unresolved: UNRESOLVED,
  });
  const { texts } = bindInfantry(sheet);
  expect(texts.bv).toBe('unavailable');
  for (let slot = 1; slot <= 30; slot++)
    expect(texts[`damage_${slot}`]).toBe('-');
}

describe('Infantry editor with an unresolvable weapon', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('keeps the editor and renders, prints and exports the marked sheet', async () => {
    const user = userEvent.setup();
    const service = getRecordSheetService();
    const renderPreview = jest
      .spyOn(service, 'renderPreview')
      .mockResolvedValue(undefined);
    const printRecordSheet = jest
      .spyOn(service, 'printRecordSheet')
      .mockResolvedValue(undefined);
    const exportPDF = jest
      .spyOn(service, 'exportPDF')
      .mockResolvedValue(undefined);
    const store = createInfantryStore(importedState());

    render(
      <CustomizerConfirmationProvider
        scope={{ unitId: store.getState().id, unitType: 'Infantry' }}
      >
        <InfantryCustomizer store={store} initialTab="preview" />
      </CustomizerConfirmationProvider>,
    );

    // The status bar: BV unavailable (not the stale imported BV), cause named.
    const bv = screen.getByTitle(UNRESOLVED);
    expect(bv).toHaveTextContent(/^BVUnavailable$/);
    expect(store.getState().bvBreakdown).toBeUndefined();

    // Preview draws the marked sheet.
    expect(screen.getByTestId('infantry-preview-tab')).toBeInTheDocument();
    await waitFor(() => expect(renderPreview).toHaveBeenCalled());
    expectMarkedSheet(renderPreview.mock.calls[0][1]);

    await user.click(screen.getByRole('button', { name: 'Print' }));
    await waitFor(() => expect(printRecordSheet).toHaveBeenCalledTimes(1));
    expectMarkedSheet(printRecordSheet.mock.calls[0][0]);

    await user.click(screen.getByRole('button', { name: 'Download PDF' }));
    await waitFor(() => expect(exportPDF).toHaveBeenCalledTimes(1));
    expectMarkedSheet(exportPDF.mock.calls[0][0]);
  });

  it('still renders a resolvable design with its BV', async () => {
    const service = getRecordSheetService();
    const renderPreview = jest
      .spyOn(service, 'renderPreview')
      .mockResolvedValue(undefined);
    const valid = createDefaultInfantryState({ chassis: 'Rifle Platoon' });
    const store = createInfantryStore(valid);

    render(
      <CustomizerConfirmationProvider
        scope={{ unitId: store.getState().id, unitType: 'Infantry' }}
      >
        <InfantryCustomizer store={store} initialTab="preview" />
      </CustomizerConfirmationProvider>,
    );

    const final = computeInfantryStateBV(valid).final;
    expect(store.getState().bvBreakdown?.final).toBe(final);
    await waitFor(() => expect(renderPreview).toHaveBeenCalled());
    const sheet = infantrySheet(renderPreview.mock.calls[0][1]);
    expect(sheet.header.battleValue).toBe(final);
    expect(sheet.primaryWeapon).toMatchObject({
      name: 'Rifle',
      infantryDamage: expect.any(Number),
    });
    expect(sheet.primaryWeapon.unresolved).toBeUndefined();
  });

  it('prints a catalog weapon BV cannot price without its source, BV unavailable', async () => {
    const service = getRecordSheetService();
    const renderPreview = jest
      .spyOn(service, 'renderPreview')
      .mockResolvedValue(undefined);
    // A catalog unit's weapon whose library source was dropped.
    const store = createInfantryStore({
      ...createDefaultInfantryState({ chassis: 'Imported Platoon' }),
      primaryWeapon: 'InfantryAssaultRifle',
      primaryWeaponId: 'infantryassaultrifle',
    });

    render(
      <CustomizerConfirmationProvider
        scope={{ unitId: store.getState().id, unitType: 'Infantry' }}
      >
        <InfantryCustomizer store={store} initialTab="preview" />
      </CustomizerConfirmationProvider>,
    );

    expect(store.getState().bvBreakdown).toBeUndefined();
    expect(store.getState().bvUnavailableReason).toBe(
      "Infantry weapon 'infantryassaultrifle' / 'InfantryAssaultRifle' has no editor damage divisor; catalog weapons are priced from source facts",
    );
    await waitFor(() => expect(renderPreview).toHaveBeenCalled());
    const sheet = infantrySheet(renderPreview.mock.calls[0][1]);
    expect(sheet.header.battleValue).toBeUndefined();
    // InfantryRifleAutoRifleWeapon.java (48fcb2f64): 0.52, ranges 1/2/3.
    expect(sheet.primaryWeapon).toMatchObject({
      infantryDamage: 0.52,
      longRange: 3,
    });
    expect(bindInfantry(sheet).texts.bv).toBe('unavailable');
  });
});
