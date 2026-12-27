import { parseUnitFields } from '@/pages-modules/units/detail.parse';

function project(parsedData: Record<string, unknown>) {
  return parseUnitFields({ parsedData });
}

describe('saved detail weapon quirk projection', () => {
  it('retains exact unknown IDs, source key order, legacy names and repeats', () => {
    const weaponQuirks = {
      'RT:8:Unknown:Weapon': ['unknown_native', 'unknown_native'],
      'RT:2:Unknown:Weapon': ['other_unknown'],
      'Legacy Name': ['legacy_unknown'],
    };
    const result = project({ weaponQuirks, quirks: ['unit_unknown'] });
    expect(result.weaponQuirks).toEqual(weaponQuirks);
    expect(Object.keys(result.weaponQuirks ?? {})).toEqual(
      Object.keys(weaponQuirks),
    );
    expect(result.quirks).toEqual(['unit_unknown']);
  });

  it.each([
    undefined,
    null,
    [],
    'accurate',
    { 'NOS:0:PPC': 'accurate' },
    { 'NOS:0:PPC': [1] },
  ])('does not project malformed optional maps (%s)', (weaponQuirks) => {
    expect(project({ weaponQuirks }).weaponQuirks).toBeUndefined();
  });

  it('preserves valid empty maps and lists for the presentation owner', () => {
    expect(project({ weaponQuirks: {} }).weaponQuirks).toEqual({});
    expect(project({ weaponQuirks: { 'NOS:0:PPC': [] } }).weaponQuirks).toEqual(
      {
        'NOS:0:PPC': [],
      },
    );
  });
});
