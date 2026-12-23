/**
 * Pure-owner unit tests for ProtoMech special-system equipment identities & sync.
 *
 * Pinned MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587:
 * - EquipmentTypeLookup.java:77, 79, 83
 * - MiscType.java:496-497, 528-531, 825-832, 867-883, 2028-2077, 2105-2125, 9384-9413
 * - TestProtoMek.java:392-399, 572-583
 * Pinned MegaMekLab 62bf19360382049e2e6a1e8f24e859e27bdc5878:
 * - PMStructureTab.java:584-624, 754-784
 * - MovementView.java:216-222
 *
 * @spec openspec/changes/establish-all-unit-data-parity/specs/protomech-unit-system/spec.md
 */

import type { IProtoMechMountedEquipment } from '@/types/unit/PersonnelInterfaces';

import { ProtoMechLocation } from '@/types/construction/UnitLocation';

import {
  PROTO_JUMP_JET_ID,
  PROTO_MAGNETIC_CLAMP_ID,
  PROTO_MYOMER_BOOSTER_ID,
  isProtoJumpJetMount,
  isProtoMagneticClampMount,
  isProtoMyomerBoosterMount,
  isProtoStandardJumpJet,
  setProtoJumpJetEquipment,
  setProtoMagneticClampEquipment,
  setProtoMyomerBoosterEquipment,
} from '../systemEquipment';

function makeMount(
  id: string,
  equipmentId: string,
  location = ProtoMechLocation.TORSO,
  sourceRow: number | null = 0,
): IProtoMechMountedEquipment {
  return {
    id,
    sourceRow,
    equipmentId,
    name: equipmentId,
    location,
  };
}

describe('ProtoMech special-system predicates (single owner)', () => {
  it('recognizes standard and extended jump jets while excluding UMUs', () => {
    expect(isProtoStandardJumpJet('ProtoMechJumpJet')).toBe(true);
    expect(isProtoStandardJumpJet('protomechjumpjet-registry')).toBe(true);
    expect(isProtoStandardJumpJet('ExtendedJumpJetSystem')).toBe(false);
    expect(isProtoJumpJetMount('ProtoMechJumpJet')).toBe(true);
    expect(isProtoJumpJetMount('ExtendedJumpJetSystem')).toBe(true);
    expect(isProtoJumpJetMount('ProtoMechUMU')).toBe(false);
  });

  it('recognizes Myomer Booster and Magnetic Clamps aliases cleanly', () => {
    expect(isProtoMyomerBoosterMount('CLMyomerBooster')).toBe(true);
    expect(isProtoMyomerBoosterMount('Protomek Myomer Booster')).toBe(true);
    expect(isProtoMyomerBoosterMount('CLERMediumLaser')).toBe(false);

    expect(isProtoMagneticClampMount('ProtoMagneticClamp')).toBe(true);
    expect(isProtoMagneticClampMount('Proto Magnetic Clamp')).toBe(true);
    expect(isProtoMagneticClampMount('BAMagneticClamp')).toBe(false);
  });
});

