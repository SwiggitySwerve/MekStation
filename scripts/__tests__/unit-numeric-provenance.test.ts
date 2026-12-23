import definitions from '../megameklab-conversion/java-reference/bv-stages.json';
import {
  assertReportProvenanceInvariants,
  classifyBattleValueStageProvenance,
  classifyConstructionStageProvenance,
  emptyProvenanceBreakdown,
  STAGE_PROVENANCE_KINDS,
  type IProvenanceReportShape,
} from '../unit-numeric-provenance';

describe('unit-numeric-provenance classification', () => {
  it('separates construction reference-only Java, copy identity, audit-only comparisons, audit reconstructions, and live production', () => {
    // Reference-only Java self-checks across known and unknown verifier classes.
    for (const id of [
      'mass.java.sum',
      'mass.java.weightExact',
      'mass.java.rounding',
      'mass.java.design',
    ]) {
      expect(classifyConstructionStageProvenance(id, 'TestMek')).toBe(
        'reference-only-java',
      );
      expect(classifyConstructionStageProvenance(id, 'Other')).toBe(
        'reference-only-java',
      );
    }

    // Verbatim copy identities (unit-construction-quantities.ts:508,516).
    expect(
      classifyConstructionStageProvenance('mass.local.weightExact', 'TestAero'),
    ).toBe('projection-copy-identity');
    expect(
      classifyConstructionStageProvenance(
        'mass.local.weightRounded',
        'TestSupportVehicle',
      ),
    ).toBe('projection-copy-identity');

    // A live rounded result can be compared with Java. Reconstructing the
    // rounding locally is a separate audit check for every verifier.
    for (const verifierClass of [
      'TestMek',
      'TestTank',
      'TestSupportVehicle',
      'TestAero',
      'TestSmallCraft',
      'TestAdvancedAerospace',
      'TestBattleArmor',
      'TestProtoMek',
      'TestInfantry',
    ]) {
      expect(
        classifyConstructionStageProvenance(
          'mass.local.rounding',
          verifierClass,
        ),
      ).toBe('audit-only-reconstruction');
      expect(
        classifyConstructionStageProvenance(
          'quantity.weightRounded',
          verifierClass,
        ),
      ).toBe('independent-production');
    }

    // Audit-only verifier structure & criticalSlots across all families.
    expect(
      classifyConstructionStageProvenance('mass.verifierStructure', 'TestMek'),
    ).toBe('audit-only-comparison');
    for (const verifierClass of [
      'TestMek',
      'TestTank',
      'TestSupportVehicle',
      'TestAero',
      'TestProtoMek',
      'TestBattleArmor',
      'TestInfantry',
    ]) {
      expect(
        classifyConstructionStageProvenance(
          'quantity.criticalSlots',
          verifierClass,
        ),
      ).toBe('audit-only-comparison');
    }

    // The editor and the vehicle measurement publish each mounted term.
    for (const key of [
      'getWeightMiscEquip',
      'getWeightWeapon',
      'getWeightAmmo',
      'getWeightPowerAmp',
      'getWeightCarryingSpace',
      'getArmoredComponentWeight',
    ]) {
      expect(
        classifyConstructionStageProvenance(`mass.term.${key}`, 'TestMek'),
      ).toBe('independent-production');
      expect(
        classifyConstructionStageProvenance(`mass.term.${key}`, 'TestTank'),
      ).toBe('independent-production');
    }
    for (const key of [
      'getWeightEngine',
      'getWeightStructure',
      'getWeightControls',
      'getWeightHeatSinks',
      'getWeightArmor',
      'getWeightAllocatedArmor',
      'getWeightMisc',
    ]) {
      expect(
        classifyConstructionStageProvenance(`mass.term.${key}`, 'TestMek'),
      ).toBe('independent-production');
    }

    // Local-vs-local audit reconstructions.
    for (const id of [
      'mass.local.sum',
      'mass.subtotal.mountedEquipment',
      'mass.local.charge',
      'mass.local.design',
    ]) {
      expect(classifyConstructionStageProvenance(id, 'TestInfantry')).toBe(
        'audit-only-reconstruction',
      );
    }

    // Live production comparisons.
    for (const id of [
      'mass.total',
      'mass.group.installed',
      'quantity.weightExact',
      'quantity.weightDesign',
      'quantity.armorPoints',
    ]) {
      expect(classifyConstructionStageProvenance(id, 'TestTank')).toBe(
        'independent-production',
      );
    }

    // Unknown verifier class or unrecognized stage id falls back to unclassified.
    expect(classifyConstructionStageProvenance('mass.total', 'Other')).toBe(
      'unclassified',
    );
    expect(
      classifyConstructionStageProvenance('mass.local.rounding', 'Other'),
    ).toBe('unclassified');
    expect(
      classifyConstructionStageProvenance('quantity.weightRounded', 'Other'),
    ).toBe('unclassified');
    expect(
      classifyConstructionStageProvenance('mass.unrecognized', 'TestMek'),
    ).toBe('unclassified');
  });

  it('separates BV reference-only Java, copy identity, audit-only reconstruction, and live production', () => {
    for (const id of [
      'bv.reconstruct.java.defensiveValue',
      'bv.reconstruct.java.offensiveValue',
      'bv.reconstruct.java.baseBV',
      'bv.reconstruct.java.adjustedBV',
      'bv.reconstruct.java.total',
      'bv.ba.reconstruct.java.squad.averageBV',
      'bv.ba.reconstruct.java.squad.factor',
      'bv.ba.reconstruct.java.squad.baseBV',
      'bv.ba.trooper.2.reconstruct.java.defensiveValue',
      'bv.ba.trooper.2.reconstruct.java.offensiveValue',
      'bv.ba.trooper.2.reconstruct.java.baseBV',
    ]) {
      expect(classifyBattleValueStageProvenance(id, 'battlearmor')).toBe(
        'reference-only-java',
      );
    }

    // BA/Infantry runtimeTotal copies figure.total (vehicle-aero-bv-delta.ts:124,140),
    // whereas BattleMechs invoke the distinct runtime adapter bvAdapter.calculateUnitBV.
    expect(
      classifyBattleValueStageProvenance(
        'bv.auxiliary.runtimeTotal',
        'battlearmor',
      ),
    ).toBe('projection-copy-identity');
    expect(
      classifyBattleValueStageProvenance(
        'bv.auxiliary.runtimeTotal',
        'infantry',
      ),
    ).toBe('projection-copy-identity');
    expect(
      classifyBattleValueStageProvenance(
        'bv.auxiliary.runtimeTotal',
        'battlemechs',
      ),
    ).toBe('independent-production');
    expect(
      classifyBattleValueStageProvenance(
        'bv.auxiliary.handlerTotal',
        'battlearmor',
      ),
    ).toBe('independent-production');

    // Audit-reconstructed local aggregates & intermediates and join guard.
    for (const id of [
      'bv.join',
      'bv.reconstruct.ours.defensiveValue',
      'bv.reconstruct.ours.offensiveValue',
      'bv.reconstruct.ours.total',
      'bv.baseBV',
      'bv.baseBV.rounded',
      'bv.adjustedBV',
      'bv.ba.reconstruct.ours.squad.averageBV',
      'bv.ba.reconstruct.ours.squad.factor',
      'bv.ba.reconstruct.ours.squad.baseBV',
      'bv.ba.trooper.1.reconstruct.ours.defensiveValue',
      'bv.ba.trooper.1.reconstruct.ours.offensiveValue',
      'bv.ba.trooper.1.reconstruct.ours.baseBV',
    ]) {
      expect(classifyBattleValueStageProvenance(id, 'battlearmor')).toBe(
        'audit-only-reconstruction',
      );
    }

    // Independent live-production BV comparisons.
    for (const key of Object.keys(definitions)) {
      expect(
        classifyBattleValueStageProvenance(`bv.stage.${key}`, 'vehicles'),
      ).toBe('independent-production');
    }
    for (const id of [
      'bv.defensiveValue',
      'bv.offensiveValue',
      'bv.total',
      'bv.ba.squad.strength',
      'bv.ba.squad.averageBV',
      'bv.ba.squad.factor',
      'bv.ba.trooper.3.stage.weaponBV',
      'bv.ba.trooper.3.defensiveValue',
      'bv.ba.trooper.3.offensiveValue',
      'bv.ba.trooper.3.baseBV',
      'bv.detail.weapon.LA.#0',
      'bv.unexpectedDetail.ammo.available.SRM:2',
    ]) {
      expect(classifyBattleValueStageProvenance(id, 'battlearmor')).toBe(
        'independent-production',
      );
    }

    // Unknown family or unrecognized stage id falls back to unclassified.
    expect(classifyBattleValueStageProvenance('bv.total', 'unknown')).toBe(
      'unclassified',
    );
    expect(
      classifyBattleValueStageProvenance('bv.stage.notReal', 'vehicles'),
    ).toBe('unclassified');
    expect(classifyBattleValueStageProvenance('bv.mystery', 'vehicles')).toBe(
      'unclassified',
    );
  });

  it('assertReportProvenanceInvariants rejects mismatched sums and leaked independent coverage', () => {
    const mkValid = (): IProvenanceReportShape => {
      const constructionByProv = emptyProvenanceBreakdown();
      constructionByProv['independent-production'].stages = 1;
      constructionByProv['independent-production'].counts.exact = 1;
      constructionByProv['reference-only-java'].stages = 1;
      constructionByProv['reference-only-java'].counts.exact = 1;

      const bvByProv = emptyProvenanceBreakdown();
      bvByProv['independent-production'].stages = 1;
      bvByProv['independent-production'].counts.exact = 1;

      const topByProv = emptyProvenanceBreakdown();
      topByProv['independent-production'].stages = 2;
      topByProv['independent-production'].counts.exact = 2;
      topByProv['reference-only-java'].stages = 1;
      topByProv['reference-only-java'].counts.exact = 1;

      const familyByProv = emptyProvenanceBreakdown();
      familyByProv['independent-production'].stages = 2;
      familyByProv['independent-production'].counts.exact = 2;
      familyByProv['reference-only-java'].stages = 1;
      familyByProv['reference-only-java'].counts.exact = 1;

      const provMap = (kind: (typeof STAGE_PROVENANCE_KINDS)[number]) =>
        Object.fromEntries(
          STAGE_PROVENANCE_KINDS.map((k) => [k, k === kind ? 1 : 0]),
        ) as Record<(typeof STAGE_PROVENANCE_KINDS)[number], number>;

      return {
        rows: 1,
        stages: 3,
        findings: 0,
        byProvenance: topByProv,
        independentCoverage: {
          ...topByProv['independent-production'],
          counts: { ...topByProv['independent-production'].counts },
        },
        construction: {
          rows: 1,
          stages: 2,
          findings: 0,
          counts: {
            exact: 2,
            'floating-point': 0,
            rounding: 0,
            different: 0,
            missing: 0,
            invalid: 0,
          },
          byProvenance: constructionByProv,
          independentCoverage: {
            ...constructionByProv['independent-production'],
            counts: { ...constructionByProv['independent-production'].counts },
          },
          termCoverage: {
            reference: 1,
            compared: 1,
            grouped: 0,
            unavailable: 0,
            fullyComparedRows: 1,
            comparedProduction: 1,
            comparedAuditOnly: 0,
            comparedUnclassified: 0,
            fullyProductionComparedRows: 1,
          },
        },
        battleValue: {
          rows: 1,
          stages: 1,
          findings: 0,
          counts: {
            exact: 1,
            'floating-point': 0,
            rounding: 0,
            different: 0,
            missing: 0,
            invalid: 0,
          },
          byProvenance: bvByProv,
          independentCoverage: {
            ...bvByProv['independent-production'],
            counts: { ...bvByProv['independent-production'].counts },
          },
        },
        byFamily: {
          vehicles: {
            rows: 1,
            stages: 3,
            findings: 0,
            byProvenance: familyByProv,
            independentCoverage: {
              ...familyByProv['independent-production'],
              counts: { ...familyByProv['independent-production'].counts },
            },
          },
        },
        byStage: {
          'mass.total': {
            counts: {
              exact: 1,
              'floating-point': 0,
              rounding: 0,
              different: 0,
              missing: 0,
              invalid: 0,
            },
            provenance: provMap('independent-production'),
          },
          'mass.java.sum': {
            counts: {
              exact: 1,
              'floating-point': 0,
              rounding: 0,
              different: 0,
              missing: 0,
              invalid: 0,
            },
            provenance: provMap('reference-only-java'),
          },
          'bv.total': {
            counts: {
              exact: 1,
              'floating-point': 0,
              rounding: 0,
              different: 0,
              missing: 0,
              invalid: 0,
            },
            provenance: provMap('independent-production'),
          },
        },
      };
    };

    expect(() => assertReportProvenanceInvariants(mkValid())).not.toThrow();

    // Mutate independentCoverage to include the reference-only-java stage -> must throw!
    const valid = mkValid();
    const leaked: IProvenanceReportShape = {
      ...valid,
      independentCoverage: { ...valid.independentCoverage, stages: 3 },
    };
    expect(() => assertReportProvenanceInvariants(leaked)).toThrow(
      /independentCoverage/i,
    );

    // Drop a stage from top byProvenance -> sum no longer matches total -> must throw!
    const dropped = mkValid();
    dropped.byProvenance['reference-only-java'].stages = 0;
    expect(() => assertReportProvenanceInvariants(dropped)).toThrow(/sum/i);

    // Term coverage provenance mismatch -> must throw!
    const badTerms: IProvenanceReportShape = {
      ...valid,
      construction: {
        ...valid.construction,
        termCoverage: {
          ...valid.construction.termCoverage,
          comparedAuditOnly: 1,
        },
      },
    };
    expect(() => assertReportProvenanceInvariants(badTerms)).toThrow(
      /termCoverage/i,
    );
  });
});
