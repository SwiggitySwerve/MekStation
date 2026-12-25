/**
 * Write a body modelled in code to an STL:
 *   node --import tsx scripts/miniatures/bodies/build.ts <body> <out.stl> [input ...]
 * The same source always writes the same bytes. Run from the repository root.
 * A body built from a downloaded print pins that file by SHA-256; the paths
 * after the output are the files or folders to search for it.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

import { hash } from '../digest';
import { findSourceFiles, type IPinnedInput } from '../sourceFiles';
import { readStl } from '../stl';
import { attachedGroups } from './attach';
import { blackjack, BLACKJACK_KITS, type Kit } from './blackjack';
import { charger, CHARGER_PRINT } from './charger';
import { commando } from './commando';
import { cyclops, CYCLOPS_PRINT } from './cyclops';
import { firestarter, FIRESTARTER_PRINT } from './firestarter';
import { goliath, GOLIATH_PRINT } from './goliath';
import { griffin } from './griffin';
import { javelin, JAVELIN_PRINT } from './javelin';
import { bounds, isSolid, shells } from './measure';
import { weldKey, type IPart, type Mesh } from './mesh';
import { phoenixHawk } from './phoenixhawk';
import { rifleman } from './rifleman';
import { splitParts } from './sculpted';
import { SCULPTED } from './sculptedBodies';
import { shadowHawk } from './shadowhawk';
import { spider } from './spider';
import { stinger, STINGER_PRINT } from './stinger';
import { encodeStl, isFiniteMesh, readTriangles } from './stlFile';
import { trebuchet, TREBUCHET_INPUTS } from './trebuchet';
import { vulcan, VULCAN_PRINT } from './vulcan';
import { wolverine, WOLVERINE_PRINT } from './wolverine';

export interface IBodyEntry {
  /** Downloaded files the body is built from. */
  readonly inputs?: readonly IPinnedInput[];
  /** `files` maps each input's SHA-256 to its path. */
  readonly make: (files: ReadonlyMap<string, string>) => IPart[];
}

function readPrint(
  files: ReadonlyMap<string, string>,
  input: IPinnedInput,
): Mesh {
  return readTriangles(readFileSync(files.get(input.sha256)!));
}

/** A body made from one downloaded print, read once it has the pinned bytes. */
export const fromPrint = (
  input: IPinnedInput,
  body: (print: Mesh) => IPart[],
): IBodyEntry => ({
  inputs: [input],
  make: (files) => body(readPrint(files, input)),
});

function blackjackKit(kit: Kit): IBodyEntry {
  const inputs = BLACKJACK_KITS[kit];
  return {
    inputs,
    make(files) {
      const [torso, arm, legs] = inputs.map((input) => readPrint(files, input));
      return blackjack(kit, torso, arm, legs);
    },
  };
}

export const BODIES: Readonly<Record<string, IBodyEntry>> = {
  ...Object.fromEntries(
    Object.entries(SCULPTED).map(([name, body]) => [
      name,
      {
        inputs: [body],
        make: (files) =>
          splitParts(body, readStl(readFileSync(files.get(body.sha256)!))),
      } satisfies IBodyEntry,
    ]),
  ),
  ...Object.fromEntries(
    (Object.keys(BLACKJACK_KITS) as Kit[]).map((kit) => [
      'blackjack-' + kit,
      blackjackKit(kit),
    ]),
  ),
  goliath: fromPrint(GOLIATH_PRINT, goliath),
  javelin: fromPrint(JAVELIN_PRINT, javelin),
  firestarter: fromPrint(FIRESTARTER_PRINT, firestarter),
  charger: fromPrint(CHARGER_PRINT, charger),
  shadowhawk: { make: () => shadowHawk() },
  spider: { make: spider },
  commando: { make: commando },
  griffin: { make: griffin },
  phoenixhawk: { make: phoenixHawk },
  rifleman: { make: rifleman },
  stinger: fromPrint(STINGER_PRINT, stinger),
  cyclops: fromPrint(CYCLOPS_PRINT, cyclops),
  trebuchet: {
    inputs: TREBUCHET_INPUTS,
    make: (files) => {
      const [torso, legs] = TREBUCHET_INPUTS;
      return trebuchet(readPrint(files, torso), readPrint(files, legs));
    },
  },
  vulcan: fromPrint(VULCAN_PRINT, vulcan),
  wolverine: fromPrint(WOLVERINE_PRINT, wolverine),
};

/** Names of parts that are not closed solids facing outward once they are
 * written and read back, or that lose a shell on the way: coordinates are
 * rounded, so a gap can open and a tiny shell can vanish. */
export function brokenParts(parts: readonly IPart[]): string[] {
  return parts
    .filter(({ mesh }) => {
      if (!isFiniteMesh(mesh)) return true;
      const { bytes, triangles } = encodeStl(mesh);
      if (!triangles) return true;
      const read = shells(readTriangles(bytes));
      return (
        read.length !== shells(mesh).length ||
        read.some((shell) => !isSolid(shell.mesh))
      );
    })
    .map(({ name }) => name);
}

