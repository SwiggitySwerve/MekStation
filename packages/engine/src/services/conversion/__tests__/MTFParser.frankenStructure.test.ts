/**
 * FrankenMek per-location structure tonnage in the in-app MTF importer.
 * Same rule and cases as the converter (scripts/unit-conversion/__tests__/battlemech.test.ts):
 * MegaMek 48fcb2f6 MtfFile.java:362-411,669-702. Internal points per location
 * come only from calcTotalStructure (Mek.java:1062-1087).
 */
import { mechStructureByLocation } from '@/simulation/runner/UnitHydrationArmor';
import { UnitContract } from '@/types/contracts';
import { calcTotalStructure } from '@/utils/construction/validate-bv-unit-derived';

import { formatStructureLines, getLocationOrder } from '../MTFExportHelpers';
import { MTFExportService } from '../MTFExportService';
import { MTFParserService } from '../MTFParserService';
import fixtures from './MTFParser.pinned-sources.json';
import { withRequiredMtfLines } from './MTFParser.test-helpers';

const GUSTAV = [
  'chassis:Schwerer Gustav',
  'model:',
  'Config:Biped FrankenMek',
  'mass:100',
  'structure:Hybrid',
  'LA structure:IS Endo Steel:65',
  'RA structure:IS Endo Steel:65',
  'LT structure:Standard:100',
  'RT structure:IS Endo Steel:70',
  'CT structure:Standard:100',
  'HD structure:Standard:100',
  'LL structure:Standard:100',
  'RL structure:Standard:100',
];

const importStructure = (text: string) => {
  const parsed = new MTFParserService().parse(withRequiredMtfLines(text));
  if (!parsed.unit) throw new Error(parsed.errors.join('; '));
  return parsed.unit.structure;
};

