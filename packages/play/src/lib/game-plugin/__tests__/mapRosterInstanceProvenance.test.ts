import {
  isLibraryBackedEnrollment,
  pinSourceVersion,
} from '../mapRosterInstanceProvenance';

describe('library enrollment', () => {
  it('counts a unit with a library ref as library backed and pins a version', () => {
    expect(isLibraryBackedEnrollment({ unitRef: 'atlas-as7-d' })).toBe(true);
    expect(isLibraryBackedEnrollment({})).toBe(false);
    expect(pinSourceVersion(undefined)).toBe(1);
    expect(pinSourceVersion(4)).toBe(4);
  });
});
