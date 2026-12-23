/**
 * Reads the immutable upstream Git objects and the native verifier dispatch.
 * Port of reference_policy_units.py.
 */
import path from 'node:path';

import { compareText } from '../unit-conversion/json';
import { strip } from '../unit-conversion/python-values';
import { decodeUtf8 } from '../unit-conversion/source';
import { git, readBlobs } from './git';
import { sourceField } from './reference-policy-sources';
import { sha256 } from './source-inventory';

export interface NativeTree {
  readonly java: ReadonlyMap<string, string>;
  source(name: string): string;
}

export class PinnedTree implements NativeTree {
  readonly reads: Record<string, string> = {};
  private readonly contents = new Map<string, string>();
  /** Java class name to repository path, for `megamek/common`. */
  readonly java: ReadonlyMap<string, string>;

  constructor(
    readonly repo: string,
    readonly pin: string,
  ) {
    const actual = strip(
      git(repo, ['rev-parse', '--verify', `${pin}^{commit}`]).toString(),
    );
    if (actual !== pin || !/^[a-f0-9]{40}$/.test(pin))
      throw new Error('Expected an exact pinned commit');
    this.java = new Map(
      this.paths()
        .filter(
          ({ path: file }) =>
            file.endsWith('.java') && file.includes('/src/megamek/common/'),
        )
        .map(({ path: file }) => [path.posix.basename(file, '.java'), file]),
    );
  }

  private paths(folder?: string): { blob: string; path: string }[] {
    const filter = folder ? ['--', folder] : [];
    return git(this.repo, ['ls-tree', '-rz', this.pin, ...filter])
      .toString('utf8')
      .split('\0')
      .filter(Boolean)
      .map((line) => {
        const [header = '', file = ''] = line.split('\t');
        return { blob: header.split(' ')[2] ?? '', path: file };
      });
  }

  read(file: string): string {
    const known = this.contents.get(file);
    if (known !== undefined) return known;
    const data = git(this.repo, ['show', `${this.pin}:${file}`]);
    this.reads[file] = sha256(data);
    const text = decodeUtf8(data, true);
    this.contents.set(file, text);
    return text;
  }

  source(name: string): string {
    const file = this.java.get(name);
    if (file === undefined) throw new Error(`No native source ${name}`);
    return this.read(file);
  }

  /**
   * The text of every `.mtf` and `.blk` file below `data/mekfiles`, with `\n`
   * line ends. The caller must check the bytes against the blob inventory.
   */
  *unitBlobs(): Generator<readonly [string, Buffer]> {
    const units = this.paths('data/mekfiles').filter((entry) =>
      /\.(mtf|blk)$/i.test(entry.path),
    );
    for (const [entry, content] of readBlobs(this.repo, units)) {
      const text = decodeUtf8(content, true).replace(/\r\n?/g, '\n');
      yield [entry.path.slice('data/mekfiles/'.length), Buffer.from(text)];
    }
  }

  /** The unit files in path order. */
  sortedUnits(): (readonly [string, Buffer])[] {
    return [...this.unitBlobs()].sort(([left], [right]) =>
      compareText(left, right),
    );
  }
}

function matchGroups(text: string, pattern: RegExp): string[][] {
  return [...text.matchAll(pattern)].map((match) =>
    match.slice(1).map((group) => group ?? ''),
  );
}

interface Facts {
  readonly flags: ReadonlySet<string>;
  readonly support: boolean;
}

export class VerifierDispatch {
  private readonly cache = new Map<string, Facts>();
  private readonly loaders = new Map<string, string>();
  private readonly dispatch: (readonly [string, string])[] = [];
  readonly gameYear: number;

  constructor(private readonly tree: NativeTree) {
    const parser = tree.source('MekFileParser');
    const verifier = tree.source('TestEntity');
    const owner = tree.source('EntityVerifier');
    const profiles = new Map(
      matchGroups(
        owner,
        /@XmlElement\(name = "([^"]+)"\)\s+public TestXMLOption (\w+)/g,
      ).map(([tag = '', field = '']) => [field, tag]),
    );
    for (const [labels = '', loader = ''] of matchGroups(
      parser,
      /case ((?:"[^"]+"\s*,?\s*)+) -> new (\w+)\(bb\)/g,
    ))
      for (const [label = ''] of matchGroups(labels, /"([^"]+)"/g))
        this.loaders.set(label, loader);
    for (const [, flag = '', option = ''] of matchGroups(
      verifier,
      /if \(unit\.(hasETypeFlag\(Entity\.(\w+)\)|isSupportVehicle\(\))[^{]*\{\s*testEntity = new \w+\([^;]+entityVerifier\.(\w+), null\)/g,
    )) {
      const profile = profiles.get(option);
      if (profile === undefined)
        throw new Error(`Unknown verifier option ${option}`);
      this.dispatch.push([flag || 'support', profile]);
    }
    const year = /private int gameYear = (-?\d+);/.exec(verifier);
    if (!year) throw new Error('The verifier declares no game year');
    this.gameYear = Number(year[1]);
  }

  private facts(name: string): Facts {
    const known = this.cache.get(name);
    if (known) return known;
    if (!this.tree.java.has(name)) return { flags: new Set(), support: false };
    const code = this.tree.source(name);
    const parent = new RegExp(
      `\\bclass ${name}(?:<[^>]+>)? extends (\\w+)`,
    ).exec(code);
    const inherited: Facts = parent
      ? this.facts(parent[1] ?? '')
      : { flags: new Set(), support: false };
    const entityType = /public long getEntityType\(\)\s*\{([^}]+)}/.exec(code);
    const flags = new Set<string>(
      entityType
        ? (entityType[1]?.match(/\bETYPE_\w+/g) ?? [])
        : inherited.flags,
    );
    if (entityType?.[1]?.includes('super.getEntityType()'))
      for (const flag of inherited.flags) flags.add(flag);
    const support =
      /public boolean isSupportVehicle\(\)\s*\{\s*return (true|false);/.exec(
        code,
      );
    const result = {
      flags,
      support: support ? support[1] === 'true' : inherited.support,
    };
    this.cache.set(name, result);
    return result;
  }

  forClass(name: string): string | null {
    const { flags, support } = this.facts(name);
    const found = this.dispatch.find(
      ([flag]) => flags.has(flag) || (flag === 'support' && support),
    );
    return found?.[1] ?? null;
  }

  profile(file: string, content: string): string | null {
    if (file.endsWith('.mtf')) return this.forClass('Mek');
    const loader = this.loaders.get(sourceField(content, 'UnitType') ?? '');
    if (loader === undefined) return null;
    const classes = matchGroups(
      this.tree.source(loader),
      /\b(\w+)\s+\w+\s*=\s*new\s+\1\(/g,
    ).map(([name = '']) => name);
    const profiles = new Set(
      classes.flatMap((name) => this.forClass(name) ?? []),
    );
    return profiles.size === 1 ? ([...profiles][0] ?? null) : null;
  }
}
