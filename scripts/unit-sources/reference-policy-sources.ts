/**
 * Takes the expected settings from the native source contracts, never from
 * reference results.
 *
 * The recognizers are deliberately narrow and leave an unfamiliar expression
 * unspecified (`null`).
 */
import { DOMParser, type Element } from '@xmldom/xmldom';

import { Float, compareText } from '../unit-conversion/json';
import { splitLines, strip } from '../unit-conversion/python-values';

export type Sources = Readonly<Record<string, string>>;
export type Scalar = boolean | number | Float | string | null;
export type Profile = Map<string, Scalar>;

export interface TechTables {
  readonly mtf: ReadonlyMap<string, ReadonlyMap<number, number | null>>;
  readonly blk: ReadonlyMap<string, number | null>;
  /** Label to: pivot year, level in that year, level in other years. */
  readonly conditional: ReadonlyMap<
    string,
    readonly [number, number | null, number | null]
  >;
}

export function sourceText(sources: Sources, name: string): string {
  const text = sources[name];
  if (text === undefined) throw new Error(`Missing native source ${name}`);
  return text;
}

export function scalar(raw: string): Scalar {
  const text = strip(raw);
  if (text === 'true' || text === 'false') return text === 'true';
  if (/^-?\d+$/.test(text)) return Number(text);
  if (/^-?\d+\.\d+$/.test(text)) return new Float(Number(text));
  if (/^Ceil\.\w+$/.test(text)) return text.split('.')[1] ?? null;
  return null;
}

function isNumber(value: Scalar): boolean {
  return typeof value === 'number' || value instanceof Float;
}

function optionGetters(sources: Sources): string[] {
  const owner = sourceText(sources, 'verifier/TestEntityOption.java');
  return [...owner.matchAll(/\w+\s+(\w+)\(\);/g)].map(([, name = '']) => name);
}

/** Every declared getter of a profile; an omission is an explicit `null`. */
export function completeProfile(
  sources: Sources,
  profiles: ReadonlyMap<string, Profile>,
  profile: string | null,
): Profile {
  const values = profile === null ? undefined : profiles.get(profile);
  return new Map(
    optionGetters(sources).map((getter) => [
      getter,
      values?.get(getter) ?? null,
    ]),
  );
}

function lineOf(text: string, index: number): number {
  return text.slice(0, index).split('\n').length;
}

function counted(names: readonly string[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1);
  return counts;
}

function elements(parent: Element): Element[] {
  return Array.from(parent.childNodes).filter(
    (node): node is Element => node.nodeType === 1,
  );
}

/** The first element at a path of child names, like ElementTree's `find`. */
function find(parent: Element, names: readonly string[]): Element | undefined {
  const [name, ...rest] = names;
  for (const child of elements(parent)) {
    if (child.tagName !== name) continue;
    const found = rest.length === 0 ? child : find(child, rest);
    if (found) return found;
  }
  return undefined;
}

/** ElementTree's `element.text`: the text before the first child element. */
function leadingText(element: Element): string {
  let text = '';
  for (const node of Array.from(element.childNodes)) {
    if (node.nodeType === 1) break;
    if (node.nodeType === 3 || node.nodeType === 4)
      text += node.nodeValue ?? '';
  }
  return text;
}

function parseXml(xml: string): Element {
  const refuse = (level: string, message: string): never => {
    throw new Error(`Invalid XML (${level}): ${message}`);
  };
  const document = new DOMParser({ onError: refuse }).parseFromString(
    xml,
    'text/xml',
  );
  return document.documentElement ?? refuse('fatalError', 'no root element');
}

/** Resolves the zero-argument interface getters through JAXB fields, defaults and XML. */
export function optionProfiles(
  sources: Sources,
  xml: string,
): {
  readonly profiles: Map<string, Profile>;
  readonly citations: Map<string, Map<string, string>>;
} {
  const owner = sourceText(sources, 'verifier/TestXMLOption.java');
  const ceilings = new Set(
    [
      ...(sources['verifier/Ceil.java'] ?? '').matchAll(
        /\b([A-Z_]+)\([\d.]+\)/g,
      ),
    ].map(([, name = '']) => name),
  );
  const getters = optionGetters(sources);
  const returnMatches = [
    ...owner.matchAll(/public \w+ (\w+)\(\)\s*\{\s*return ([\w.]+);\s*}/g),
  ];
  const returns = new Map(
    returnMatches.map((match) => [
      match[1] ?? '',
      { target: match[2] ?? '', line: lineOf(owner, match.index) },
    ]),
  );
  const returnCounts = counted(returnMatches.map((match) => match[1] ?? ''));
  const fieldMatches = [
    ...owner.matchAll(
      /@XmlElement(?:\(name = "([^"]+)"\))?\s+(?:private )?(?:double|int|boolean|Ceil) (\w+) = ([^;]+);/g,
    ),
  ];
  const fieldCounts = counted(fieldMatches.map((match) => match[2] ?? ''));
  const fields = new Map(
    fieldMatches.map((match) => {
      const [, name, field = '', fallback = ''] = match;
      return [
        field,
        {
          tag: name || field,
          initial: scalar(fallback),
          // The line of the field name, which can follow its annotation's line.
          line: lineOf(
            owner,
            match.index + match[0].lastIndexOf(` ${field} =`),
          ),
        },
      ];
    }),
  );
  const sections = new Map(
    elements(parseXml(xml)).map((section) => [section.tagName, section]),
  );
  const factory = sources['verifier/EntityVerifier.java'] ?? '';
  const nativeProfiles = new Map(
    [
      ...factory.matchAll(
        /@XmlElement\(name = "([^"]+)"\)\s+public TestXMLOption \w+ = new TestXMLOption\(\);/g,
      ),
    ].map((match) => [match[1] ?? '', lineOf(factory, match.index)]),
  );

  const profiles = new Map<string, Profile>();
  const citations = new Map<string, Map<string, string>>();
  const families = [...new Set([...sections.keys(), ...nativeProfiles.keys()])];
  for (const family of families.sort(compareText)) {
    const section = sections.get(family);
    const values: Profile = new Map();
    const evidence = new Map<string, string>();
    for (const getter of getters) {
      const returned = returns.get(getter);
      const target = (returned?.target ?? '').split('.');
      const fieldName = target.at(-1) ?? '';
      const field =
        returnCounts.get(getter) === 1 && fieldCounts.get(fieldName) === 1
          ? fields.get(fieldName)
          : undefined;
      let value: Scalar = null;
      let citation = 'unspecified: no recognized native getter/default';
      if (field) {
        const { tag, initial, line } = field;
        const xmlPath = `${target.length === 2 ? 'ceilWeight/' : ''}${tag}`;
        const element = section && find(section, xmlPath.split('/'));
        value = element ? scalar(leadingText(element)) : initial;
        if (element && value === null && typeof initial === 'string') {
          const candidate = strip(leadingText(element));
          value = ceilings.has(candidate) ? candidate : null;
        }
        if (typeof initial === 'boolean' && typeof value !== 'boolean')
          value = null;
        if (isNumber(initial) && !isNumber(value)) value = null;
        citation = `verifier/TestXMLOption.java#L${line}; getter #L${returned?.line ?? 0}`;
        if (!section)
          citation += `; native default via verifier/EntityVerifier.java#L${nativeProfiles.get(family)}`;
        else if (!element)
          citation += `; native default for absent XML /${family}/${xmlPath}`;
        else citation += `; XML /${family}/${xmlPath}`;
        if (value === null)
          citation = `unspecified: unrecognized scalar; ${citation}`;
      }
      values.set(getter, value);
      evidence.set(getter, citation);
    }
    profiles.set(family, values);
    citations.set(family, evidence);
  }
  return { profiles, citations };
}

