import type { ProtoMechLocation } from '@/types/construction/UnitLocation';
import type { ProtoMechState } from '@/unit-editor/protoMechState';

import { ProtoMechUnitHandler } from '@/services/units/handlers/ProtoMechUnitHandler';
import {
  computeProtoMechBVFromState,
  createDefaultProtoMechState,
} from '@/unit-editor/protoMechState';
import { computeRunMP } from '@/utils/construction/protomech';

import { BlkExportService } from '../BlkExportServiceCore';
import { BlkParserService } from '../BlkParserService';

export const exporter = new BlkExportService();
export const parser = new BlkParserService();
export const handler = new ProtoMechUnitHandler();

export function mount(
  name: string,
  location = 'Torso',
  id = name,
): ProtoMechState['equipment'][number] {
  // Exercise malformed or legacy persisted locations at the public boundary.
  return {
    id,
    equipmentId: name,
    name,
    location: location as ProtoMechLocation,
  };
}

export function state(overrides: Partial<ProtoMechState> = {}): ProtoMechState {
  return {
    ...createDefaultProtoMechState({ id: 'booster-export-test', tonnage: 5 }),
    ...overrides,
  };
}

export function assertRejected(unit: ProtoMechState, message: RegExp) {
  const before = JSON.stringify(unit);
  const bv = computeProtoMechBVFromState(unit);
  const result = exporter.export(unit);
  expect(result.success).toBe(false);
  expect(result.content).toBeUndefined();
  expect(result.errors.join(' ')).toMatch(message);
  expect(JSON.stringify(unit)).toBe(before);
  expect(computeProtoMechBVFromState(unit)).toEqual(bv);
}

export function assertReloads(unit: ProtoMechState) {
  const before = JSON.stringify(unit);
  const exported = exporter.export(unit);
  expect(exported.success).toBe(true);
  if (!exported.content) throw new Error(exported.errors.join('; '));
  const parsed = parser.parse(exported.content);
  if (!parsed.success) throw new Error(parsed.error.errors.join('; '));
  const loaded = handler.parse(parsed.data.document);
  if (!loaded.success) throw new Error(loaded.error.errors.join('; '));
  expect(loaded.data.unit.hasMyomerBooster).toBe(unit.hasMyomerBooster);
  expect(loaded.data.unit.cruiseMP).toBe(unit.cruiseMP);
  expect(
    computeRunMP(loaded.data.unit.cruiseMP, loaded.data.unit.hasMyomerBooster),
  ).toBe(computeRunMP(unit.cruiseMP, unit.hasMyomerBooster));
  expect(JSON.stringify(unit)).toBe(before);
  return exported.content;
}
