/** A stretch of the notes: the same in both saves, or what each has there. */
export type NotePassage =
  | { both: string }
  | { both?: undefined; browser: string; server: string };

/** Beyond this many pairs of sentences the middle is shown as one difference. */
const MAX_PAIRS = 250_000;

const wordsOf = (text: string): string => text.trim().replace(/\s+/g, ' ');

/** Sentences and lines, each with the space after it. Blank ones are dropped. */
function sentencesOf(text: string): string[] {
  return (text.match(/[\s\S]*?(?:[.!?]\s+|\n\s*|$)/g) ?? []).filter((part) =>
    part.trim(),
  );
}

/** How many leading items of both lists are equal. */
function sharedStart(a: readonly string[], b: readonly string[]): number {
  const end = Math.min(a.length, b.length);
  let count = 0;
  while (count < end && wordsOf(a[count]) === wordsOf(b[count])) count++;
  return count;
}

/**
 * Lines up two notes by whole sentences, so text that both saves have is there
 * once. Only the spacing can differ inside a passage called the same.
 */
export function compareNotes(browser: string, server: string): NotePassage[] {
  const here = sentencesOf(browser);
  const there = sentencesOf(server);
  const start = sharedStart(here, there);
  const end = sharedStart(
    here.slice(start).reverse(),
    there.slice(start).reverse(),
  );
  const a = here.slice(start, here.length - end);
  const b = there.slice(start, there.length - end);
  const left = a.map(wordsOf);
  const right = b.map(wordsOf);

  // longest[i][j]: how many sentences a from i and b from j can share, in order.
  const align = a.length * b.length <= MAX_PAIRS;
  const longest = align
    ? Array.from({ length: a.length + 1 }, () =>
        new Array<number>(b.length + 1).fill(0),
      )
    : [];
  if (align)
    for (let i = a.length - 1; i >= 0; i--)
      for (let j = b.length - 1; j >= 0; j--)
        longest[i][j] =
          left[i] === right[j]
            ? longest[i + 1][j + 1] + 1
            : Math.max(longest[i + 1][j], longest[i][j + 1]);

  const passages: NotePassage[] = [];
  const add = (next: NotePassage) => {
    const last = passages.at(-1);
    if (last?.both !== undefined && next.both !== undefined)
      last.both += next.both;
    else if (last && last.both === undefined && next.both === undefined) {
      last.browser += next.browser;
      last.server += next.server;
    } else passages.push(next);
  };
  here.slice(0, start).forEach((both) => add({ both }));
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (align && i < a.length && j < b.length && left[i] === right[j]) {
      add({ both: a[i] });
      i++;
      j++;
    } else if (
      j === b.length ||
      (i < a.length && (!align || longest[i + 1][j] >= longest[i][j + 1]))
    )
      add({ browser: a[i++], server: '' });
    else add({ browser: '', server: b[j++] });
  }
  here.slice(here.length - end).forEach((both) => add({ both }));
  return passages;
}

/** The words around a difference that both texts share, and the rest of `own`. */
export function splitAtDifference(
  own: string,
  other: string,
): { before: string; changed: string; after: string } {
  const a = own.match(/\S+\s*/g) ?? [];
  const b = other.match(/\S+\s*/g) ?? [];
  const start = sharedStart(a, b);
  const end = sharedStart(a.slice(start).reverse(), b.slice(start).reverse());
  return {
    before: a.slice(0, start).join(''),
    changed: a.slice(start, a.length - end).join(''),
    after: a.slice(a.length - end).join(''),
  };
}
