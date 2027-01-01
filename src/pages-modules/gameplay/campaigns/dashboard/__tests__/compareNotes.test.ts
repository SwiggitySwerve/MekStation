import { compareNotes, splitAtDifference } from '../compareNotes';

const words = (text: string) => text.trim().replace(/\s+/g, ' ');

describe('compareNotes', () => {
  it('finds what is shared between two separate changes', () => {
    expect(
      compareNotes('One. Two. Three. Four.', 'One. 2. Three. Four. Five.'),
    ).toEqual([
      { both: 'One. ' },
      { browser: 'Two. ', server: '2. ' },
      { both: 'Three. Four.' },
      { browser: '', server: 'Five.' },
    ]);
  });

  it('keeps every word of both notes, in order, and never the same side by side', () => {
    // Every pair of notes of up to five sentences out of two, repeats included.
    const notes = [''];
    for (const note of notes)
      if (note.length < 15) notes.push(`${note}A. `, `${note}B\n `);
    for (const browser of notes)
      for (const server of notes) {
        const passages = compareNotes(browser, server);
        const side = (own: 'browser' | 'server') =>
          words(
            passages
              .map((part) => (part.both !== undefined ? part.both : part[own]))
              .join(' '),
          );
        expect([side('browser'), side('server')]).toEqual([
          words(browser),
          words(server),
        ]);
        for (const part of passages)
          if (part.both === undefined && part.browser)
            expect(words(part.browser)).not.toBe(words(part.server));
      }
  });

  it('answers at once for notes with thousands of different lines', () => {
    const lines = (name: string) =>
      Array.from({ length: 3000 }, (_, line) => `${name} ${line}\n`).join('');
    const passages = compareNotes(
      `Start.\n${lines('here')}End.`,
      `Start.\n${lines('there')}End.`,
    );
    expect(passages).toHaveLength(3);
    expect(passages[1]).toEqual({
      browser: lines('here'),
      server: lines('there'),
    });
  });

  it('splits a text around its difference without losing a character', () => {
    expect(
      splitAtDifference(
        'Hold ridge 214 until dawn.',
        'Hold ridge 241 until dawn.',
      ),
    ).toEqual({ before: 'Hold ridge ', changed: '214 ', after: 'until dawn.' });
    expect(splitAtDifference('Hold it.', 'Hold it. Hold it.')).toEqual({
      before: 'Hold it.',
      changed: '',
      after: '',
    });
  });
});
