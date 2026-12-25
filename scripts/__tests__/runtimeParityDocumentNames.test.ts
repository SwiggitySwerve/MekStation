/** Saving an unedited BattleMech keeps its armor and era, and the reopen check names a real loss. */
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { serializeCustomLibraryState } from '@/components/customizer/tabs/unitLibrarySave';
import { parseUnit } from '@/services/units/unitLoaderService/unitContractAdapter';
import { UnitLoaderService } from '@/services/units/unitLoaderService/unitLoader';
import { createUnitFromFullState } from '@/stores/unitStoreRegistry';

import { namedMechDocument } from '../runtime-parity/shared/document-names';
import { documentLosses } from '../runtime-parity/shared/lens-laws.cjs';

const UNITS = path.join(__dirname, '../../public/data/units/battlemechs');
const { units } = JSON.parse(
  readFileSync(path.join(UNITS, 'index.json'), 'utf8'),
) as { readonly units: ReadonlyArray<{ id: string; path: string }> };

type MechDocument = Record<string, unknown> & {
  era: string;
  armor: { allocation: Record<string, unknown> };
};

/** The catalog document and what the save dialog writes for it, unedited. */
function openAndSave(id: string) {
  const entry = units.find((unit) => unit.id === id);
  if (!entry) throw new Error(`${id} is not in the catalog`);
  const source = JSON.parse(
    readFileSync(path.join(UNITS, entry.path), 'utf8'),
  ) as MechDocument;
  const state = createUnitFromFullState(
    new UnitLoaderService().mapToUnitState(parseUnit(source), false),
  ).getState();
  const saved = JSON.parse(
    JSON.stringify(serializeCustomLibraryState(state)),
  ) as MechDocument;
  return { source, saved };
}

const losses = (source: MechDocument, saved: MechDocument) =>
  documentLosses(namedMechDocument(source), namedMechDocument(saved));

it.each([
  ['biped', 'atlas-as7-d'],
  ['biped of the Dark Age', 'agrotera-agt-1a'],
  ['quad', 'balius-a'],
  ['tripod', 'ares-ars-v1-zeus'],
])('saving an unedited %s loses no source value', (_kind, id) => {
  const { source, saved } = openAndSave(id);
  expect(losses(source, saved)).toEqual([]);
});

it('names a lost location, a changed armor value and a changed era', () => {
  const { source, saved } = openAndSave('atlas-as7-d');
  delete saved.armor.allocation['Left Arm'];
  saved.armor.allocation.Head = 1;
  saved.era = 'Dark Age';
  expect(losses(source, saved)).toEqual([
    { path: 'armor.allocation.Head', change: 'changed' },
    { path: 'armor.allocation.Left Arm', change: 'lost' },
    { path: 'era', change: 'changed' },
  ]);
});

it('keeps an unknown or repeated location visible', () => {
  const { source, saved } = openAndSave('atlas-as7-d');
  source.armor.allocation.TAIL = 5;
  source.armor.allocation['Left Arm'] = 99;
  expect(losses(source, saved)).toEqual([
    { path: 'armor.allocation.Left Arm (repeated)', change: 'lost' },
    { path: 'armor.allocation.TAIL', change: 'lost' },
  ]);
});

it('takes a blank model for the "Unknown" of the catalog, and names any other', () => {
  const { source, saved } = openAndSave('amarok-unknown');
  expect(source.model).toBe('Unknown');
  expect(losses(source, { ...saved, model: '' })).toEqual([]);
  expect(losses(source, { ...saved, model: 'Prime' })).toEqual([
    { path: 'model', change: 'changed' },
  ]);
});
