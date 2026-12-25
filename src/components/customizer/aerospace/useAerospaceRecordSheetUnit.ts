/**
 * Shared aerospace store projection hooks for StatusBar, PreviewTab, and
 * RecordSheetPreview.
 *
 * Composes `AEROSPACE_BV_STATE_FIELDS` (the single BV projection owner) with
 * record-sheet-only identity/layout fields so none of the three UI read points
 * hand-lists store fields or can drift independently.
 */

import { useMemo, useRef } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { shallow } from 'zustand/shallow';

import type { IAerospaceRecordSheetUnitInput } from '@/services/printing/recordsheet/dispatchTarget';

import {
  useAerospaceStore,
  type AerospaceStore,
} from '@/stores/useAerospaceStore';
import {
  AEROSPACE_BV_STATE_FIELDS,
  selectAerospaceBVInput,
  type AerospaceBVStateInput,
} from '@/utils/construction/aerospace/aerospaceStateBVProjection';

import {
  buildAerospaceUnitObject,
  type AerospaceUnitObjectInput,
} from './buildAerospaceUnitObject';

const AEROSPACE_RECORD_SHEET_ONLY_FIELDS = {
  id: true,
  name: true,
  chassis: true,
  model: true,
  rulesLevel: true,
  sourcePublication: true,
  motionType: true,
  engineType: true,
  aerospaceEngineType: true,
  engineRating: true,
  fuelPoints: true,
  hasBombBay: true,
  bombCapacity: true,
  quirks: true,
  weaponQuirks: true,
} as const;

export const AEROSPACE_RECORD_SHEET_FIELDS = {
  ...AEROSPACE_BV_STATE_FIELDS,
  ...AEROSPACE_RECORD_SHEET_ONLY_FIELDS,
} as const satisfies Record<keyof AerospaceUnitObjectInput, true>;

/**
 * Pure typed selector from aerospace store state to `buildAerospaceUnitObject`'s
 * input shape. Shares every BV field with `AEROSPACE_BV_STATE_FIELDS`.
 */
export function selectAerospaceRecordSheetUnitInput<
  S extends AerospaceUnitObjectInput,
>(source: S): Pick<S, Extract<keyof S, keyof AerospaceUnitObjectInput>> {
  const selected: Record<string, unknown> = {};
  for (const key of Object.keys(AEROSPACE_RECORD_SHEET_FIELDS)) {
    const value = (source as Record<string, unknown>)[key];
    if (value !== undefined) selected[key] = value;
  }
  return selected as Pick<S, Extract<keyof S, keyof AerospaceUnitObjectInput>>;
}

/**
 * Project the active aerospace store into the shared preview and export
 * `IAerospaceRecordSheetUnitInput` object.
 */
export function useAerospaceRecordSheetUnit(): IAerospaceRecordSheetUnitInput {
  const input = useAerospaceStore(
    useShallow(selectAerospaceRecordSheetUnitInput<AerospaceStore>),
  );
  return useMemo(() => buildAerospaceUnitObject(input), [input]);
}

/**
 * Return a referentially stable aerospace BV input slice from a full store
 * snapshot (used by `AerospaceStatusBar`, which already subscribes to the full
 * store for live native mass computation).
 */
export function useStableAerospaceBVInput<S extends AerospaceBVStateInput>(
  source: S,
): ReturnType<typeof selectAerospaceBVInput<S>> {
  const next = selectAerospaceBVInput(source);
  const previous = useRef(next);
  if (!shallow(previous.current, next)) previous.current = next;
  return previous.current;
}
