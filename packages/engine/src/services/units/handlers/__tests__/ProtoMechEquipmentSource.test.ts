import { exportProtoMech } from '@/services/conversion/BlkExportServiceCore.exporters';
import { ProtoMechLocation } from '@/types/construction/UnitLocation';
import { createDefaultProtoMechState } from '@/unit-editor/protoMechState';
import * as protoBV from '@/utils/construction/protomech/protoMechBV';

import {
  parser,
  handler,
  id,
  document,
  load,
} from './ProtoMechEquipmentSource.test-helpers';

jest.mock('@/utils/construction/protomech/protoMechBV', () => {
  const actual = jest.requireActual<
    typeof import('@/utils/construction/protomech/protoMechBV')
  >('@/utils/construction/protomech/protoMechBV');
  return {
    ...actual,
    calculateProtoMechBV: jest.fn(actual.calculateProtoMechBV),
  };
});

beforeEach(() => {
  jest.clearAllMocks();
  localStorage.clear();
});
afterEach(() => {
  jest.restoreAllMocks();
});

describe('ProtoMek equipment source data flow', () => {
  it.each(['ProtoMek', 'ProtoMech', 'Protomech'])(
    'retains source entry order, multiplicity and syntax for %s',
    (spelling) => {
      const entry = '(R) CLSRM2 Ammo (7):SIZE:2';
      const unit = load(
        { 'Torso Equipment': `${entry}\n${entry}\nCLERSmallLaser` },
        spelling,
      );
      expect(unit.equipment.map((mount) => mount.name)).toEqual([
        entry,
        entry,
        'CLERSmallLaser',
      ]);
      expect(new Set(unit.equipment.map((mount) => mount.id)).size).toBe(3);
      for (const mount of unit.equipment.slice(0, 2)) {
        expect(mount.equipmentId).toBe(entry);
        expect(mount.blkSource).toEqual({
          blockKey: 'Torso',
          rawEntry: entry,
          lookupName: 'CLSRM2 Ammo',
          shots: 7,
          size: 2,
          rearPrefix: true,
          errors: [],
        });
      }
      expect(unit.equipment[2].blkSource?.rearPrefix).toBe(false);
      const spy = jest.mocked(protoBV.calculateProtoMechBV);
      handler.calculateBV(unit);
      expect(
        spy.mock.calls.at(-1)?.[0].equipment.map((mount) => mount.blkSource),
      ).toEqual(unit.equipment.map((mount) => mount.blkSource));
    },
  );

  it('retains parsed block keys separately from current normalized locations', () => {
    const unit = load({
      'Body Equipment': 'CLSRM2 Ammo (0)',
      'TORSO EQUIPMENT': 'CLERSmallLaser',
    });
    expect(unit.equipment[0].location).toBe(ProtoMechLocation.TORSO);
    expect(unit.equipment[0].blkSource?.blockKey).toBe('Body');
    expect(unit.equipment[1].blkSource?.blockKey).toBe('TORSO EQUIPMENT');
    expect(unit.equipment[0].blkSource?.shots).toBe(0);
  });

  it('preserves diagnostics in an unvisited retained block without changing admission', () => {
    const rawEntry = 'Unknown Custom (-1)';
    const unit = load({ 'Front Equipment': rawEntry });
    expect(unit.equipment[0].blkSource).toMatchObject({
      blockKey: 'Front',
      rawEntry,
      errors: [`Invalid ProtoMek equipment shot count: ${rawEntry}`],
    });
    expect(unit.hasMyomerBooster).toBe(false);
    const result = handler.parse(document({ 'Torso Equipment': rawEntry }));
    expect(result.success).toBe(false);
    if (!result.success)
      expect(
        result.error.errors.filter((error) => error.includes('shot count')),
      ).toHaveLength(1);
  });

  it('retains raw equipment on BLK reload while edited names remain authoritative', () => {
    const unit = load({
      'Torso Equipment': 'CLSRM2 Ammo (7)\nCommsGear:SIZE:1.25',
    });
    const state = {
      ...createDefaultProtoMechState({ id, tonnage: 5 }),
      equipment: [...unit.equipment],
    };
    const before = JSON.stringify(state);
    const exported = exportProtoMech(state);
    expect(exported.success).toBe(true);
    expect(JSON.stringify(state)).toBe(before);
    if (!exported.success || exported.content === undefined)
      throw new Error('Export failed');
    const parsed = parser.parse(exported.content);
    if (!parsed.success) throw new Error('Parse failed');
    const reloaded = handler.parse(parsed.data.document);
    if (!reloaded.success) throw new Error('Reload failed');
    expect(
      reloaded.data.unit.equipment.map((mount) => mount.blkSource),
    ).toEqual(unit.equipment.map((mount) => mount.blkSource));
    const edited = {
      ...state,
      equipment: [{ ...state.equipment[0], name: 'CLSRM2 Ammo (3)' }],
    };
    const changed = exportProtoMech(edited);
    expect(changed.success).toBe(true);
    expect(changed.content).toContain('CLSRM2 Ammo (3)');
    expect(changed.content).not.toContain('CLSRM2 Ammo (7)');
    expect(edited.equipment[0].blkSource?.shots).toBe(7);
  });
});
