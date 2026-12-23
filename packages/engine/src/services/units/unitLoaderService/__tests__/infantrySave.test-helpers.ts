import fs from 'fs';
import path from 'path';

import { exportInfantry } from '@/services/conversion/BlkExportServiceCore.exporters';
import { BlkParserService } from '@/services/conversion/BlkParserService';
import { createInfantryHandler } from '@/services/units/handlers/InfantryUnitHandler';
import { UnitContract } from '@/types/contracts';
import { Era } from '@/types/temporal/Era';
import {
  createDefaultInfantryState,
  computeInfantryStateBV,
  type InfantryState,
} from '@/unit-editor/infantryState';
import { calculateBattleValueForUnit } from '@/utils/construction/battleValueCalculations';
import { resolveInfantryProtection } from '@/utils/construction/infantry/infantryBVAdapter';
import {
  mapInfantryDefinition,
  infantryLibraryBVInput,
} from '@/utils/construction/infantry/libraryMapping';
import { totalTroopers } from '@/utils/construction/infantry/platoonComposition';

const directory = 'public/data/units/infantry';
export const rows = (
  JSON.parse(fs.readFileSync(directory + '/index.json', 'utf8')) as {
    units: { id: string; path: string }[];
  }
).units;
export const definition = (row: (typeof rows)[number]) =>
  UnitContract.parse(
    JSON.parse(fs.readFileSync(path.join(directory, row.path), 'utf8')),
  );
export function mapped(source: ReturnType<typeof definition>): InfantryState {
  const config = mapInfantryDefinition(source);
  return { ...createDefaultInfantryState(config), ...config };
}
export function semantic(state: InfantryState) {
  const {
    id: _id,
    createdAt: _created,
    lastModifiedAt: _modified,
    isModified: _dirty,
    bvBreakdown: _bv,
    ...facts
  } = state;
  return facts;
}
export const identity = (state: InfantryState) => ({
  id: 'custom-infantry',
  chassis: state.chassis,
  variant: state.model,
  era: Era.DARK_AGE,
});
export function inspected(state: InfantryState) {
  const exported = exportInfantry(state);
  if (!exported.success || !exported.content)
    throw new Error(JSON.stringify(exported));
  const document = new BlkParserService().parse(exported.content);
  if (!document.success) throw new Error(JSON.stringify(document.error));
  const handler = createInfantryHandler();
  const parsed = handler.parse(document.data.document);
  if (!parsed.success) throw new Error(JSON.stringify(parsed.error));
  const source = state.librarySource;
  const troopers = (source?.equipment ?? [])
    .filter((m) => m.location === 'TROOPERS')
    .map((m) => m.name ?? m.id);
  const kit =
    typeof source?.armorKit === 'string' ? source.armorKit : undefined;
  const protection = resolveInfantryProtection({
    'Troopers Equipment': troopers,
    ...(kit && !troopers.includes(kit) ? { armorKit: kit } : {}),
  });
  const input = infantryLibraryBVInput(state);
  const offense = input?.bvOffense;
  const nativeFieldGuns =
    !!offense &&
    'fieldGunEquipment' in offense &&
    Array.isArray(offense.fieldGunEquipment);
  const unit = {
    ...parsed.data.unit,
    ...input,
    ...state,
    platoonStrength: totalTroopers(state.platoonComposition),
    armorKitCount: protection.armorKitCount,
    constructionSource: {
      motion_type: source?.beastMount ?? source?.motiveType ?? state.motionType,
      'Field Guns Equipment': (source?.equipment ?? [])
        .filter((m) => m.location === 'FIELD_GUNS')
        .map((m) => m.name ?? m.id),
    },
  };
  const bv = calculateBattleValueForUnit(unit);
  if (bv?.kind !== 'infantry') throw new Error('Missing infantry dispatcher');
  expect(Number.isFinite(bv.breakdown.final)).toBe(true);
  expect(bv.breakdown.final).toBeGreaterThan(0);
  // #2531 replaces the legacy handler's synthetic ammo with native inventory.
  // Before/after dispatcher equality is always required; both API shapes must
  // also agree whenever the native field-gun source contract is available.
  if (nativeFieldGuns)
    expect(bv.breakdown).toEqual(computeInfantryStateBV(state));
  return { bv, nativeFieldGuns, validity: handler.validate(unit) };
}
