import { SeededRandom } from '@/simulation/core/SeededRandom';

import { isPackedText, packText, unpackText } from '../textPacking';

const phrase = 'the same phrase, "quoted" and `ticked` \\ ';

describe('packText', () => {
  it.each([
    ['nothing', ''],
    ['one character', 'x'],
    ['no repeat', 'abcdef'],
    ['a run of one character', 'a'.repeat(10_000)],
    ['quotes, backticks and backslashes', phrase.repeat(50)],
    ['a repeat at the very end', `${phrase}--${phrase}`],
    ['text beyond ASCII', 'Müller 機 🤖 \u2028 \ud800 '.repeat(20)],
    ['a text that looks packed', packText(phrase.repeat(9)).repeat(3)],
  ])('gives back %s', (_what, text) => {
    expect(unpackText(packText(text))).toBe(text);
  });

  it('gives back random mixtures of new and repeated text', () => {
    const random = new SeededRandom(49);
    for (let round = 0; round < 300; round += 1) {
      let text = '';
      while (random.next() < 0.97) {
        const from = random.nextInt(text.length + 1);
        text +=
          random.next() < 0.5
            ? text.slice(from, from + random.nextInt(200))
            : String.fromCharCode(
                random.nextInt(random.nextInt(2) ? 128 : 65536),
              );
      }
      expect(unpackText(packText(text))).toBe(text);
    }
  });

  it('takes a fraction of the room, also once JSON has quoted it', () => {
    const text = JSON.stringify(
      Array.from({ length: 500 }, (_, id) => ({ id, name: 'Gunnery Skill' })),
    );
    expect(JSON.stringify(packText(text)).length).toBeLessThan(text.length / 3);
  });
});

describe('unpackText', () => {
  it('answers null for a text that was not packed or is cut short', () => {
    const packed = packText(phrase.repeat(20));
    expect(isPackedText(packed)).toBe(true);
    expect(unpackText('[]')).toBeNull();
    for (let end = 0; end < packed.length; end += 1)
      expect(unpackText(packed.slice(0, end))).toBeNull();
  });

  it('answers null for a repeat from before the start', () => {
    // Length 6: no characters as they are, then 6 from 5 back, then none.
    expect(unpackText("packed-text-1:(!('!")).toBeNull();
  });
});
