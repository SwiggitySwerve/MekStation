import type { IComputedRow } from '../unit-bv-parity';
import type { ILocalWeights } from '../unit-construction-weights';

import { UnitType } from '../../../packages/engine/src/types/unit/BattleMechInterfaces';
import { summarizeCalculations } from '../../../packages/engine/src/utils/validation/calculationAudit';
import {
  assessWeightWithAllowance,
  getMaxOverweight,
} from '../../../packages/engine/src/utils/validation/unitWeight';
import {
  buildQuantityReport,
  captureConstructionQuantities,
} from '../unit-construction-quantities';
import {
  buildWeightReport,
  captureConstructionWeights,
} from '../unit-construction-weights';
import {
  auditConstruction,
  isKilogramVerifier,
  overweightContextForVerifier,
} from '../unit-numeric-construction';

const native = { getWeightEngine: 10, getWeightArmor: 40 };
const fields = { path: 'meks/probe.mtf', sha256: 'a'.repeat(64) };

function measure({
  terms = native,
  exact = 50,
  rounded = 50,
  design = 50,
  ours = {},
  verifierClass = 'TestMek',
  localExact = ours.total ?? exact,
  localRounded = ours.roundedTotal ?? rounded,
  armorUnit = 'points',
  slots = 78,
}: {
  terms?: Record<string, number>;
  exact?: number;
  rounded?: number;
  design?: number;
  ours?: Partial<ILocalWeights>;
  verifierClass?: string;
  localExact?: number;
  localRounded?: number;
  armorUnit?: string;
  slots?: number;
} = {}) {
  const local: IComputedRow = {
    ...fields,
    constructionWeights: {
      terms,
      total: exact,
      roundedTotal: rounded,
      ...ours,
    },
    constructionQuantities: {
      values: {
        weightExact: localExact,
        weightRounded: localRounded,
        weightDesign: design,
        armorPoints: 64,
        criticalSlots: slots,
      },
      gaps: {},
    },
  };
  const reference = {
    ...fields,
    concreteFamily: 'BipedMek',
    battleValue: {
      total: 100,
      aggregates: { defensiveValue: 60, offensiveValue: 40 },
    },
    construction: {
      valid: true,
      verifierClass,
      weightTerms: terms,
      weightTotal: exact,
      verifierQuantities: {
        weightExact: { value: exact, unit: 't' },
        weightRounded: { value: rounded, unit: 't' },
        weightDesign: { value: design, unit: 't' },
        armorPoints: { value: 64, unit: armorUnit },
        criticalSlots: { value: 78, unit: 'slots' },
      },
    },
  };
  const weight = buildWeightReport([local], [reference], ['battlemechs'])
    .rows[0];
  const quantity = buildQuantityReport([local], [reference], ['battlemechs'])
    .rows[0];
  const stages = auditConstruction(weight, quantity);
  return {
    weight,
    quantity,
    stages,
    result: summarizeCalculations(stages),
    get: (id: string) => stages.find((s) => s.id === id),
  };
}

