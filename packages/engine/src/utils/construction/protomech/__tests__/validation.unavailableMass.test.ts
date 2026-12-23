/**
 * Regression tests for F1: ProtoMech unresolved construction mass must fail closed.
 *
 * Pinned references (`config/reference-policy/derivation.json` `goalPins`):
 * - MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 *   - `loaders/BLKProtoMekFile.java:216-247` (drops unknown located mounts without `addFailedEquipment`)
 *   - `verifier/TestProtoMek.java:135-177,246-294` (verifies completed ProtoMech mass)
 * - mm-data `50f7efef0c9f775b0258f8283525ed4f906e1985` (embedded in `native-protomek.json`)
 * - `openspec/changes/harden-unit-and-combat-rules/design.md:31`
 * - `openspec/changes/harden-unit-and-combat-rules/specs/construction-rules-core/spec.md:44`
 */
import { BlkParserService } from '@/services/conversion/BlkParserService';
import nativeProtoFixtures from '@/services/units/handlers/__tests__/fixtures/native-protomek.json';
import { createProtoMechHandler } from '@/services/units/handlers/ProtoMechUnitHandler';
import { ProtoMechLocation as L } from '@/types/construction/UnitLocation';
import { isProtoMech } from '@/types/unit/PersonnelInterfaces';

import {
  getProtoOverweightError,
  getProtoSourceConstructionErrors,
} from '../validation';
import { computeProtoWeightBreakdown } from '../weight';

const parser = new BlkParserService();
const handler = createProtoMechHandler();

function loadPinnedBlk(content: string) {
  const parsed = parser.parse(content);
  if (!parsed.success) throw new Error(parsed.error.errors.join('; '));
  const handled = handler.parse(parsed.data.document);
  if (!handled.success) throw new Error(handled.error.errors.join('; '));
  if (!isProtoMech(handled.data.unit)) {
    throw new Error('Expected IProtoMech unit');
  }
  return handled.data.unit;
}

function getPinnedFixtureContent(pathFragment: string): string {
  const row = nativeProtoFixtures.find((entry) =>
    entry.path.includes(pathFragment),
  );
  if (!row) throw new Error(`Missing pinned fixture: ${pathFragment}`);
  return row.content;
}