/** Names of parts with a triangle the body already has: a part added twice, or
 * a doubled face in a print. */
export function repeatedParts(parts: readonly IPart[]): string[] {
  const seen = new Set<string>();
  return parts
    .filter(({ mesh }) => {
      let again = false;
      for (const t of mesh) {
        const [a, b, c] = t.map(weldKey);
        if (a === b || b === c || c === a) continue;
        // The same three corners in the same turn, whichever comes first.
        const key = [
          `${a}|${b}|${c}`,
          `${b}|${c}|${a}`,
          `${c}|${a}|${b}`,
        ].sort()[0];
        again ||= seen.has(key);
        seen.add(key);
      }
      return again;
    })
    .map(({ name }) => name);
}

/** Names of WEAPON- parts that share a corner with another part. Equal corners
 * weld in the file, and the fitter can only lift out a weapon that is a shell
 * of its own. */
export function joinedWeapons(parts: readonly IPart[]): string[] {
  const corners = parts.map(({ mesh }) => new Set(mesh.flat().map(weldKey)));
  const users = new Map<string, number>();
  for (const keys of corners)
    for (const key of keys) users.set(key, (users.get(key) ?? 0) + 1);
  return parts
    .filter(
      ({ name }, i) =>
        name.startsWith('WEAPON-') &&
        [...corners[i]].some((key) => users.get(key)! > 1),
    )
    .map(({ name }) => name);
}

export function buildBody(
  body: string | undefined,
  path: string | undefined,
  sources: readonly string[] = [],
  bodies: Readonly<Record<string, IBodyEntry>> = BODIES,
): string {
  const usage = `usage: build.ts <${Object.keys(bodies).join('|')}> <out.stl> [input ...]`;
  if (!body) throw Error('missing the body name; ' + usage);
  if (!Object.hasOwn(bodies, body))
    throw Error(`unknown body "${body}"; ${usage}`);
  if (!path) throw Error('missing the output path; ' + usage);
  const { inputs = [], make } = bodies[body];
  if (inputs.length && !sources.length) {
    const names = inputs.map((i) => i.original).join(', ');
    throw Error(`missing the input path for ${names}; ${usage}`);
  }
  const files = findSourceFiles(sources, inputs);
  // By content, so that a second copy or another spelling of the path is safe,
  // and for every body's prints, so that a mistyped path is too.
  const old = existsSync(path) && hash(readFileSync(path));
  const download = Object.values(bodies)
    .flatMap((entry) => entry.inputs ?? [])
    .find((input) => input.sha256 === old);
  if (download)
    throw Error(
      `the output would overwrite the downloaded ${download.original}: ${path}`,
    );
  const parts = make(files);
  if (!parts.length) throw Error(`body "${body}" has no parts`);
  const broken = brokenParts(parts);
  if (broken.length)
    throw Error(
      'Parts are not closed solids facing outward, lose a shell to rounding or ' +
        `have a coordinate that is not a number: ${broken.join(', ')}. Mend ` +
        "them in the chassis's build step, before the parts are returned; a " +
        'downloaded print gets no exception.',
    );
  const repeated = repeatedParts(parts);
  if (repeated.length)
    throw Error(
      `Parts have a triangle the body already has: ${repeated.join(', ')}. ` +
        'A part was added twice, or a print has a doubled face.',
    );
  const joined = joinedWeapons(parts);
  if (joined.length)
    throw Error(
      `Weapons share a corner with another part: ${joined.join(', ')}. ` +
        'Move one of the two slightly, so the weapon can be lifted out.',
    );
  const { bytes, triangles, sha256 } = encodeStl(parts.flatMap((p) => p.mesh));
  const written = readTriangles(bytes);
  const { lo, hi } = bounds(written);
  // The converter scales every print to this height. A body that already has it
  // keeps the seat measurements in its own units.
  if (Math.abs(lo[2]) > 0.01 || Math.abs(hi[2] - 100) > 0.01)
    throw Error(
      `a body stands from z 0 to z 100; "${body}" goes from ${lo[2]} to ${hi[2]}`,
    );
  const loose = attachedGroups(written).slice(1);
  if (loose.length) {
    const places = loose.map((group) => {
      const box = bounds(group.flatMap((shell) => shell.mesh));
      const middle = box.lo.map((v, j) => ((v + box.hi[j]) / 2).toFixed(1));
      return `(${middle.join(', ')})`;
    });
    throw Error(
      `Pieces are detached from the body, around ${places.join(', ')}`,
    );
  }
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, bytes);
  // The source row's pivot: the middle of the footprint, negated, in the
  // converter's units, which allow for the last hundredth of the height.
  const scale = 100 / (hi[2] - lo[2]);
  const pivot = [0, 1].map(
    (axis) => +((-(lo[axis] + hi[axis]) / 2) * scale).toFixed(3),
  );
  return JSON.stringify({ path, triangles, sha256, pivot });
}

if (require.main === module) {
  const [body, path, ...sources] = process.argv.slice(2);
  process.stdout.write(buildBody(body, path, sources) + '\n');
}
