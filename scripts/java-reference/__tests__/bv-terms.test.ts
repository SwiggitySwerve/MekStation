/** The generated BV recording classes and the check that their terms add up. */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { CALCULATORS, reconstructionErrors, writeProbes } from '../bv-terms';

function baseTerms(): Record<string, number> {
  return {
    armorBV: 60,
    structureBV: 0,
    defensiveEquipmentBV: 0,
    explosivePenalty: 0,
    typeModifier: 1,
    defensiveFactor: 1,
    weaponBV: 40,
    ammoBV: 0,
    offensiveEquipmentBV: 0,
    weightBV: 0,
    speedFactor: 1,
    offensiveTypeModifier: 1,
    summaryModifier: 1,
    adjustment: 0,
  };
}

function row() {
  return {
    path: 'vehicles/a.blk',
    battleValue: {
      total: 100,
      terms: baseTerms(),
      aggregates: {
        defensiveValue: 60,
        offensiveValue: 40,
        baseBV: 100,
        adjustedBV: 100,
      },
    } as {
      total: number;
      terms: Record<string, number>;
      aggregates: Record<string, number>;
      termsUnsupported?: string;
    },
  };
}

describe('BV term reconstruction', () => {
  it('accepts matching terms', () => {
    expect(reconstructionErrors([row()])).toEqual([]);
  });

  it.each([
    ['armorBV', 59, 'reconstruction defensiveValue'],
    ['weaponBV', Number.NaN, 'nonfinite weaponBV'],
    ['summaryModifier', 2, 'reconstruction baseBV'],
    ['adjustment', 1, 'reconstruction adjustedBV'],
  ])('rejects a changed %s', (key, value, error) => {
    const changed = row();
    changed.battleValue.terms[key] = value;
    expect(reconstructionErrors([changed])).toEqual([
      { path: 'vehicles/a.blk', error },
    ]);
  });

  it('rejects a missing term and an unsupported family', () => {
    const missing = row();
    delete missing.battleValue.terms.ammoBV;
    expect(reconstructionErrors([missing])[0]?.error).toBe("'ammoBV'");
    for (const family of ['vehicles', 'battlearmor', 'infantry', 'protomeks']) {
      const unsupported = row();
      unsupported.path = `${family}/a.blk`;
      unsupported.battleValue.termsUnsupported = 'deferred';
      expect(reconstructionErrors([unsupported])[0]?.error).toBe(
        'unexpected unsupported family',
      );
    }
  });

  it('writes a native probe for every calculator', () => {
    const directory = mkdtempSync(path.join(tmpdir(), 'probes-'));
    try {
      expect(writeProbes(directory)).toHaveLength(CALCULATORS.length);
      for (const family of ['ProtoMek', 'Infantry', 'BattleArmor']) {
        const code = readFileSync(
          path.join(directory, `Trace${family}BVCalculator.java`),
          'utf8',
        );
        expect(code).toContain(`extends ${family}BVCalculator`);
        expect(code).toContain('super.processWeapons()');
      }
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it('reconstructs each trooper and the squad factor', () => {
    const squad = row();
    squad.path = 'battlearmor/a.blk';
    const t = squad.battleValue.terms;
    const trooper = {
      ...t,
      defensiveValue: 60,
      offensiveValue: 40,
      baseBV: 100,
    };
    for (let index = 1; index <= 4; index += 1)
      for (const [key, value] of Object.entries(trooper))
        t[`trooper.${index}.${key}`] = value;
    Object.assign(t, {
      'squad.strength': 4,
      'squad.averageBV': 100,
      'squad.factor': 5.2,
      summaryModifier: 5.2,
    });
    Object.assign(squad.battleValue, { total: 520 });
    Object.assign(squad.battleValue.aggregates, {
      baseBV: 520,
      adjustedBV: 520,
    });
    expect(reconstructionErrors([squad])).toEqual([]);
    for (const key of [
      'trooper.2.armorBV',
      'trooper.3.baseBV',
      'squad.factor',
      'squad.averageBV',
    ]) {
      const original = t[key] ?? 0;
      t[key] = original + 1;
      expect(reconstructionErrors([squad])).toHaveLength(1);
      t[key] = original;
    }
    const baseBV = t['trooper.2.baseBV'] ?? 0;
    t['trooper.2.baseBV'] = baseBV + 1;
    expect(reconstructionErrors([squad])).toEqual([
      { path: 'battlearmor/a.blk', error: 'reconstruction trooper.2.baseBV' },
    ]);
    t['trooper.2.baseBV'] = baseBV;
    for (const key of ['armorBV', 'defensiveValue', 'baseBV'])
      t[`trooper.2.${key}`] = (t[`trooper.2.${key}`] ?? 0) + 1;
    Object.assign(t, {
      'squad.averageBV': 100.25,
      summaryModifier: 5.213,
    });
    Object.assign(squad.battleValue, { total: 521 });
    Object.assign(squad.battleValue.aggregates, {
      baseBV: 521.3,
      adjustedBV: 521,
    });
    expect(reconstructionErrors([squad])).toEqual([]);
    delete t['trooper.2.ammoBV'];
    expect(reconstructionErrors([squad])).toHaveLength(1);
  });
});
