/** Detail for the recipe-built bodies, derived only from anatomy that stays
 * when equipment is removed: legs, knees, feet, pelvis, hull and head.
 * Arms, shoulder hardpoints, packs and accents are never hosts.
 * @spec openspec/changes/preview-equipped-miniatures/specs/unit-sprite-system/spec.md
 */
import {
  MechPartMaterial,
  type IMechPart,
} from '../../../tabletop/mechKitParts';
import { DetailSheet, plateOn } from './frame';
import { legRequests } from './legDetail';
import {
  HALF,
  QUARTER,
  outboard,
  request,
  type IRequest,
  type Level,
  type Pair,
} from './requests';

const { Armor, Trim, Frame } = MechPartMaterial;

/** Stable small integer from the reference, used to vary panel layouts. */
function variantOf(referenceId: string): number {
  let hash = 2166136261;
  for (let i = 0; i < referenceId.length; i++)
    hash = Math.imul(hash ^ referenceId.charCodeAt(i), 16777619);
  return (hash >>> 0) % 3;
}
function hullRequests(sheet: DetailSheet, variant: number): IRequest[] {
  const out: IRequest[] = [];
  const pelvis = sheet.get('pelvis');
  if (pelvis) {
    const [w, d, h] = pelvis.size;
    for (const side of ['+x', '-x'] as const)
      out.push(
        request(
          2,
          'pelvis',
          'hip-plate' + side[0],
          side,
          Trim,
          [
            [
              [0, 0],
              [d * 0.45, h * 0.5],
            ],
            [
              [-d * 0.25, 0],
              [d * 0.3, h * 0.4],
            ],
          ],
          { mirror: 'hip-plate' },
        ),
      );
    out.push(
      request(2, 'pelvis', 'tasset', '-y', Trim, [
        [
          [0, 0],
          [w * 0.45, h * 0.5],
        ],
      ]),
    );
  }
  if (sheet.get('belt'))
    out.push(
      request(4, 'belt', 'buckle', '+y', Frame, [
        [
          [0, 0],
          [2, 1],
        ],
      ]),
    );
  const torso = sheet.get('torso');
  if (torso) {
    const [w, d, h] = torso.size;
    const low = -h / 2 + 1.5;
    const layouts: ReadonlyArray<ReadonlyArray<readonly [Pair, Pair]>> = [
      [
        [
          [0, low],
          [w * 0.42, 1.5],
        ],
      ],
      [
        [
          [-w * 0.24, low],
          [w * 0.2, 1.5],
        ],
        [
          [w * 0.24, low],
          [w * 0.2, 1.5],
        ],
      ],
      [
        [
          [-w * 0.3, 0],
          [w * 0.12, h * 0.5],
        ],
        [
          [w * 0.3, 0],
          [w * 0.12, h * 0.5],
        ],
      ],
    ];
    // Each body leads with its own layout; the others back it up.
    const order = [variant, (variant + 1) % 3, (variant + 2) % 3];
    order.forEach((v, rank) =>
      layouts[v]!.forEach((tries, i) =>
        out.push(
          request(2, 'torso', `chest-${v}-${i}`, '+y', Trim, [tries], {
            mirror: 'chest-' + v,
            ...(rank ? { unless: `chest-${order[0]}-0` } : {}),
          }),
        ),
      ),
    );
    // Layered back armour where no pack covers it; a lower band otherwise.
    out.push(
      request(2, 'torso', 'back', '-y', Trim, [
        [
          [0, h * 0.15],
          [w * 0.5, h * 0.35],
        ],
        [
          [0, -h * 0.3],
          [w * 0.4, h * 0.2],
        ],
        [
          [-w * 0.3, -h * 0.25],
          [w * 0.2, h * 0.25],
        ],
      ]),
    );
    // A roof panel behind the cockpit, inboard of the shoulders.
    out.push(
      request(2, 'torso', 'roof', '+z', Trim, [
        [
          [0, -d * 0.3],
          [w * 0.3, d * 0.2],
        ],
        [
          [0, -d * 0.36],
          [w * 0.2, d * 0.12],
        ],
        [
          [0, d * 0.36],
          [w * 0.2, d * 0.12],
        ],
      ]),
    );
    for (const [i, z] of [0.25, -0.25].entries())
      out.push(
        request(
          4,
          'torso',
          'back-slat-' + i,
          '-y',
          Frame,
          [
            [
              [0, z],
              [w * 0.3, HALF],
            ],
          ],
          {
            on: 'back',
          },
        ),
      );
    for (const side of ['+x', '-x'] as const)
      out.push(
        request(
          2,
          'torso',
          'flank' + side[0],
          side,
          Trim,
          [
            [
              [0, -h * 0.25],
              [d * 0.5, h * 0.3],
            ],
            [
              [-d * 0.25, -h * 0.3],
              [d * 0.3, h * 0.2],
            ],
          ],
          { mirror: 'flank' },
        ),
      );
  }
  return [...out, ...shellRequests(sheet)];
}

