/**
 * Prepared hardpoint generator checks: `checkPreparedHardpoints` agrees with
 * the committed JSON, missing seat sections or approved-body `bodyCuts.json`
 * entries fail naming body and seat, and unknown seats/sections are refused.
 * The up-to-date comparison covers the muzzles recorded in `bodyCuts.json`.
 * @spec openspec/changes/chassis-hardpoint-hierarchy-and-hotswap/specs/unit-sprite-system/spec.md
 * @spec openspec/changes/artist-model-hotswap-no-procedural-fallback/specs/unit-sprite-system/spec.md
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { SectionId } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import { readBodyRecipes } from '../mounts/bodies';
import {
  buildPreparedHardpointTables,
  checkedGalleryUnit,
  checkPreparedHardpoints,
  physicalSectionsForBody,
  PREPARED_HARDPOINTS_FILE,
  readBodyCuts,
  readSeatSections,
  type IBodyCutConfig,
} from '../mounts/hardpoints';

describe('prepared hardpoint generator', () => {
  it('reads a supported configuration directly from a specific canonical unit', () => {
    expect(checkedGalleryUnit('antlion-lk-3d').configuration).toBe(
      MechConfiguration.QUAD,
    );
    expect(checkedGalleryUnit('ares-ars-v1-zeus').configuration).toBe(
      MechConfiguration.TRIPOD,
    );
    expect(() =>
      checkedGalleryUnit('boreas-prime', MechConfiguration.BIPED),
    ).toThrow(/boreas-prime/);
  });

  it('reads real biped actuators and keeps each gallery configuration’s leg chains', () => {
    const cat = physicalSectionsForBody('catapult-cplt-c1');
    expect(cat).toContain(SectionId.LEFT_UPPER_ARM);
    expect(cat).not.toContain(SectionId.LEFT_HAND);
    expect(cat).not.toContain(SectionId.RIGHT_FOREARM);
    const wasp = physicalSectionsForBody('wasp-wsp-1a');
    expect(wasp).toContain(SectionId.LEFT_HAND);
    for (const [id, configuration] of [
      ['antlion-lk-3d', MechConfiguration.QUAD],
      ['boreas-prime', MechConfiguration.QUADVEE],
    ] as const) {
      const quad = physicalSectionsForBody(id, configuration);
      expect(quad).toContain(SectionId.FRONT_LEFT_SHIN);
      expect(quad).toContain(SectionId.REAR_RIGHT_FOOT);
      expect(quad).not.toContain(SectionId.LEFT_UPPER_ARM);
      expect(quad).not.toContain(SectionId.RIGHT_SHOULDER);
      expect(quad).not.toContain(SectionId.LEFT_THIGH);
    }
    const tripod = physicalSectionsForBody(
      'ares-ars-v1-zeus',
      MechConfiguration.TRIPOD,
    );
    expect(tripod).toContain(SectionId.CENTER_SHIN);
    expect(tripod).toContain(SectionId.LEFT_FOOT);
  });

  it('rejects an absent or misidentified reference rather than guessing a body', () => {
    expect(() => physicalSectionsForBody('absent-unit')).toThrow(/absent-unit/);
    expect(() =>
      physicalSectionsForBody('catapult-cplt-c1', MechConfiguration.QUAD),
    ).toThrow(/catapult-cplt-c1/);
  });

  it('rejects a mounting depth for an unknown seat', () => {
    const cuts = readBodyCuts();
    const body = 'catapult-cplt-c1';
    const bad = {
      ...cuts,
      [body]: { ...cuts[body], collarFronts: { phantom: 1 } },
    };
    expect(() =>
      buildPreparedHardpointTables(readBodyRecipes(), readSeatSections(), bad),
    ).toThrow(/collarFronts.*phantom.*catapult-cplt-c1/);
  });

  it('refuses a pod whose own reviewed launcher carrier is missing', () => {
    const recipes = readBodyRecipes().map((recipe) =>
      recipe.body.id !== 'catapult-cplt-c1'
        ? recipe
        : {
            ...recipe,
            seats: recipe.seats.map((seat) =>
              seat.id === 'left-pod' ? { ...seat, allowed: [] } : seat,
            ),
          },
    );
    expect(() =>
      buildPreparedHardpointTables(recipes, readSeatSections()),
    ).toThrow(/launcher face.*catapult-cplt-c1.*left-pod/);
  });

  it('committed preparedHardpoints.json is up to date with recipes, seatSections.json and bodyCuts.json', () => {
    const result = checkPreparedHardpoints();
    expect(result.upToDate).toBe(true);
    expect(result.tables).toHaveLength(5);
  });

  it('writes the muzzles of bodyCuts.json into the Panther table', () => {
    const panther = checkPreparedHardpoints().tables.find(
      (table) => table.chassisId === 'panther-alley-cat-1',
    )!;
    expect(
      panther.hardpoints.flatMap(({ id, muzzle }) =>
        muzzle === undefined ? [] : [[id, muzzle]],
      ),
    ).toEqual([
      ['right-forearm', 21.452],
      ['right-forearm-turned', 21.452],
    ]);
  });

  it('reports the committed JSON as stale when a muzzle is wrong or missing', () => {
    // The committed file is only read. Each wrong one is a copy in a temp
    // directory.
    const committed = readFileSync(PREPARED_HARDPOINTS_FILE, 'utf8');
    const directory = mkdtempSync(join(tmpdir(), 'hardpoints-'));
    try {
      const copy = join(directory, 'preparedHardpoints.json');
      const upToDate = (text: string) => {
        writeFileSync(copy, text);
        return checkPreparedHardpoints(copy).upToDate;
      };
      expect(upToDate(committed)).toBe(true);
      for (const wrong of [
        committed.replace('"muzzle": 21.452', '"muzzle": 21.5'),
        committed.replace(/,\n\s*"muzzle": 21\.452/, ''),
      ]) {
        expect(wrong).not.toBe(committed);
        expect(upToDate(wrong)).toBe(false);
      }
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it('fails and names the body and seat when a seat lacks a section mapping', () => {
    const recipes = readBodyRecipes();
    const sections = JSON.parse(JSON.stringify(readSeatSections())) as Record<
      string,
      Record<string, string>
    >;
    delete sections['wasp-wsp-1l']['right-elbow'];
    expect(() => buildPreparedHardpointTables(recipes, sections)).toThrow(
      /wasp-wsp-1l.*right-elbow/,
    );
  });

  it('fails when seatSections.json names an unknown seat or invalid section', () => {
    const recipes = readBodyRecipes();
    const unknownSeat = JSON.parse(
      JSON.stringify(readSeatSections()),
    ) as Record<string, Record<string, string>>;
    unknownSeat['wasp-wsp-1l']['phantom-seat'] = 'left-torso';
    expect(() => buildPreparedHardpointTables(recipes, unknownSeat)).toThrow(
      /phantom-seat.*wasp-wsp-1l|wasp-wsp-1l.*phantom-seat/,
    );

    const badSection = JSON.parse(JSON.stringify(readSeatSections())) as Record<
      string,
      Record<string, string>
    >;
    badSection['wasp-wsp-1l']['right-elbow'] = 'not-a-section';
    expect(() => buildPreparedHardpointTables(recipes, badSection)).toThrow(
      /not-a-section.*wasp-wsp-1l.*right-elbow|wasp-wsp-1l.*right-elbow/,
    );
  });

  it('fails when an approved body lacks calibrated sectionCuts in bodyCuts.json', () => {
    const recipes = readBodyRecipes();
    const sections = readSeatSections();
    const cuts = JSON.parse(JSON.stringify(readBodyCuts())) as Record<
      string,
      IBodyCutConfig
    >;
    delete cuts['panther-alley-cat-1'];
    expect(() => buildPreparedHardpointTables(recipes, sections, cuts)).toThrow(
      /sectionCuts.*panther-alley-cat-1|panther-alley-cat-1.*sectionCuts/i,
    );
  });

  it('fails when bodyCuts.json names a non-physical section or unknown seat role', () => {
    const recipes = readBodyRecipes();
    const sections = readSeatSections();
    const badCut = JSON.parse(JSON.stringify(readBodyCuts())) as Record<
      string,
      { sectionCuts: { section: string }[] }
    >;
    badCut['catapult-cplt-c1'].sectionCuts.push({
      ...badCut['catapult-cplt-c1'].sectionCuts[0],
      section: 'left-hand',
    });
    expect(() =>
      buildPreparedHardpointTables(
        recipes,
        sections,
        badCut as unknown as Record<string, IBodyCutConfig>,
      ),
    ).toThrow(/left-hand.*catapult-cplt-c1/);

    const badRole = JSON.parse(JSON.stringify(readBodyCuts())) as Record<
      string,
      { seatRoles?: Record<string, string> }
    >;
    badRole['wasp-wsp-1l'].seatRoles = { 'nonexistent-seat': 'alternate' };
    expect(() =>
      buildPreparedHardpointTables(
        recipes,
        sections,
        badRole as unknown as Record<string, IBodyCutConfig>,
      ),
    ).toThrow(/nonexistent-seat.*wasp-wsp-1l/);
  });
});
