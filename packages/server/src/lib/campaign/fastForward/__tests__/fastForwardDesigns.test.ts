/**
 * `prepareFastForwardDesigns` — assigned constructions (task 1.2.2) with
 * injected sources, so each rule is checked without SQLite or the catalog.
 *
 * @spec openspec/changes/preserve-design-and-campaign-unit-identity/specs/unit-entity-model/spec.md
 */

import { describe, expect, it } from '@jest/globals';

import type { AssignedDesignResult } from '@/types/campaign/AssignedDesign';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';

import {
  admitCampaignLaunch,
  readyCanonicalCatalog,
} from '@/lib/campaign/readiness/canonicalCatalogAdmission';

import type { IFastForwardDesignSources } from '../fastForwardDesigns';

import atlas from '../../../../../../../public/data/units/battlemechs/2-star-league/standard/Atlas AS7-D.json';
import { prepareFastForwardDesigns } from '../fastForwardDesigns';

const REF = 'custom-pinned-atlas';

function rosterUnit(unitId: string): IRosterUnitProjection {
  return {
    unitId,
    unitName: unitId,
    unitRef: REF,
    unitSource: 'custom',
    sourceVersion: 1,
  } as IRosterUnitProjection;
}

function sources(
  readAssigned: IFastForwardDesignSources['readAssigned'],
): IFastForwardDesignSources {
  return { readAssigned };
}

function boundCopy(leftArm: number): AssignedDesignResult {
  return {
    kind: 'bound',
    unitSource: 'custom',
    digest: 'a'.repeat(64),
    design: {
      ...atlas,
      id: REF,
      armor: {
        ...atlas.armor,
        allocation: { ...atlas.armor.allocation, LEFT_ARM: leftArm },
      },
    },
  };
}

function leftArmOf(definition: unknown): unknown {
  return (definition as { armor: { allocation: { LEFT_ARM: unknown } } }).armor
    .allocation.LEFT_ARM;
}

describe('prepareFastForwardDesigns', () => {
  it('never admits an unbound twin on the strength of another instance’s copy', () => {
    const twins = ['bound', 'legacy'].map((id) => ({
      ...rosterUnit(id),
      unitSource: 'canonical' as const,
      unitRef: atlas.id,
    }));
    const designs = prepareFastForwardDesigns(
      'campaign-1',
      twins,
      readyCanonicalCatalog([]),
      true,
      sources((_id, unit) =>
        unit.unitId === 'bound'
          ? {
              kind: 'bound',
              unitSource: 'canonical',
              design: atlas as never,
              digest: 'b'.repeat(64),
            }
          : { kind: 'unbound' },
      ),
    );
    const admit = (index: number) =>
      admitCampaignLaunch({
        snapshot: {
          campaignId: 'campaign-1',
          catalog: designs.catalog,
          assignedDesigns: designs.assignedDesigns,
        },
        expected: { campaignId: 'campaign-1' },
        selectedUnits: [twins[index]],
      });
    expect(admit(0).admitted).toBe(true);
    expect(admit(1)).toMatchObject({
      admitted: false,
      blocker: { code: 'canonical_ref_missing' },
    });
  });

  it('reads each instance its own copy, freshly, and admits the ref', async () => {
    const designs = prepareFastForwardDesigns(
      'campaign-1',
      [rosterUnit('a'), rosterUnit('b')],
      readyCanonicalCatalog(['atlas-as7-d']),
      true,
      sources((_campaignId, unit) => boundCopy(unit.unitId === 'a' ? 1 : 2)),
    );
    const read = (id: string) => {
      const copy = designs.readCampaignDesign(rosterUnit(id));
      if (copy.kind !== 'bound') throw new Error('Expected assigned design');
      return copy.design;
    };
    const first = read('a');
    expect(leftArmOf(first)).toBe(1);
    expect(leftArmOf(read('b'))).toBe(2);
    // A consumer mutating its copy cannot reach the next read.
    (
      first as { armor: { allocation: Record<string, number> } }
    ).armor.allocation.LEFT_ARM = 99;
    expect(leftArmOf(read('a'))).toBe(1);
    expect(
      admitCampaignLaunch({
        snapshot: {
          campaignId: 'campaign-1',
          catalog: designs.catalog,
          assignedDesigns: designs.assignedDesigns,
        },
        expected: { campaignId: 'campaign-1' },
        selectedUnits: [rosterUnit('a')],
      }),
    ).toEqual({ admitted: true });
  });

  it('passes the campaign and roster identity to the assignment reader', () => {
    const calls: unknown[] = [];
    prepareFastForwardDesigns(
      'campaign-1',
      [rosterUnit('a')],
      readyCanonicalCatalog([]),
      true,
      sources((campaignId, unit) => {
        calls.push([campaignId, unit]);
        return boundCopy(1);
      }),
    );
    expect(calls).toEqual([
      [
        'campaign-1',
        { unitId: 'a', unitRef: REF, unitSource: 'custom', sourceVersion: 1 },
      ],
    ]);
  });

  it('throws the refusal before returning anything', () => {
    expect(() =>
      prepareFastForwardDesigns(
        'campaign-1',
        [rosterUnit('a')],
        readyCanonicalCatalog([]),
        true,
        sources(() => ({
          kind: 'refused',
          message: 'Assigned design refused.',
        })),
      ),
    ).toThrow('Assigned design refused.');
  });

  it('refuses a bound copy that is not a combat definition', () => {
    expect(() =>
      prepareFastForwardDesigns(
        'campaign-1',
        [rosterUnit('a')],
        readyCanonicalCatalog([]),
        true,
        sources(() => ({
          kind: 'bound',
          unitSource: 'custom',
          digest: 'a'.repeat(64),
          design: { id: 'custom-other' },
        })),
      ),
    ).toThrow(/not a valid combat definition/);
  });

  it('keeps caller-supplied catalogs authoritative', () => {
    const catalog = readyCanonicalCatalog([]);
    const designs = prepareFastForwardDesigns(
      'campaign-1',
      [rosterUnit('a')],
      catalog,
      false,
      sources(() => boundCopy(1)),
    );
    expect(designs.catalog).toBe(catalog);
    expect(designs.assignedDesigns).toBeUndefined();
  });

  it('refuses an assigned family outside combat before returning launch inputs', () => {
    expect(() =>
      prepareFastForwardDesigns(
        'campaign-1',
        [
          {
            ...rosterUnit('a'),
            unitRef: 'infantry:platoon',
            unitSource: 'canonical',
          },
        ],
        readyCanonicalCatalog([]),
        true,
        sources(() => ({
          kind: 'bound',
          unitSource: 'canonical',
          digest: 'a'.repeat(64),
          design: { id: 'platoon', unitType: 'Infantry' } as never,
        })),
      ),
    ).toThrow(/family cannot enter combat/);
  });
});