/** Hull armour that frames the torso: prows, sills, cheeks and buttresses. */
function shellRequests(sheet: DetailSheet): IRequest[] {
  const out: IRequest[] = [];
  const front = (id: string, name: string, material: MechPartMaterial) => {
    const part = sheet.get(id);
    if (!part) return;
    const [w, , h] = part.size;
    out.push(
      request(2, id, name, '+y', material, [
        [
          [0, 0],
          [w * 0.5, Math.max(HALF, h * 0.45)],
        ],
        [
          [0, -h * 0.15],
          [w * 0.35, h * 0.25],
        ],
      ]),
    );
  };
  front('sill', 'canopy-trim', Frame);
  front('prow', 'prow-plate', Armor);
  front('chin-rail', 'rail-plate', Trim);
  front('underbody', 'keel-plate', Trim);
  for (const name of [
    'sill',
    'buttress',
    'flare',
    'breastplate',
    'slab-cheek',
  ]) {
    for (const key of ['l', 'r']) {
      const part = sheet.get(name + '-' + key);
      if (!part) continue;
      const [, d, h] = part.size;
      const facing = name === 'breastplate' || name === 'slab-cheek';
      const face = facing ? '+y' : outboard(part);
      if (!face) continue;
      const across = facing ? part.size[0] : d;
      out.push(
        request(
          2,
          part.id,
          name + '-layer',
          face,
          Trim,
          [
            [
              [0, 0],
              [across * 0.5, h * 0.45],
            ],
            [
              [0, -h * 0.15],
              [across * 0.35, h * 0.25],
            ],
          ],
          { mirror: name + '-layer' },
        ),
      );
    }
  }
  return out;
}

function headRequests(sheet: DetailSheet): IRequest[] {
  const head = sheet.get('head');
  const visor = sheet.get('visor');
  if (!head || !visor) return [];
  const [w, d, h] = head.size;
  const [vw, , vh] = visor.size;
  const out: IRequest[] = [
    request(2, 'head', 'brow', '+y', Armor, [
      [
        [0, vh / 2 + 0.5],
        [vw, 1],
      ],
      [
        [0, vh / 2 + 0.25],
        [vw, HALF],
      ],
    ]),
    request(2, 'head', 'chin-guard', '+y', Frame, [
      [
        [0, -vh / 2 - 0.5],
        [vw * 0.6, 1],
      ],
      [
        [0, -vh / 2 - 0.25],
        [vw * 0.6, HALF],
      ],
    ]),
    request(2, 'head', 'crown', '+z', Frame, [
      [
        [0, 0],
        [w * 0.2, d * 0.6],
      ],
    ]),
  ];
  for (const side of ['+x', '-x'] as const)
    for (const [i, z] of [-0.1, -0.1 - 0.75 / h].entries())
      out.push(
        request(
          4,
          'head',
          `cheek-slat${side[0]}${i}`,
          side,
          Frame,
          [
            [
              [d * 0.1, h * z],
              [d * 0.4, HALF],
            ],
          ],
          { mirror: 'cheek-slat' + i },
        ),
      );
  return out;
}

/** Half steps first so level 2 is an exact subset of level 4. */
export function anatomyDetail(
  base: readonly IMechPart[],
  referenceId: string,
  detail: Level,
): readonly IMechPart[] {
  const sheet = new DetailSheet(base);
  const legs = base
    .map((part) => /^shin-(.+)$/.exec(part.id)?.[1])
    .filter((key): key is string => !!key);
  // Left and right legs share a mirror class, so a stride never leaves
  // detail on one side only. A lone tripod leg has no partner.
  const mirrorClass = (key: string) =>
    key === 'rear' ? key : '*' + key.slice(1);
  const requests = [
    ...legs.flatMap((key) =>
      legRequests(sheet, key).map((item) => ({
        ...item,
        mirror: `leg${mirrorClass(key)}:${item.name}`,
      })),
    ),
    ...hullRequests(sheet, variantOf(referenceId)),
    ...headRequests(sheet),
  ];
  const groups = new Map<string, IRequest[]>();
  requests.forEach((item, i) => {
    const key = item.mirror ?? '#' + i;
    groups.set(key, [...(groups.get(key) ?? []), item]);
  });
  for (const level of [2, 4] as const) {
    if (level > detail) break;
    const step = level === 2 ? HALF : QUARTER;
    for (const group of groups.values()) {
      if (group[0]!.level !== level) continue;
      const ids = group.map(
        (item) => (name: string) => `fine-${item.host}:${name}`,
      );
      if (
        group.some((item, k) => item.unless && sheet.get(ids[k]!(item.unless)))
      )
        continue;
      const hosts = group.map((item, k) =>
        item.on ? sheet.get(ids[k]!(item.on)) : sheet.get(item.host),
      );
      if (hosts.some((host) => !host)) continue;
      const tries = Math.min(...group.map((item) => item.plates.length));
      for (let t = 0; t < tries; t++) {
        const placed = sheet.placeAll(
          group.map((item, k) =>
            plateOn(hosts[k]!, ids[k]!(item.name), item.plates[t]!, step),
          ),
        );
        if (placed) break;
      }
    }
  }
  return sheet.added;
}