describe('setProtoJumpJetEquipment', () => {
  it('returns the exact same array reference when mounted count already matches', () => {
    const initial = [
      makeMount('m-0', 'CLERSmallLaser', ProtoMechLocation.TORSO, 0),
      makeMount('m-1', PROTO_JUMP_JET_ID, ProtoMechLocation.TORSO, 1),
      makeMount('m-2', PROTO_JUMP_JET_ID, ProtoMechLocation.TORSO, 2),
    ];
    expect(setProtoJumpJetEquipment(2, initial, 'u1')).toBe(initial);
  });

  it('removes trailing jump jets when decreasing, keeping earlier sourceRows and UMUs intact', () => {
    const initial = [
      makeMount('m-0', 'ProtoMechUMU', ProtoMechLocation.TORSO, 0),
      makeMount('m-1', PROTO_JUMP_JET_ID, ProtoMechLocation.TORSO, 1),
      makeMount('m-2', PROTO_JUMP_JET_ID, ProtoMechLocation.TORSO, 2),
      makeMount('m-3', PROTO_JUMP_JET_ID, ProtoMechLocation.TORSO, 3),
    ];
    const reduced = setProtoJumpJetEquipment(1, initial, 'u1');
    expect(reduced.map((m) => m.id)).toEqual(['m-0', 'm-1']);
    expect(reduced.map((m) => m.sourceRow)).toEqual([0, 1]);
  });

  it('appends ExtendedJumpJetSystem when extended jump jets are already mounted', () => {
    const initial = [
      makeMount('m-0', 'ExtendedJumpJetSystem', ProtoMechLocation.TORSO, 0),
    ];
    const grown = setProtoJumpJetEquipment(3, initial, 'u1');
    expect(grown).toHaveLength(3);
    expect(grown.map((m) => m.equipmentId)).toEqual([
      'ExtendedJumpJetSystem',
      'ExtendedJumpJetSystem',
      'ExtendedJumpJetSystem',
    ]);
    expect(new Set(grown.map((m) => m.id)).size).toBe(3);
    expect(grown[0].sourceRow).toBe(0);
    expect(grown[1].sourceRow).toBeNull();
    expect(grown[2].sourceRow).toBeNull();
  });
});

describe('setProtoMyomerBoosterEquipment & setProtoMagneticClampEquipment', () => {
  it('adds once, never duplicates an existing mount, and removes cleanly', () => {
    const base = [makeMount('m-0', 'EIInterface', ProtoMechLocation.TORSO, 0)];

    const withBooster = setProtoMyomerBoosterEquipment(
      true,
      base,
      'u1-myomer-booster',
    );
    expect(withBooster).toHaveLength(2);
    expect(withBooster[1]).toMatchObject({
      equipmentId: PROTO_MYOMER_BOOSTER_ID,
      name: PROTO_MYOMER_BOOSTER_ID,
      location: ProtoMechLocation.TORSO,
      sourceRow: null,
    });
    expect(
      setProtoMyomerBoosterEquipment(true, withBooster, 'u1-myomer-booster'),
    ).toBe(withBooster);

    const withoutBooster = setProtoMyomerBoosterEquipment(
      false,
      withBooster,
      'u1-myomer-booster',
    );
    expect(withoutBooster).toEqual(base);
    expect(
      setProtoMyomerBoosterEquipment(false, base, 'u1-myomer-booster'),
    ).toBe(base);

    const withClamp = setProtoMagneticClampEquipment(
      true,
      base,
      'u1-magnetic-clamp',
    );
    expect(withClamp).toHaveLength(2);
    expect(withClamp[1]).toMatchObject({
      equipmentId: PROTO_MAGNETIC_CLAMP_ID,
      name: PROTO_MAGNETIC_CLAMP_ID,
      location: ProtoMechLocation.TORSO,
      sourceRow: null,
    });
    expect(
      setProtoMagneticClampEquipment(true, withClamp, 'u1-magnetic-clamp'),
    ).toBe(withClamp);

    const withoutClamp = setProtoMagneticClampEquipment(
      false,
      withClamp,
      'u1-magnetic-clamp',
    );
    expect(withoutClamp).toEqual(base);
  });

  it('normalizes an existing non-torso magnetic clamp mount to Torso without duplicating', () => {
    const misplaced = [
      makeMount('m-0', PROTO_MAGNETIC_CLAMP_ID, ProtoMechLocation.HEAD, 4),
    ];
    const normalized = setProtoMagneticClampEquipment(
      true,
      misplaced,
      'u1-magnetic-clamp',
    );
    expect(normalized).toHaveLength(1);
    expect(normalized[0].location).toBe(ProtoMechLocation.TORSO);
    expect(normalized[0].sourceRow).toBe(4);
  });
});