describe('construction stage reconstruction', () => {
  it('finds equal and opposite differences even with a matched parity result and total', () => {
    const a = measure({
      ours: { terms: { getWeightEngine: 10.01, getWeightArmor: 39.99 } },
    });
    expect(a.weight.status).toEqual('matched');
    expect(a.result).toMatchObject({
      firstFinding: 'mass.term.getWeightEngine',
      findings: 2,
    });
    expect(a.get('mass.term.getWeightArmor')).toMatchObject({
      expected: 40,
      actual: 39.99,
      decisionDelta: 39.99 - 40,
    });
    expect(a.get('mass.total')?.status).toBe('exact');
    expect(a.get('mass.local.sum')?.status).toBe('exact');
  });
  it('keeps sub-hundredth component observations and detects early rounding on a later handoff', () => {
    const a = measure({
      terms: { getWeightEngine: 10.004, getWeightArmor: 40 },
      exact: 50.004,
      rounded: 50.5,
      ours: {
        terms: { getWeightEngine: 10.003, getWeightArmor: 40 },
        total: 50.003,
      },
      localExact: 50,
    });
    expect(a.get('mass.term.getWeightEngine')).toMatchObject({
      status: 'different',
      expected: 10.004,
      actual: 10.003,
    });
    expect(a.get('mass.local.sum')?.status).toBe('exact');
    expect(a.get('quantity.weightExact')?.status).toBe('different');
    expect(a.get('mass.total')?.status).toBe('rounding');
    expect(a.get('mass.local.weightExact')).toMatchObject({
      status: 'different',
      expected: 50.003,
      actual: 50,
    });
    expect(a.result.firstFinding).toBe('mass.term.getWeightEngine');
  });

  it('keeps a one-kilogram substitution visible when totals and hundredths agree', () => {
    const a = measure({
      terms: { left: 0.202, right: 0.202 },
      ours: { terms: { left: 0.201, right: 0.203 } },
      verifierClass: 'TestProtoMek',
      exact: 0.404,
      rounded: 0.404,
      design: 2,
    });
    expect(a.get('mass.total')?.status).toBe('exact');
    expect(a.result).toMatchObject({
      findings: 2,
      firstFinding: 'mass.term.left',
    });
    expect(a.get('mass.term.right')?.status).toBe('different');
  });
  it('rejects a total silently rounded before both handoffs', () => {
    const a = measure({
      terms: { a: 0.004, b: 0.004, c: 0.004 },
      exact: 0.012,
      rounded: 0.5,
      ours: { total: 0 },
    });
    expect(a.result.firstFinding).toBe('mass.local.sum');
    expect(a.get('mass.local.sum')).toMatchObject({
      actual: 0,
      expected: 0.012,
      inputs: { a: 0.004, b: 0.004, c: 0.004 },
    });
  });
  it('totals a named lump once after summing its members without rounding', () => {
    const a = measure({
      terms: { getWeightAllocatedArmor: 49.99, a: 0.004, b: 0.006 },
      ours: {
        terms: { getWeightArmor: 49.99 },
        groups: { mountedEquipment: { members: ['a', 'b'], ours: 0.01 } },
      },
    });
    expect(a.result.findings).toEqual(0);
    expect(a.get('mass.group.mountedEquipment')).toMatchObject({
      expected: 0.01,
      actual: 0.01,
      inputs: { a: 0.004, b: 0.006 },
    });
    expect(a.get('mass.term.a')).toBeUndefined();
    expect(a.get('mass.local.sum')?.inputs).toEqual({
      getWeightArmor: 49.99,
      'group.mountedEquipment': 0.01,
    });
    expect(a.get('mass.java.sum')?.inputs).toEqual({
      getWeightAllocatedArmor: 49.99,
      a: 0.004,
      b: 0.006,
    });
  });
  it('compares each mounted term and checks the production subtotal without adding it twice', () => {
    const terms = {
      getWeightEngine: 45,
      getWeightWeapon: 3,
      getWeightAmmo: 2,
      getWeightMiscEquip: 0,
    };
    const members = ['getWeightWeapon', 'getWeightAmmo', 'getWeightMiscEquip'];
    const a = measure({
      terms,
      ours: {
        terms: { ...terms, getWeightWeapon: 3.001, getWeightAmmo: 1.999 },
        subtotals: { mountedEquipment: { members, ours: 5 } },
      },
    });
    expect(a.result).toMatchObject({
      findings: 2,
      firstFinding: 'mass.term.getWeightWeapon',
    });
    expect(a.get('mass.term.getWeightAmmo')?.status).toBe('different');
    expect(a.get('mass.subtotal.mountedEquipment')).toMatchObject({
      expected: 5,
      actual: 5,
      inputs: {
        getWeightWeapon: 3.001,
        getWeightAmmo: 1.999,
        getWeightMiscEquip: 0,
      },
      status: 'exact',
    });
    expect(a.get('mass.local.sum')?.inputs).toEqual({
      ...terms,
      getWeightWeapon: 3.001,
      getWeightAmmo: 1.999,
    });
    expect(a.get('mass.total')?.status).toBe('exact');
  });
  it('detects a stale equipment subtotal even when every component and the completed mass agree', () => {
    const a = measure({
      ours: {
        subtotals: {
          components: {
            members: ['getWeightEngine', 'getWeightArmor'],
            ours: 50.001,
          },
        },
      },
    });
    expect(a.result).toMatchObject({
      findings: 1,
      firstFinding: 'mass.subtotal.components',
    });
    expect(a.get('mass.subtotal.components')).toMatchObject({
      policy: 'binary64',
      expected: 50,
      actual: 50.001,
    });
  });
  it.each([
    [[], 'invalid'],
    [['getWeightEngine', 'getWeightEngine'], 'invalid'],
    [['getWeightEngine', 'unknown'], 'missing'],
  ] as const)(
    'rejects an incomplete or ambiguous subtotal with members %j',
    (members, status) => {
      const a = measure({
        ours: { subtotals: { sample: { members, ours: 10 } } },
      });
      expect(a.get('mass.subtotal.sample')?.status).toBe(status);
      expect(a.result.findings).toBe(1);
    },
  );
  it('flags overlap and unobserved group members rather than awarding multiple credits', () => {
    const a = measure({
      ours: {
        terms: {},
        groups: {
          a: { members: ['getWeightEngine'], ours: 10 },
          b: { members: ['getWeightEngine', 'notInJava'], ours: 10 },
        },
      },
    });
    expect(a.get('mass.group.a')?.reason).toMatch(/overlap/i);
    expect(a.get('mass.group.b')?.reason).toMatch(/notInJava/);
    expect(a.result.findings).toBeGreaterThan(0);
  });
  it('preserves zero, missing, invalid and local-only evidence separately', () => {
    const a = measure({
      ours: {
        terms: { getWeightEngine: NaN, unreported: 0 },
        gaps: { getWeightArmor: 'no plates' },
      },
      slots: 78.001,
    });
    expect(a.get('mass.term.getWeightEngine')?.status).toBe('invalid');
    expect(a.get('mass.term.getWeightArmor')).toMatchObject({
      status: 'missing',
      reason: 'no plates',
    });
    expect(a.get('mass.term.unreported')).toMatchObject({
      status: 'missing',
      actual: 0,
      expected: null,
    });
    expect(a.get('quantity.criticalSlots')?.status).toBe('invalid');
    expect(JSON.parse(JSON.stringify(a.stages))).toEqual(a.stages);
  });
  it('carries the invalid reference unit through the trace', () => {
    const a = measure({ armorUnit: 't' });
    expect(a.get('quantity.armorPoints')).toMatchObject({
      unit: 'points',
      status: 'invalid',
      reason: expect.stringContaining('expected points'),
    });
  });
  it('exposes simultaneous errors in both reported rounded totals', () => {
    const a = measure({ rounded: 50.5 });
    for (const side of ['java', 'local'])
      expect(a.get('mass.' + side + '.rounding')).toMatchObject({
        status: 'different',
        expected: 50,
        actual: 50.5,
      });
    expect(a.get('quantity.weightRounded')?.status).toBe('exact');
  });
  it.each([
    ['TestSupportVehicle', 4.999, 4.9982, 4.999, 4.999],
    ['TestSupportVehicle', 5, 5.001, 5.5, 5],
    ['TestSupportVehicle', 5, 5.005, 5.5, 5.01],
    ['TestAero', 50, 49.75, 50, 49.75],
    ['TestAero', 50, 50.001, 50.5, 50],
    ['TestSmallCraft', 150, 150.005, 150.5, 150.01],
    ['TestAdvancedAerospace', 10000, 10000.00001, 10000, 10000],
    ['TestBattleArmor', 2, 1.9964, 1.996, undefined],
    ['TestProtoMek', 5, 5.0032, 5.003, undefined],
    ['TestInfantry', 1.5, 1.006, 1.5, 1.5],
    ['TestTank', 50, 50.004, 50.5, undefined],
  ] as const)(
    'reconstructs %s rules at %s t without feeding the local balance into Java',
    (verifierClass, design, exact, rounded, chargedTotal) => {
      const a = measure({
        verifierClass,
        design,
        terms: { payload: exact },
        exact,
        rounded,
        ours: { chargedTotal },
      });
      expect(a.result.findings).toEqual(0);
      expect(a.get('mass.java.rounding')?.expected).toBe(rounded);
      if (chargedTotal !== undefined)
        expect(a.get('mass.local.charge')).toMatchObject({
          actual: chargedTotal,
          expected: chargedTotal,
        });
    },
  );
  // Kilogram-standard families must expose 1 kg errors in mass.total rather than
  // hiding them under 0.01 t rounding. MegaMek 48fcb2f64a1b: RoundWeight.java:84-88,
  // TestSupportVehicle.java:756-775, TestBattleArmor.java:1293-1314,
  // TestProtoMek.java:170-173 and TestEntity.java:2069-2078.
  it.each([
    ['TestSupportVehicle', 4.999, 5],
    ['TestSupportVehicle', 2.263, 2.264],
    ['TestSupportVehicle', 4.054, 4.055],
    ['TestBattleArmor', 0.75, 0.751],
    ['TestBattleArmor', 3, 3.001],
    ['TestProtoMek', 2, 2.001],
    ['TestProtoMek', 5, 5.001],
  ] as const)(
    'exposes a one-kilogram error in mass.total and quantities for kg-standard %s (%s -> %s)',
    (verifierClass, reference, changed) => {
      const a = measure({
        verifierClass,
        terms: { payload: reference },
        exact: reference,
        rounded: reference,
        design: reference,
        ours: {
          terms: { payload: changed },
          total: changed,
          roundedTotal: changed,
          chargedTotal: changed,
        },
      });
      expect(a.get('mass.total')).toMatchObject({
        policy: 'binary64',
        status: 'different',
        expected: reference,
        actual: changed,
        decisionDelta: changed - reference,
      });
      expect(a.result.firstFinding).toBe('mass.term.payload');
      for (const key of ['weightExact', 'weightRounded']) {
        expect(a.get('quantity.' + key)).toMatchObject({
          expected: reference,
          actual: changed,
          policy: 'binary64',
          status: 'different',
        });
      }
    },
  );

  it.each([
    ['TestSupportVehicle', 4.999, 4.999 + 1e-15],
    ['TestBattleArmor', 0.3, 0.1 + 0.2],
    ['TestProtoMek', 2, 2 + 1e-15],
  ] as const)(
    'distinguishes floating-point representation noise from 1 kg errors for %s',
    (verifierClass, reference, noisy) => {
      const a = measure({
        verifierClass,
        terms: { payload: reference },
        exact: reference,
        rounded: reference,
        design: reference,
        ours: {
          terms: { payload: noisy },
          total: noisy,
          roundedTotal: reference,
          chargedTotal: reference,
        },
      });
      expect(a.get('mass.total')).toMatchObject({
        policy: 'binary64',
        status: 'floating-point',
        decisionDelta: 0,
      });
      expect(a.result.findings).toBe(0);
    },
  );

  it.each([
    ['TestTank', 4, 4.004, 4.003, 4.5],
    ['TestTank', 50, 50.004, 50.003, 50.5],
    ['TestSupportVehicle', 5, 5.004, 5.003, 5.5],
    ['TestAero', 50, 50.004, 50.003, 50.5],
    ['TestSmallCraft', 150, 150.004, 150.003, 150.5],
    ['TestAdvancedAerospace', 10000, 10000.004, 10000.003, 10000.5],
  ] as const)(
    'preserves ton-standard hundredths on mass.total for %s at %s t without hiding raw term findings',
    (verifierClass, design, reference, changed, rounded) => {
      const a = measure({
        verifierClass,
        design,
        terms: { payload: reference },
        exact: reference,
        rounded,
        ours: {
          terms: { payload: changed },
          total: changed,
          roundedTotal: rounded,
          chargedTotal: design,
        },
      });
      expect(a.get('mass.total')).toMatchObject({
        policy: 'tonnage',
        status: 'rounding',
        decisionDelta: 0,
      });
      expect(a.get('mass.term.payload')?.status).toBe('different');
      expect(a.get('quantity.weightExact')?.status).toBe('different');
    },
  );

  it('maps verifier classes to unit-weight contexts without misidentifying combat vehicles as support', () => {
    expect(overweightContextForVerifier('TestSupportVehicle')).toEqual({
      unitType: UnitType.SUPPORT_VEHICLE,
      isSupportVehicle: true,
    });
    expect(overweightContextForVerifier('TestTank')).toEqual({
      unitType: UnitType.VEHICLE,
      isSupportVehicle: false,
    });
    expect(overweightContextForVerifier('TestBattleArmor')).toEqual({
      unitType: UnitType.BATTLE_ARMOR,
    });
    expect(overweightContextForVerifier('TestProtoMek')).toEqual({
      unitType: UnitType.PROTOMECH,
    });
    expect(overweightContextForVerifier('TestMek')).toEqual({
      unitType: UnitType.BATTLEMECH,
    });
    expect(overweightContextForVerifier('TestAero')).toEqual({
      unitType: UnitType.AEROSPACE,
    });
    expect(overweightContextForVerifier('TestSmallCraft')).toEqual({
      unitType: UnitType.SMALL_CRAFT,
    });
    expect(overweightContextForVerifier('TestAdvancedAerospace')).toEqual({
      unitType: UnitType.JUMPSHIP,
    });
    expect(overweightContextForVerifier('UnknownClass')).toEqual({});

    expect(
      getMaxOverweight(overweightContextForVerifier('TestSupportVehicle')),
    ).toBe(0);
    expect(getMaxOverweight(overweightContextForVerifier('TestTank'))).toBe(0);
    expect(getMaxOverweight(overweightContextForVerifier('TestMek'))).toBe(0);
    expect(getMaxOverweight(overweightContextForVerifier('TestProtoMek'))).toBe(
      0,
    );
    expect(
      getMaxOverweight(overweightContextForVerifier('TestBattleArmor')),
    ).toBe(0.25);
    expect(getMaxOverweight(overweightContextForVerifier('TestAero'))).toBe(
      0.25,
    );
    expect(
      getMaxOverweight(overweightContextForVerifier('TestSmallCraft')),
    ).toBe(0.25);
    expect(
      getMaxOverweight(overweightContextForVerifier('TestAdvancedAerospace')),
    ).toBe(0.25);
    expect(getMaxOverweight(overweightContextForVerifier('UnknownClass'))).toBe(
      0,
    );

    expect(isKilogramVerifier('TestSupportVehicle', 4.999)).toBe(true);
    expect(isKilogramVerifier('TestSupportVehicle', 5)).toBe(false);
    expect(isKilogramVerifier('TestSupportVehicle', 0)).toBe(false);
    expect(isKilogramVerifier('TestSupportVehicle', undefined)).toBe(false);
    expect(isKilogramVerifier('TestTank', 4.999)).toBe(false);
    expect(isKilogramVerifier('TestBattleArmor', 4)).toBe(true);
    expect(isKilogramVerifier('TestProtoMek', 5)).toBe(true);
    expect(isKilogramVerifier('TestMek', 4)).toBe(false);
    expect(isKilogramVerifier('TestAero', 4)).toBe(false);
    expect(isKilogramVerifier('TestInfantry', 1.5)).toBe(false);

    // Integration with shared assessWeightWithAllowance(used, design, allowance, context):
    expect(
      assessWeightWithAllowance(
        5,
        4.999,
        0,
        overweightContextForVerifier('TestSupportVehicle'),
      ),
    ).toMatchObject({
      allocated: 5,
      design: 4.999,
      remaining: -0.001,
      excess: 0.001,
      overweight: true,
    });
    expect(
      assessWeightWithAllowance(
        5.004,
        5,
        0,
        overweightContextForVerifier('TestSupportVehicle'),
      ),
    ).toMatchObject({
      allocated: 5,
      design: 5,
      remaining: 0,
      excess: 0,
      overweight: false,
    });
    expect(
      assessWeightWithAllowance(
        4.004,
        4,
        0,
        overweightContextForVerifier('TestTank'),
      ),
    ).toMatchObject({
      allocated: 4,
      design: 4,
      remaining: 0,
      excess: 0,
      overweight: false,
    });
    expect(
      assessWeightWithAllowance(
        2.001,
        2,
        0,
        overweightContextForVerifier('TestProtoMek'),
      ),
    ).toMatchObject({
      allocated: 2.001,
      design: 2,
      excess: 0.001,
      overweight: true,
    });
    expect(
      assessWeightWithAllowance(
        3.251,
        3,
        0.25,
        overweightContextForVerifier('TestBattleArmor'),
      ),
    ).toMatchObject({
      allocated: 3.251,
      design: 3,
      limit: 3.25,
      excess: 0.001,
      overweight: true,
    });
    expect(
      assessWeightWithAllowance(
        3.25,
        3,
        0.25,
        overweightContextForVerifier('TestBattleArmor'),
      ),
    ).toMatchObject({
      allocated: 3.25,
      design: 3,
      limit: 3.25,
      excess: 0,
      overweight: false,
    });
  });

  it('retains the native ceiling and catches an accidental half-ton charge', () => {
    const a = measure({
      terms: { payload: 50.001 },
      exact: 50.001,
      rounded: 50.5,
      verifierClass: 'TestAero',
      ours: { chargedTotal: 50.5 },
    });
    expect(a.get('mass.local.charge')).toMatchObject({
      actual: 50.5,
      expected: 50,
      status: 'different',
    });
    expect(a.get('mass.local.rounding')?.status).toBe('exact');
  });
  it('requires the actual local charge when a separate final rule applies', () => {
    expect(
      measure({ verifierClass: 'TestAero' }).get('mass.local.charge')?.status,
    ).toBe('missing');
    expect(
      measure({
        verifierClass: 'TestInfantry',
        design: 2,
        terms: { payload: 1.5004 },
        exact: 1.5004,
        rounded: 1.5,
      }).get('mass.local.charge')?.status,
    ).toBe('missing');
  });
  it('separates TestInfantry raw Java weightDesign from local carryingTons at 1.5000000000000002 and 1.5004', () => {
    // 1.5000000000000002: Java weightDesign = 2 (ceilVerifierHalfTon),
    // Java/local weightRounded = 1.5, local carrying charge = 1.5 (ceilToHalfTon).
    const boundary = measure({
      verifierClass: 'TestInfantry',
      design: 2,
      terms: { payload: 1.5000000000000002 },
      exact: 1.5000000000000002,
      rounded: 1.5,
      ours: { chargedTotal: 1.5 },
    });
    expect(boundary.result.findings).toEqual(0);
    expect(boundary.get('mass.java.design')).toMatchObject({
      status: 'exact',
      expected: 2,
      actual: 2,
    });
    expect(boundary.get('mass.local.design')).toMatchObject({
      status: 'exact',
      expected: 2,
      actual: 2,
    });
    expect(boundary.get('mass.local.rounding')).toMatchObject({
      status: 'exact',
      expected: 1.5,
      actual: 1.5,
    });
    expect(boundary.get('mass.local.charge')).toMatchObject({
      status: 'exact',
      expected: 1.5,
      actual: 1.5,
    });
    // Catches leaking raw Java weightDesign (2) into local carrying charge.
    expect(
      measure({
        verifierClass: 'TestInfantry',
        design: 2,
        terms: { payload: 1.5000000000000002 },
        exact: 1.5000000000000002,
        rounded: 1.5,
        ours: { chargedTotal: 2 },
      }).get('mass.local.charge'),
    ).toMatchObject({ status: 'different', expected: 1.5, actual: 2 });

    // 1.5004: real +400 g overage -> weightRounded = 1.5, weightDesign = 2,
    // local carrying charge = 2.
    const overage = measure({
      verifierClass: 'TestInfantry',
      design: 2,
      terms: { payload: 1.5004 },
      exact: 1.5004,
      rounded: 1.5,
      ours: { chargedTotal: 2 },
    });
    expect(overage.result.findings).toEqual(0);
    expect(overage.get('mass.local.design')).toMatchObject({
      status: 'exact',
      expected: 2,
      actual: 2,
    });
    expect(overage.get('mass.local.rounding')).toMatchObject({
      status: 'exact',
      expected: 1.5,
      actual: 1.5,
    });
    expect(overage.get('mass.local.charge')).toMatchObject({
      status: 'exact',
      expected: 2,
      actual: 2,
    });
    // Catches falling back to weightRounded (1.5) for local carrying charge.
    expect(
      measure({
        verifierClass: 'TestInfantry',
        design: 2,
        terms: { payload: 1.5004 },
        exact: 1.5004,
        rounded: 1.5,
        ours: { chargedTotal: 1.5 },
      }).get('mass.local.charge'),
    ).toMatchObject({ status: 'different', expected: 2, actual: 1.5 });
  });
  it('captures raw Java weightDesign/weightRounded/weightExact while auditing local carryingTons on real Infantry BLKs', () => {
    const cases = [
      {
        path: 'infantry/boundary-paratroopers.blk',
        expectedExact: 1.5000000000000002,
        expectedCarrying: 1.5,
        content: [
          '<UnitType>',
          'Infantry',
          '</UnitType>',
          '<Name>',
          'Boundary Paratroopers',
          '</Name>',
          '<Model>',
          'Probe',
          '</Model>',
          '<year>',
          '3050',
          '</year>',
          '<type>',
          'IS Level 3',
          '</type>',
          '<motion_type>',
          'Leg',
          '</motion_type>',
          '<Troopers Equipment>',
          'AntiMekGear',
          '</Troopers Equipment>',
          '<squad_size>',
          '5',
          '</squad_size>',
          '<squadn>',
          '2',
          '</squadn>',
          '<Primary>',
          'InfantryAssaultRifle',
          '</Primary>',
          '<specialization>',
          '512',
          '</specialization>',
        ].join('\n'),
      },
      {
        path: 'infantry/real-overage-beast.blk',
        expectedExact: 1.5004,
        expectedCarrying: 2,
        content: [
          '<UnitType>',
          'Infantry',
          '</UnitType>',
          '<Name>',
          'Real Overage Beast Probe',
          '</Name>',
          '<Model>',
          'Probe',
          '</Model>',
          '<year>',
          '3050',
          '</year>',
          '<type>',
          'IS Level 3',
          '</type>',
          '<motion_type>',
          'Beast:Custom:ProbeMount,LARGE,1.3004,3,INF_LEG,0,0,1.0,0,0,0',
          '</motion_type>',
          '<squad_size>',
          '1',
          '</squad_size>',
          '<squadn>',
          '1',
          '</squadn>',
          '<Primary>',
          'InfantryAssaultRifle',
          '</Primary>',
        ].join('\n'),
      },
    ];
    for (const c of cases) {
      const bytes = Buffer.from(c.content, 'utf8');
      const censusWeights = captureConstructionWeights(
        { path: c.path },
        bytes,
        false,
      );
      expect('failure' in censusWeights).toBe(false);
      if ('failure' in censusWeights) continue;
      // Existing census semantics: raw Java values preserved, chargedTotal omitted when audit=false.
      expect(censusWeights.total).toBe(c.expectedExact);
      expect(censusWeights.roundedTotal).toBe(1.5);
      expect(censusWeights.personnel?.weightDesign).toBe(2);
      expect(censusWeights.chargedTotal).toBeUndefined();

      const auditWeights = captureConstructionWeights(
        { path: c.path },
        bytes,
        true,
      );
      expect('failure' in auditWeights).toBe(false);
      if ('failure' in auditWeights) continue;
      expect(auditWeights.total).toBe(c.expectedExact);
      expect(auditWeights.roundedTotal).toBe(1.5);
      expect(auditWeights.personnel?.weightDesign).toBe(2);
      expect(auditWeights.chargedTotal).toBe(c.expectedCarrying);

      const quantities = captureConstructionQuantities(
        { path: c.path },
        bytes,
        auditWeights,
      );
      expect('failure' in quantities).toBe(false);
      if ('failure' in quantities) continue;
      const localRow: IComputedRow = {
        path: c.path,
        sha256: 'a'.repeat(64),
        constructionWeights: auditWeights,
        constructionQuantities: quantities,
      };
      const reference = {
        path: c.path,
        sha256: 'a'.repeat(64),
        concreteFamily: 'Infantry',
        battleValue: {
          total: 10,
          aggregates: { defensiveValue: 5, offensiveValue: 5 },
        },
        construction: {
          valid: true,
          verifierClass: 'TestInfantry',
          weightTerms: auditWeights.terms,
          weightTotal: c.expectedExact,
          verifierQuantities: {
            weightExact: { value: c.expectedExact, unit: 't' },
            weightRounded: { value: 1.5, unit: 't' },
            weightDesign: { value: 2, unit: 't' },
            armorPoints: { value: 0, unit: 'points' },
            criticalSlots: {
              value: quantities.values.criticalSlots!,
              unit: 'slots',
            },
          },
        },
      };
      const weight = buildWeightReport([localRow], [reference], ['infantry'])
        .rows[0];
      const quantity = buildQuantityReport(
        [localRow],
        [reference],
        ['infantry'],
      ).rows[0];
      const stages = auditConstruction(weight, quantity);
      expect(summarizeCalculations(stages).findings).toBe(0);
      expect(stages.find((s) => s.id === 'mass.local.design')).toMatchObject({
        status: 'exact',
        expected: 2,
        actual: 2,
      });
      expect(stages.find((s) => s.id === 'mass.local.charge')).toMatchObject({
        status: 'exact',
        expected: c.expectedCarrying,
        actual: c.expectedCarrying,
      });
    }
  });
  it('retains a raw structure counterpart while showing the actual local difference', () => {
    const a = measure({
      terms: { getWeightStructure: 28 },
      exact: 28,
      rounded: 28,
      ours: {
        terms: { getWeightStructure: 27.5 },
        total: 27.5,
        roundedTotal: 27.5,
        verifierStructure: 28,
      },
    });
    expect(a.get('mass.term.getWeightStructure')?.status).toBe('different');
    expect(a.get('mass.verifierStructure')?.status).toBe('exact');
  });
  it('never silently zero-fills missing maps, unknown rules or failed captures', () => {
    const a = measure({
      terms: {},
      exact: 0,
      rounded: 0,
      verifierClass: 'Other',
    });
    expect(a.get('mass.java.sum')?.status).toBe('missing');
    expect(a.get('mass.local.sum')?.status).toBe('missing');
    expect(a.get('mass.java.rounding')?.status).toBe('missing');
    const lost = auditConstruction(
      { ...a.weight, local: { failure: 'parser failed' } },
      a.quantity,
    );
    expect(lost.some((s) => s.reason === 'parser failed')).toBe(true);
  });
});