/** The text after the first `marker`; an error when the source does not have it. */
function after(text: string, marker: string): string {
  const index = text.indexOf(marker);
  if (index < 0) throw new Error(`Missing native source text: ${marker}`);
  return text.slice(index + marker.length);
}

/** Takes the native switch cases and constants, including BLK's year exception. */
export function techTables(sources: Sources): TechTables {
  const constants = new Map(
    [
      ...sourceText(sources, 'TechConstants.java').matchAll(
        /public static final int (T_\w+) = (-?\d+);/g,
      ),
    ].map(([, name = '', value]) => [name, Number(value)]),
  );
  const level = (name = '') => constants.get(name) ?? null;
  const mtf = after(
    sourceText(sources, 'loaders/MtfFile.java'),
    'private void setTechLevel(Mek mek)',
  );
  const starts = [...mtf.matchAll(/techBase.equalsIgnoreCase\("([^"]+)"\)/g)];
  const mtfRules = new Map(
    starts.map((match, index) => {
      const block = mtf.slice(
        match.index + match[0].length,
        starts[index + 1]?.index ?? mtf.length,
      );
      const cases = block.matchAll(
        /case (\d+):\s*mek.setTechLevel\(TechConstants\.(\w+)\)/g,
      );
      return [
        (match[1] ?? '').toLowerCase(),
        new Map(
          [...cases].map(([, label, name]) => [Number(label), level(name)]),
        ),
      ];
    }),
  );
  const blk =
    after(
      sourceText(sources, 'loaders/BLKFile.java'),
      'public void setTechLevel(Entity e)',
    ).split('public static BuildingBlock')[0] ?? '';
  const blkRules = new Map<string, number | null>();
  const conditional = new Map<string, [number, number | null, number | null]>();
  for (const block of blk.split('break;')) {
    const values = [
      ...block.matchAll(/e.setTechLevel\(TechConstants\.(\w+)\)/g),
    ].map(([, name]) => level(name));
    const year = /e.getYear\(\) == (\d+)/.exec(block);
    for (const [, label = ''] of block.matchAll(/case "([^"]+)":/g)) {
      if (year && values.length === 2)
        conditional.set(label, [
          Number(year[1]),
          values[0] ?? null,
          values[1] ?? null,
        ]);
      else if (values.length === 1) blkRules.set(label, values[0] ?? null);
    }
  }
  return { mtf: mtfRules, blk: blkRules, conditional };
}

/** Reads one lexical source field, without any local conversion rule. */
export function sourceField(
  content: string,
  key: string,
  mtf = false,
): string | null {
  const text = splitLines(content)
    .filter((line) => !strip(line).startsWith('#'))
    .join('\n');
  const expression = mtf
    ? `^${key}\\s*:\\s*([^\\n]+)`
    : `<${key}>\\s*([^<]+)</${key}>`;
  const match = new RegExp(expression, 'im').exec(text);
  return match ? strip(match[1] ?? '') : null;
}

export function techLevel(
  path: string,
  content: string,
  tables: TechTables,
): number | null {
  if (path.toLowerCase().endsWith('.mtf')) {
    const base = sourceField(content, 'TechBase', true);
    const level = sourceField(content, 'Rules Level', true);
    if (!level || !/^\d+$/.test(level)) return null;
    return (
      tables.mtf.get((base ?? '').toLowerCase())?.get(Number(level)) ?? null
    );
  }
  const base = sourceField(content, 'type') ?? '';
  const rule = tables.conditional.get(base);
  if (rule) {
    const year = sourceField(content, 'year');
    const [pivot, equal, other] = rule;
    if (!year || !/^\d+$/.test(year)) return null;
    return Number(year) === pivot ? equal : other;
  }
  return tables.blk.get(base) ?? null;
}