describe('ProtoMech unresolved mass validation (F1)', () => {
  it('fails closed in handler and source validator when an unknown mount leaves total null within budget', () => {
    const centaurBlk = getPinnedFixtureContent('Centaur 2.blk');
    const injectedBlk = centaurBlk.replace(
      '</Torso Equipment>',
      'BogusProtoLaser\n</Torso Equipment>',
    );
    const unit = loadPinnedBlk(injectedBlk);

    const breakdown = computeProtoWeightBreakdown(unit);
    expect(breakdown.total).toBeNull();
    expect(breakdown.missingEquipment).toEqual(['BogusProtoLaser']);
    expect(breakdown.minimum).toBeLessThanOrEqual(unit.weightPerUnit);

    expect(getProtoSourceConstructionErrors(unit)).toContain(
      'Construction weight unavailable: BogusProtoLaser',
    );
    expect(unit.isValid).toBe(false);
    expect(unit.validationErrors).toContain(
      'Construction weight unavailable: BogusProtoLaser',
    );

    const validation = handler.validate(unit);
    expect(validation.isValid).toBe(false);
    expect(validation.errors).toContain(
      'Construction weight unavailable: BogusProtoLaser',
    );
  });

  it('preserves both the minimum overweight lower bound and specific missing equipment identities', () => {
    const svartalfaBlk = getPinnedFixtureContent('Svartalfa 3.blk');
    const injectedBlk = svartalfaBlk.replace(
      '</Body Equipment>',
      'BogusProtoLaser\nBogusSensorPod\nBogusProtoLaser\n</Body Equipment>',
    );
    const unit = loadPinnedBlk(injectedBlk);

    const breakdown = computeProtoWeightBreakdown(unit);
    expect(breakdown.minimum).toBe(14.1);
    expect(breakdown.total).toBeNull();

    const errors = getProtoSourceConstructionErrors(unit);
    expect(errors).toContain('Weight: 14100.0 kg is greater than 14000.0 kg');
    expect(errors).toContain(
      'Construction weight unavailable: BogusProtoLaser; BogusSensorPod',
    );
    expect(unit.isValid).toBe(false);
    expect(unit.validationErrors).toEqual(handler.validate(unit).errors);
  });

  it('fails closed on variable-weight catalog mounts with unresolved ProtoMech mass', () => {
    const procyonBlk = getPinnedFixtureContent('Procyon (Quad).blk');
    const injectedBlk = procyonBlk.replace(
      '</Body Equipment>',
      'ISTargeting Computer\n</Body Equipment>',
    );
    const unit = loadPinnedBlk(injectedBlk);

    const errors = getProtoSourceConstructionErrors(unit);
    expect(errors).toContain(
      'Construction weight unavailable: ISTargeting Computer',
    );
    expect(unit.isValid).toBe(false);
  });

  it('fails closed when core engine or armor mass cannot be resolved in standalone source validation', () => {
    const centaur = loadPinnedBlk(getPinnedFixtureContent('Centaur 2.blk'));

    const badEngineErrors = getProtoSourceConstructionErrors({
      ...centaur,
      engineRating: 501,
    });
    expect(badEngineErrors).toContain(
      'Construction weight unavailable: Unsupported armor or engine mass',
    );

    const badArmorTypeErrors = getProtoSourceConstructionErrors({
      ...centaur,
      armorType: 999,
    });
    expect(badArmorTypeErrors).toContain(
      'Unsupported ProtoMech armor type: 999',
    );
    expect(badArmorTypeErrors).toContain(
      'Construction weight unavailable: Unsupported armor or engine mass',
    );

    const badArmorPointsErrors = getProtoSourceConstructionErrors({
      ...centaur,
      armorByLocation: { ...centaur.armorByLocation, [L.HEAD]: Number.NaN },
    });
    expect(badArmorPointsErrors).toContain(
      'Construction weight unavailable: Unsupported armor or engine mass',
    );
  });

  it('preserves unrelated errors alongside unresolved mass', () => {
    const centaur = loadPinnedBlk(getPinnedFixtureContent('Centaur 2.blk'));
    const mutated = {
      ...centaur,
      weightPerUnit: 16,
      jumpMP: 9,
      equipment: [
        ...centaur.equipment,
        {
          id: 'bogus-mount',
          equipmentId: 'BogusProtoLaser',
          name: 'BogusProtoLaser',
          location: L.TORSO,
          isMainGun: false,
        },
      ],
    };

    const errors = getProtoSourceConstructionErrors(mutated);
    expect(errors.some((message) => message.includes('2–15 t'))).toBe(true);
    expect(errors).toContain('Exceeds maximum jump MP.');
    expect(errors).toContain(
      'Construction weight unavailable: BogusProtoLaser',
    );
  });

  it('preserves valid pinned designs, canonical overweight diagnostics, valid sparse stock, and whole-kg ProtoMech rounding policy', () => {
    const centaur = loadPinnedBlk(getPinnedFixtureContent('Centaur 2.blk'));
    expect(centaur.isValid).toBe(true);
    expect(centaur.validationErrors).toEqual([]);

    const procyon = loadPinnedBlk(
      getPinnedFixtureContent('Procyon (Quad).blk'),
    );
    expect(procyon.isValid).toBe(true);
    expect(procyon.validationErrors).toEqual([]);

    const svartalfa = loadPinnedBlk(getPinnedFixtureContent('Svartalfa 3.blk'));
    expect(svartalfa.isValid).toBe(false);
    expect(svartalfa.validationErrors).toContain(
      'Weight: 14100.0 kg is greater than 14000.0 kg',
    );
    expect(
      svartalfa.validationErrors.some((message) =>
        message.startsWith('Construction weight unavailable:'),
      ),
    ).toBe(false);

    // Sparse stock with omitted armorType and an absent Main Gun carrying retained equipment
    const sparse = {
      ...centaur,
      armorType: undefined,
      hasMainGun: false,
      equipment: [
        {
          id: 'absent-main-gun',
          equipmentId: 'BogusAbsentMainGunWeapon',
          name: 'BogusAbsentMainGunWeapon',
          location: L.MAIN_GUN,
          isMainGun: true,
        },
      ],
    };
    expect(getProtoSourceConstructionErrors(sparse)).toEqual([]);

    // Whole-kg ProtoMech policy: sub-half-kg noise passes, +1..4 kg fails.
    expect(getProtoOverweightError(5.0004, 5)).toBeUndefined();
    expect(getProtoOverweightError(5.001, 5)).toBe(
      'Weight: 5001.0 kg is greater than 5000.0 kg',
    );
    expect(getProtoOverweightError(5.004, 5)).toBe(
      'Weight: 5004.0 kg is greater than 5000.0 kg',
    );
    expect(getProtoOverweightError(5.005, 5)).toBe(
      'Weight: 5005.0 kg is greater than 5000.0 kg',
    );
    expect(getProtoOverweightError(undefined, 5)).toBeUndefined();

    // End-to-end handler validation rejects +4 kg overweight real ProtoMech ammo build.
    // Centaur 2.blk is 5,000 kg exact; -1 Torso armor (-50 kg) + LRM-2 (2) (+34 kg) + MG Proto (4) (+20 kg) = 5,004 kg.
    const centaurOver4Kg = {
      ...centaur,
      armorByLocation: {
        ...centaur.armorByLocation,
        [L.TORSO]: centaur.armorByLocation[L.TORSO] - 1,
      },
      equipment: [
        ...centaur.equipment,
        {
          id: 'lrm2-ammo-2',
          equipmentId: 'Clan Ammo ProtoMech LRM-2 (2)',
          name: 'Clan Ammo ProtoMech LRM-2 (2)',
          location: L.TORSO,
          isMainGun: false,
        },
        {
          id: 'mg-ammo-4',
          equipmentId: 'Clan Machine Gun Ammo - Proto (4)',
          name: 'Clan Machine Gun Ammo - Proto (4)',
          location: L.TORSO,
          isMainGun: false,
        },
      ],
    };
    const over4Validation = handler.validate(centaurOver4Kg);
    expect(handler.calculateWeight(centaurOver4Kg)).toBe(5.004);
    expect(over4Validation.isValid).toBe(false);
    expect(over4Validation.errors).toContain(
      'Weight: 5004.0 kg is greater than 5000.0 kg',
    );
  });
});