describe('MTF importer FrankenMek structure tonnage', () => {
  it('retains typed donors, including distinct IS and Clan identities', () => {
    expect(importStructure(GUSTAV.join('\n'))).toMatchObject({
      typeByLocation: {
        LEFT_ARM: 'ENDO_STEEL',
        RIGHT_ARM: 'ENDO_STEEL',
        RIGHT_TORSO: 'ENDO_STEEL',
        CENTER_TORSO: 'STANDARD',
      },
    });
    const text = GUSTAV.join('\n').replace(
      'IS Endo Steel:65',
      'Clan Endo Steel:65',
    );
    expect(importStructure(text)).toMatchObject({
      typeByLocation: { LEFT_ARM: 'ENDO_STEEL_CLAN' },
    });
  });

  it.each(['Unknown Alloy', 'ENDO_STEEL'])(
    'rejects an unknown native donor spelling %s',
    (type) => {
      const parsed = new MTFParserService().parse(
        withRequiredMtfLines(
          GUSTAV.join('\n').replace('IS Endo Steel:65', `${type}:65`),
        ),
      );
      expect(parsed.success).toBe(false);
      expect(parsed.errors.join('; ')).toContain(
        `Unknown structure type for LA: ${type}`,
      );
    },
  );

  it('retains native Standard defaults for missing and scalar Hybrid donors', () => {
    const text =
      'chassis:X\nConfig:Biped FrankenMek\nmass:50\nstructure:Hybrid\nLA structure:35';
    expect(importStructure(text)).toMatchObject({ typeByLocation: {} });
  });

  it('validates optional donor types and leaves old documents unchanged', () => {
    const old = new MTFParserService().parse(
      withRequiredMtfLines('chassis:X\nConfig:Biped\nmass:50'),
    ).unit;
    if (!old) throw new Error('Missing test unit');
    const legacy = UnitContract.parse(old);
    expect(legacy.structure).toEqual({ type: 'STANDARD' });
    const structure = {
      ...old.structure,
      typeByLocation: { LEFT_ARM: 'ENDO_COMPOSITE_CLAN' },
    };
    expect(UnitContract.parse({ ...old, structure }).structure).toEqual(
      structure,
    );
    for (const typeByLocation of [
      { LEFT_ARM: 'Unknown Alloy' },
      { NOT_A_LOCATION: 'STANDARD' },
    ]) {
      expect(
        UnitContract.safeParse({
          ...old,
          structure: { ...old.structure, typeByLocation },
        }).success,
      ).toBe(false);
    }
  });

  it('qualifies unprefixed donor types by chassis while retaining explicit IS types', () => {
    const text =
      'chassis:X\nConfig:Biped FrankenMek\nmass:50\ntechbase:Mixed (Clan Chassis)\nstructure:Hybrid\nLA structure:Endo-Composite:50\nRA structure:IS Endo Steel:50';
    expect(importStructure(text)).toMatchObject({
      typeByLocation: {
        LEFT_ARM: 'ENDO_COMPOSITE_CLAN',
        RIGHT_ARM: 'ENDO_STEEL',
      },
    });
    expect(
      importStructure(
        text
          .replace('structure:Hybrid', 'structure:IS Endo Steel')
          .replace('LA structure:Endo-Composite:50', 'LA structure:35'),
      ),
    ).toMatchObject({ typeByLocation: { LEFT_ARM: 'ENDO_STEEL' } });
  });

  it('keeps each hybrid location tonnage (Schwerer Gustav)', () => {
    expect(importStructure(GUSTAV.join('\n')).locationTonnage).toEqual({
      HEAD: 100,
      CENTER_TORSO: 100,
      LEFT_TORSO: 100,
      RIGHT_TORSO: 70,
      LEFT_ARM: 65,
      RIGHT_ARM: 65,
      LEFT_LEG: 100,
      RIGHT_LEG: 100,
    });
  });

  it('reads plain tonnage values without a type', () => {
    const text =
      'chassis:X\nConfig:Biped FrankenMek\nmass:50\nstructure:Standard\nLA structure:35';
    expect(importStructure(text).locationTonnage).toEqual({ LEFT_ARM: 35 });
  });

  // MtfFile.java:693-701 reads the tonnage with Integer.parseInt.
  it('reads a signed tonnage as Java Integer.parseInt does', () => {
    const text = GUSTAV.join('\n').replace(
      'LA structure:IS Endo Steel:65',
      'LA structure:IS Endo Steel:+5',
    );
    expect(importStructure(text).locationTonnage?.LEFT_ARM).toBe(5);
  });

  it('refuses a tonnage Java cannot parse, naming the line', () => {
    const text = withRequiredMtfLines(
      GUSTAV.join('\n').replace(
        'LA structure:IS Endo Steel:65',
        'LA structure:IS Endo Steel:6.5',
      ),
    );
    const line = text.split('\n').indexOf('LA structure:IS Endo Steel:6.5') + 1;
    expect(new MTFParserService().parse(text).errors).toEqual([
      `line ${line} "LA structure:IS Endo Steel:6.5": LA structure tonnage must be a whole number`,
    ]);
  });

  it('adds nothing for other meks', () => {
    const text = GUSTAV.join('\n').replace('Biped FrankenMek', 'Biped');
    expect(importStructure(text)).toEqual({ type: 'STANDARD' });
  });

  it('gives the pinned Hybrid Rifleman (Sneede II) Java internals of 101', () => {
    // UL-16b oracle: originalInternal 3+20+14+15+10+11+14+14 = 101 at 60 t.
    const source = fixtures.rows.find((row) =>
      row.path.endsWith('(Sneede II).mtf'),
    );
    if (!source) throw new Error('Missing pinned FrankenMek fixture');
    const text = Buffer.from(source.base64, 'base64').toString('utf8');
    expect(
      calcTotalStructure(60, 'Biped', importStructure(text).locationTonnage),
    ).toBe(101);
  });

  it('reads the Sneede II, fights it with those internals and writes it back', () => {
    const source = fixtures.rows.find((row) =>
      row.path.endsWith('(Sneede II).mtf'),
    );
    if (!source) throw new Error('Missing pinned FrankenMek fixture');
    const { unit: definition } = new MTFParserService().parse(
      Buffer.from(source.base64, 'base64').toString('utf8'),
    );
    if (!definition) throw new Error('Expected a parsed unit');
    expect(definition.configuration).toBe('Biped');
    // Mek.java:1062-1135: a 70-ton left arm and a 65-ton left torso.
    expect(
      mechStructureByLocation(60, 'Biped', definition.structure),
    ).toMatchObject({
      left_arm: 11,
      right_arm: 10,
      left_torso: 15,
      right_torso: 14,
    });

    const written = new MTFExportService().export(definition);
    if (!written.content) throw new Error(written.errors.join('; '));
    expect(written.content).toContain('Config:Biped FrankenMek\n');
    expect(importStructure(written.content)).toEqual(definition.structure);
  });

  it('writes the type of each location of a Hybrid structure', () => {
    const structure = importStructure(GUSTAV.join('\n'));
    const lines = formatStructureLines(
      { tonnage: 100, structure },
      getLocationOrder('Biped'),
    );
    expect(lines.slice(0, 5)).toEqual([
      'structure:Hybrid',
      'LA structure:IS Endo Steel:65',
      'RA structure:IS Endo Steel:65',
      'LT structure:IS Standard:100',
      'RT structure:IS Endo Steel:70',
    ]);
  });
});
