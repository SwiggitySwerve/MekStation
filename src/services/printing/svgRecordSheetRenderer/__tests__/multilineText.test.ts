import { wrapMultilineText } from '../multilineText';

const byLength = (text: string) => text.length;

describe('wrapMultilineText breakWords', () => {
  it('never keeps a hyphen that sits just past the fit', () => {
    // "abcde" fits width 5; the hyphen is the sixth character, so the word
    // breaks after its last fitting character, not after the hyphen.
    expect(wrapMultilineText('abcde-fgh', 5, byLength, true)).toEqual([
      'abcde',
      '-fgh',
    ]);
  });

  it('breaks after the last hyphen that fits', () => {
    expect(wrapMultilineText('ab-cdefgh', 5, byLength, true)).toEqual([
      'ab-',
      'cdefg',
      'h',
    ]);
  });

  it('emits an overwide word whole without breakWords, as MegaMekLab does', () => {
    expect(wrapMultilineText('abcde-fgh ij', 5, byLength)).toEqual([
      'abcde-fgh ',
      'ij',
    ]);
  });
});
