/**
 * Packs a text into a shorter one, exactly and at once.
 *
 * For text that must fit in the browser storage, which counts characters, and
 * must be written before a closing page is gone, when `CompressionStream` can
 * no longer answer. Battle logs repeat whole phrases far apart, so a repeat is
 * replaced by its length and its distance, over the whole text. That alone
 * makes a log about as short as deflate does in printable characters.
 *
 * The packed text is a mark, the length of the text, and then in turn: how many
 * characters follow as they are, those characters, how many to repeat and from
 * how far back. It ends after characters that follow as they are. Stored texts
 * outlive the code that wrote them, so another format needs another mark, and
 * this one stays readable.
 */

const MARK = 'packed-text-1:';

/** A shorter repeat would take more room than it saves. */
const MIN_REPEAT = 6;
/** How many earlier places are tried for the longest repeat. */
const TRIES = 16;
const HASH_BITS = 16;
/** A damaged length must not ask for all memory. No browser stores as much. */
const MAX_LENGTH = 2 ** 28;

const QUOTE = 34;
const BACKTICK = 96;
const BACKSLASH = 92;

/** The characters of numbers: 45 digits, then the same 45 with more to follow. */
const DIGITS = Array.from({ length: 92 }, (_, i) => i + 33)
  .filter((code) => code !== QUOTE && code !== BACKSLASH)
  .map((code) => String.fromCharCode(code));
const BASE = DIGITS.length / 2;
/** The place of each character in `DIGITS`, by its code. */
const VALUES: number[] = [];
DIGITS.forEach((char, i) => {
  VALUES[char.charCodeAt(0)] = i;
});

function numberText(value: number): string {
  let text = '';
  let rest = value;
  while (rest >= BASE) {
    text += DIGITS[BASE + (rest % BASE)];
    rest = Math.floor(rest / BASE);
  }
  return text + DIGITS[rest];
}

/**
 * JSON writes a quote as two characters, so the quote and the backtick, which
 * logs do not use, stand for each other in a packed text.
 */
const swapQuotes = (text: string): string =>
  text.replace(/["`]/g, (char) => (char === '"' ? '`' : '"'));

function swapQuote(code: number): number {
  if (code === QUOTE) return BACKTICK;
  return code === BACKTICK ? QUOTE : code;
}

export const isPackedText = (value: unknown): value is string =>
  typeof value === 'string' && value.startsWith(MARK);

/** Whether a packed text may be somewhere inside `text`. */
export const holdsPackedText = (text: string): boolean => text.includes(MARK);

export function packText(text: string): string {
  const { length } = text;
  const codes = codesOf(text);
  const lastStart = length - MIN_REPEAT;
  /** The newest place of each hash, and of each place the one before it. */
  const newest = new Int32Array(1 << HASH_BITS).fill(-1);
  const older = new Int32Array(length);

  const steps = [MARK, numberText(length)];
  let kept = 0;
  let at = 0;
  while (at <= lastStart) {
    let hash = 0;
    for (let i = at; i < at + MIN_REPEAT; i += 1)
      hash = Math.imul(hash ^ codes[i]!, 0x9e3779b1);
    hash >>>= 32 - HASH_BITS;
    let place = newest[hash]!;
    older[at] = place;
    newest[hash] = at;

    let repeat = 0;
    let from = 0;
    for (let tries = TRIES; place >= 0 && tries > 0; tries -= 1) {
      // A place that differs where the best one ended cannot be longer.
      if (codes[place + repeat] === codes[at + repeat]) {
        let same = 0;
        while (at + same < length && codes[place + same] === codes[at + same])
          same += 1;
        if (same > repeat) {
          repeat = same;
          from = place;
        }
      }
      place = older[place]!;
    }
    if (repeat < MIN_REPEAT) {
      at += 1;
      continue;
    }
    steps.push(
      numberText(at - kept),
      swapQuotes(text.slice(kept, at)),
      numberText(repeat),
      numberText(at - from),
    );
    at += repeat;
    kept = at;
  }
  steps.push(numberText(length - kept), swapQuotes(text.slice(kept)));
  return steps.join('');
}

function codesOf(text: string): Uint16Array {
  const codes = new Uint16Array(text.length);
  for (let i = 0; i < codes.length; i += 1) codes[i] = text.charCodeAt(i);
  return codes;
}

/** The text that was packed, or null when `packed` is damaged. */
export function unpackText(packed: string): string | null {
  if (!isPackedText(packed)) return null;
  let at = MARK.length;
  /** The number at `at`, or NaN, which fails every check below. */
  const number = (): number => {
    let value = 0;
    for (let unit = 1; ; unit *= BASE) {
      const digit = VALUES[packed.charCodeAt(at)];
      if (digit === undefined) return Number.NaN;
      at += 1;
      if (digit < BASE) return value + digit * unit;
      value += (digit - BASE) * unit;
    }
  };
  const length = number();
  if (!(length <= MAX_LENGTH)) return null;
  const codes = new Uint16Array(length);
  let done = 0;
  while (true) {
    const plain = number();
    if (!(plain <= length - done && plain <= packed.length - at)) return null;
    for (const end = at + plain; at < end; at += 1, done += 1)
      codes[done] = swapQuote(packed.charCodeAt(at));
    if (at === packed.length) break;
    const repeat = number();
    const distance = number();
    if (!(repeat <= length - done && distance > 0 && distance <= done))
      return null;
    for (const end = done + repeat; done < end; done += 1)
      codes[done] = codes[done - distance] ?? 0;
  }
  return done === length ? textOf(codes) : null;
}

/** In parts, because a call takes only so many arguments. */
function textOf(codes: Uint16Array): string {
  const PART = 8192;
  let text = '';
  for (let at = 0; at < codes.length; at += PART) {
    // Not a spread: that walks the part one by one and takes ten times as long.
    const part: ArrayLike<number> = codes.subarray(at, at + PART);
    text += String.fromCharCode.apply(null, part as number[]);
  }
  return text;
}
