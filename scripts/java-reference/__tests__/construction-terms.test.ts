/**
 * Port of test_java_construction_terms.py. The native Java captures are proved
 * in the queued corpus run.
 */
import fixture from '../../__tests__/fixtures/java_reference_construction.json';
import { constructionErrors } from '../construction-terms';

type Construction = Record<string, unknown> & {
  weightTerms?: Record<string, unknown>;
  reconstruction?: Record<string, unknown>;
};

function row(path = 'vehicles/a.blk') {
  return {
    path,
    status: 'loaded',
    construction: {
      weightTerms: {
        getWeightEngine: 2,
        getWeightArmor: 3,
        getWeightAmmo: 0,
      },
      weightTotal: 5,
      weightRemainder: 0,
      reconstruction: {
        ok: true,
        absoluteTolerance: 1e-9,
        relativeTolerance: 1e-12,
      },
    } as Construction,
  } as {
    path: string;
    status: string;
    stageFailure?: unknown;
    construction: Construction;
  };
}

/** The check reads rows as parsed JSON; the cases also pass values JSON cannot hold. */
function errors(rows: readonly unknown[]) {
  return constructionErrors(rows as Parameters<typeof constructionErrors>[0]);
}

function infantryRow(terms: Record<string, number>, total: number) {
  const changed = row('infantry/a.blk');
  const sum = Object.values(terms).reduce((a, b) => a + b, 0);
  Object.assign(changed.construction, {
    weightTerms: terms,
    weightTotal: total,
    weightRemainder: total - sum,
  });
  return changed;
}

describe('construction captures', () => {
  it('supports zero but not a missing or failed value', () => {
    expect(errors([row()])).toEqual([]);
    for (const key of [
      'weightTerms',
      'weightTotal',
      'weightRemainder',
      'reconstruction',
    ]) {
      const changed = row();
      delete changed.construction[key];
      expect(errors([changed])).toEqual([
        { path: 'vehicles/a.blk', reason: `'${key}'` },
      ]);
    }
    const empty = row();
    empty.construction.weightTerms = {};
    expect(errors([empty])).toHaveLength(1);
  });

  it('rejects non-finite values, drift, a forged remainder and a failed reconstruction', () => {
    const cases: [string, unknown][] = [
      ['weightTotal', Number.NaN],
      ['weightTotal', 6],
      ['weightRemainder', 1],
      ['weightRemainder', Number.POSITIVE_INFINITY],
    ];
    for (const [key, value] of cases) {
      const changed = row();
      changed.construction[key] = value;
      expect(errors([changed])).toHaveLength(1);
    }
    for (const value of [Number.NaN, Number.POSITIVE_INFINITY, true, '0']) {
      const changed = row();
      Object.assign(changed.construction.weightTerms ?? {}, {
        getWeightAmmo: value,
      });
      expect(errors([changed])).toHaveLength(1);
    }
    for (const patch of [{ ok: false }, { absoluteTolerance: 1 }]) {
      const changed = row();
      Object.assign(changed.construction.reconstruction ?? {}, patch);
      expect(errors([changed])[0]?.reason).toBe(
        'construction reconstruction mismatch',
      );
    }
  });

  it('never accepts an unsupported quantity', () => {
    for (const path of ['infantry/a.blk', 'vehicles/a.blk']) {
      const changed = row(path);
      changed.construction = {
        weightTermsStatus: {
          status: 'unsupported',
          reason: 'native static calculation',
        },
        reconstruction: { ok: false, status: 'unsupported' },
      };
      expect(errors([changed])[0]?.reason).toBe(
        "{'status': 'unsupported', 'reason': 'native static calculation'}",
      );
      Object.assign(changed.construction.reconstruction ?? {}, { ok: true });
      expect(errors([changed])).toHaveLength(1);
    }
  });

  it('reconstructs infantry on foot and mounted', () => {
    const onFoot = infantryRow(
      {
        'trooper.base': 2.125,
        'trooper.antiMekGear': 0.375,
        'fieldWeapon.0': 1.5,
        'ammo.0': 0.25,
      },
      4.25,
    );
    const mounted = infantryRow(
      { 'mount.weight': 6, 'mount.trooperGear': 1 },
      7,
    );
    expect(errors([onFoot, mounted])).toEqual([]);
    onFoot.construction.weightTotal = 4.5;
    expect(errors([onFoot])).toHaveLength(1);
  });

  it('needs exactly one infantry base term', () => {
    const cases: Record<string, number>[] = [
      { 'ammo.0': 0.25 },
      { 'trooper.base': 1, 'mount.weight': 1 },
      { 'trooper.base': 1, 'mount.trooperGear': 0.5 },
    ];
    for (const terms of cases) {
      const total = Object.values(terms).reduce((a, b) => a + b, 0);
      expect(errors([infantryRow(terms, total)])).toHaveLength(1);
    }
  });

  it('keeps failure stages visible', () => {
    const staged = row();
    staged.stageFailure = { stage: 'construction' };
    const failed = row();
    failed.status = 'failed';
    const quantity = row();
    quantity.construction.verifierQuantities = {
      weightExact: {
        status: 'failed',
        reason: 'native getter failed',
        unit: 't',
      },
    };
    for (const changed of [staged, failed, quantity])
      expect(errors([changed])).toHaveLength(1);
  });

  it('reconstructs the pinned native captures without summing legacy subtotals', () => {
    expect(fixture.rows).toHaveLength(24);
    expect(errors(fixture.rows)).toEqual([]);
    const captures = fixture.rows.map(
      (item) =>
        item.construction as unknown as {
          weightTerms: Record<string, number>;
          weightTotal: number;
        },
    );
    expect(captures.every((c) => !('getWeight' in c.weightTerms))).toBe(true);
    const motorized =
      captures[
        fixture.rows.findIndex((item) =>
          item.path.includes('Motorized Platoon TC 3047+ (SRM)'),
        )
      ];
    expect(motorized?.weightTerms).toEqual({
      'trooper.base': 5.8500000000000005,
      'trooper.antiMekGear': 0.44999999999999996,
    });
    expect(motorized?.weightTotal).toBe(6.300000000000001);
    expect(captures.some((c) => (c.weightTerms.getFuelTonnage ?? 0) > 0)).toBe(
      true,
    );
    expect(captures.some((c) => 'trooper.0.rounding' in c.weightTerms)).toBe(
      true,
    );
  });
});
