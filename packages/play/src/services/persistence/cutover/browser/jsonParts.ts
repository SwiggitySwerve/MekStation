/**
 * Reads JSON text that arrives in parts, without ever holding all of it. The
 * caller says which lists to take item by item; everything else is parsed
 * whole.
 */

type Fields = Record<string, unknown>;

export class DamagedJson extends Error {}

export class JsonParts {
  private text = '';
  private at = 0;

  /** `next` gives the next part, or null after the last one. */
  constructor(private readonly next: () => Promise<string | null>) {}

  /** A value of any kind, parsed whole. */
  async value(): Promise<unknown> {
    await this.peek();
    let length = 0;
    let depth = 0;
    let quoted = false;
    for (;;) {
      const from = this.at + length;
      const found = quoted
        ? closingQuote(this.text, from)
        : nextMark(this.text, from);
      if (found < 0) {
        length = this.text.length - this.at;
        if (!(await this.more())) throw new DamagedJson('The text ends early');
        continue;
      }
      const mark = this.text.charAt(found);
      length = found + 1 - this.at;
      if (quoted) quoted = false;
      else if (mark === '"') quoted = true;
      else if (mark === '[' || mark === '{') depth += 1;
      // A number or a word ends where the mark behind it begins.
      else if (depth === 0) return this.cut(length - 1);
      else if (mark !== ',') depth -= 1;
      if (depth === 0 && !quoted) return this.cut(length);
    }
  }

  /** A list, whose items `item` reads. */
  async list(item: () => Promise<void>): Promise<void> {
    await this.expect('[');
    if ((await this.peek()) === ']') return this.expect(']');
    for (;;) {
      await item();
      if ((await this.peek()) === ']') return this.expect(']');
      await this.expect(',');
    }
  }

  /**
   * An object. A field named in `own` is read by its function, which is given
   * the fields before it.
   */
  async object(
    own: Record<string, (before: Fields) => Promise<unknown>>,
  ): Promise<Fields> {
    const fields: Fields = {};
    await this.expect('{');
    for (;;) {
      const name = await this.value();
      if (typeof name !== 'string' || Object.hasOwn(fields, name)) {
        throw new DamagedJson('A field without a name of its own');
      }
      await this.expect(':');
      const read = Object.hasOwn(own, name) ? own[name] : undefined;
      fields[name] = await (read ? read(fields) : this.value());
      if ((await this.peek()) === '}') break;
      await this.expect(',');
    }
    await this.expect('}');
    return fields;
  }

  async end(): Promise<void> {
    if (this.at < this.text.length || (await this.more())) {
      throw new DamagedJson('More text than one value');
    }
  }

  private cut(length: number): unknown {
    const end = this.at + length;
    const value = this.text.slice(this.at, end);
    this.at = end;
    try {
      return JSON.parse(value);
    } catch {
      throw new DamagedJson('Not JSON');
    }
  }

  private async peek(): Promise<string> {
    while (this.at === this.text.length) {
      if (!(await this.more())) throw new DamagedJson('The text ends early');
    }
    return this.text.charAt(this.at);
  }

  private async expect(mark: string): Promise<void> {
    if ((await this.peek()) !== mark) {
      throw new DamagedJson(`No ${mark} where one belongs`);
    }
    this.at += 1;
  }

  private async more(): Promise<boolean> {
    const part = await this.next();
    if (part === null) return false;
    this.text = this.text.slice(this.at) + part;
    this.at = 0;
    return true;
  }
}

/** Where the string that is open at `from` ends, or -1. */
function closingQuote(text: string, from: number): number {
  for (let at = from; ; at += 1) {
    at = text.indexOf('"', at);
    if (at < 0) return -1;
    let first = at;
    while (text.charAt(first - 1) === '\\') first -= 1;
    if ((at - first) % 2 === 0) return at;
  }
}

function nextMark(text: string, from: number): number {
  const mark = /["[\]{},]/g;
  mark.lastIndex = from;
  return mark.exec(text)?.index ?? -1;
}
