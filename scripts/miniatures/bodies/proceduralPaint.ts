/** @spec docs/miniature-weapon-mounts.md */
import type { IPinnedInput } from '../sourceFiles';
import type { IPart } from './mesh';

import { commando } from './commando';
import { rifleman } from './rifleman';
import {
  sculptedBody,
  type IBodyRepairPlan,
  type ISculptedBody,
} from './sculpted';
import { spiderPaintParts } from './spiderPaint';
import { encodeStl } from './stlFile';

interface IPaintRecipe {
  readonly original: string;
  readonly make: () => readonly IPart[];
  readonly lower: RegExp;
  readonly paintName?: (name: string) => string;
  readonly attachments?: readonly string[];
  readonly repairs?: IBodyRepairPlan;
}

const recipes: Readonly<Record<string, IPaintRecipe>> = {
  'commando-original': {
    original: 'Commando-COM-2D.stl',
    make: commando,
    repairs: {},
    lower: /^ct-(?:frame-(?:hips|sump|waist)|belt|pelvis|buckle)/,
    // The articulated fingers and palms share the finish of the wrist.
    paintName: (name) =>
      /^[lr]a-(?:palm|finger|thumb|knuckle)/.test(name)
        ? name.replace('-', '-frame-')
        : name,
  },
  'rifleman-original': {
    original: 'Rifleman-RFL-3N.stl',
    make: rifleman,
    // Restore both rear locks together, then simplify their individual solids.
    repairs: { restore: ['la-sight-ring', 'la-rear-lock', 'ra-rear-lock'] },
    lower: /^ct-(pelvis|belt|buckle|clasp|apron)/,
    // The recessed lamp lenses and the webs between the two guns are dark.
    paintName: (name) =>
      /-lamp-(16|18)|-web$/.test(name) ? name.replace('-', '-frame-') : name,
  },
  'spider-original': {
    original: 'Spider-SDR-5V.stl',
    make: spiderPaintParts,
    lower: /^ct-(frame-waist|joint-pelvis|shield|tail|joint-tail)/,
    attachments: ['hd-frame-brow-edge', 'hd-glass-visor', 'hd-frame-sill'],
    repairs: {
      restore: [
        'rt-frame-jet-waist-lens-throat',
        'lt-frame-jet-lower-lens-throat',
        'hd-cross-band',
      ],
      lock: ['la-frame-hand-knuckle-plate', 'ra-frame-hand-knuckle-plate'],
    },
  },
};

const built = new Map<string, ISculptedBody>();

/** Derive the part list from the same ordered triangles as the STL. Only
 * retain the list, and never apply it to another build of the model. */
export function proceduralPaint({
  id,
  original,
  sha256,
}: IPinnedInput & { readonly id: string }): ISculptedBody | undefined {
  if (!Object.hasOwn(recipes, id)) return;
  const recipe = recipes[id];
  if (original !== recipe.original)
    throw Error(`Paint for ${id} requires ${recipe.original}, got ${original}`);
  let body = built.get(id);
  if (!body) {
    const { make, lower, paintName, attachments } = recipe;
    const parts = make();
    const list = sculptedBody(
      {
        original: recipe.original.toLowerCase(),
        sha256: encodeStl(parts.flatMap((p) => p.mesh)).sha256,
        parts: parts.map(({ name, mesh }) => [
          (paintName?.(name) ?? name)
            .replaceAll('--', '-n')
            .replaceAll('.', 'p')
            .toLowerCase(),
          encodeStl(mesh).triangles,
        ]),
      },
      lower,
      attachments,
      recipe.repairs,
    );
    // Only the part-list parser needs a lowercase slug.
    body = { ...list, original: recipe.original };
  }
  if (body.sha256 !== sha256)
    throw Error(`Paint for ${id} requires build ${body.sha256}, got ${sha256}`);
  if (!built.has(id)) built.set(id, body);
  return body;
}
