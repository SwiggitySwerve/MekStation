/**
 * Pinned MegaMek 48fcb2f64 TestEntity.java:1238-1255,1394-1452,1612-1622,
 * TestSmallCraft.java:579, CompositeTechLevel.java:241-247, BLKFile.java:1965-1995.
 * The unarmed Clan Bus S-7AC carries IS Standard Aerospace. The pinned JVM
 * accepts it at its first available chassis/component year (2425). One year
 * earlier the fast path is unavailable and the armor alone is illegal.
 */
import { BlkParserService } from '@/services/conversion/BlkParserService';
import { assessAerospaceSource } from '@/utils/construction/aerospace/sourceValidation';

import { createSmallCraftHandler } from '../SmallCraftUnitHandler';
import fixtures from './fixtures/source-load-legality.json';

function bus() {
  const fixture = fixtures.nativeValidity.rows.find((row) =>
    row.path.endsWith('/Bus S-7AC.blk'),
  );
  if (!fixture) throw new Error('Missing pinned Bus S-7AC');
  const parsed = new BlkParserService().parse(fixture.content);
  if (!parsed.success) throw new Error('Bus S-7AC did not load');
  return parsed.data.document;
}

describe('advanced craft validation year at the public handler boundary', () => {
  it('checks the opposite armor only when the native technology scan runs', () => {
    const source = bus();
    const handler = createSmallCraftHandler();
    const parsed = handler.parse(source);
    if (!parsed.success) throw new Error('Bus S-7AC did not parse');
    const unit = parsed.data.unit;
    expect(unit.isValid).toBe(true);
    for (const validationYear of [undefined, -1, 0, 2425, 2843]) {
      expect(handler.validate(unit, { validationYear }).errors).toEqual([]);
    }
    const early = handler.validate(unit, { validationYear: 2424 });
    expect(early.errors).toEqual([
      expect.stringMatching(/^Armor is illegal .*IS Standard Aerospace/),
    ]);
    expect(early.isValid).toBe(false);
    expect(unit.isValid).toBe(true);
    expect(assessAerospaceSource(source, 2424).errors).toEqual(early.errors);
  });

  it('keeps a legal same-side hull even before the first available year', () => {
    const source = bus();
    expect(
      assessAerospaceSource(
        {
          ...source,
          rawTags: { ...source.rawTags, armor_tech_level: '2' },
        },
        2000,
      ).errors,
    ).toEqual([]);
  });
});
