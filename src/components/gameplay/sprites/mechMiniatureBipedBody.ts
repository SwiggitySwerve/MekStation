/**
 * Biped miniature body plates: per-profile proportions, striding legs, rear
 * pack, arms and the faceted torso.
 *
 * @spec openspec/specs/unit-sprite-system/spec.md
 *        §Homemade Silhouette Sprite Catalog
 */

import { type IMiniPart, type Pt, MiniTone, pair } from './mechMiniatureParts';
import { MiniatureProfile } from './mechMiniatureProfiles';

// =============================================================================
// Biped building blocks
// =============================================================================

export type HeadStyle = 'pointed' | 'block' | 'sunken';
export type PauldronStyle = 'short' | 'angled' | 'block';
export type ArmStyle = 'gun' | 'fist' | 'nacelle';
export type RearStyle = 'jets' | 'vents' | 'reactor';
export type LauncherStyle = 'shoulder' | 'twin-racks';

export interface IBipedSpec {
  readonly tw: number;
  readonly front: number;
  readonly back: number;
  readonly head: HeadStyle;
  readonly pauldron?: PauldronStyle;
  readonly arms?: ArmStyle;
  readonly ax: number;
  readonly aw: number;
  readonly launcher?: LauncherStyle;
  readonly rear: RearStyle;
  readonly dorsal?: boolean;
  readonly lw: number;
  readonly hx: number;
}

export const BIPED_SPECS: Record<
  Exclude<MiniatureProfile, MiniatureProfile.Strider>,
  IBipedSpec
> = {
  [MiniatureProfile.Scout]: {
    tw: 18,
    front: -16,
    back: 14,
    head: 'pointed',
    arms: 'gun',
    ax: 26,
    aw: 8,
    rear: 'jets',
    lw: 9,
    hx: 8,
  },
  [MiniatureProfile.Trooper]: {
    tw: 22,
    front: -18,
    back: 16,
    head: 'block',
    pauldron: 'short',
    arms: 'gun',
    ax: 31,
    aw: 10,
    launcher: 'shoulder',
    rear: 'vents',
    lw: 11,
    hx: 10,
  },
  [MiniatureProfile.Brawler]: {
    tw: 26,
    front: -20,
    back: 18,
    head: 'block',
    pauldron: 'angled',
    arms: 'fist',
    ax: 37,
    aw: 13,
    rear: 'vents',
    lw: 13,
    hx: 11,
  },
  [MiniatureProfile.Gunship]: {
    tw: 30,
    front: -14,
    back: 16,
    head: 'sunken',
    arms: 'nacelle',
    ax: 36,
    aw: 12,
    rear: 'vents',
    dorsal: true,
    lw: 12,
    hx: 12,
  },
  [MiniatureProfile.MissileCarrier]: {
    tw: 22,
    front: -16,
    back: 18,
    head: 'sunken',
    launcher: 'twin-racks',
    ax: 0,
    aw: 0,
    rear: 'vents',
    lw: 12,
    hx: 10,
  },
  [MiniatureProfile.Juggernaut]: {
    tw: 30,
    front: -22,
    back: 20,
    head: 'block',
    pauldron: 'block',
    arms: 'fist',
    ax: 41,
    aw: 14,
    launcher: 'shoulder',
    rear: 'reactor',
    lw: 15,
    hx: 13,
  },
};

/** Striding legs: left foot planted forward, right foot pushing off behind. */
export function stridingLegs({ lw, hx, front, back }: IBipedSpec): IMiniPart[] {
  const h = lw / 2;
  const leftLeg: Pt[] = [
    [-hx - h, 4],
    [-hx + h, 4],
    [-hx + h + 1, front - 10],
    [-hx, front - 16],
    [-hx - h - 1, front - 10],
  ];
  const leftFoot: Pt[] = [
    [-hx - h - 3, front - 12],
    [-hx, front - 22],
    [-hx + h + 3, front - 12],
    [-hx + h + 2, front - 6],
    [-hx - h - 2, front - 6],
  ];
  const rightLeg: Pt[] = [
    [hx - h, -2],
    [hx + h, -2],
    [hx + h + 1, back + 12],
    [hx, back + 16],
    [hx - h - 1, back + 12],
  ];
  const rightFoot: Pt[] = [
    [hx - h - 2, back + 8],
    [hx + h + 2, back + 8],
    [hx + h + 3, back + 16],
    [hx, back + 20],
    [hx - h - 3, back + 16],
  ];
  return [
    { kind: 'leg', tone: MiniTone.Dark, pts: leftLeg },
    { kind: 'leg', tone: MiniTone.Dark, pts: rightLeg },
    {
      kind: 'foot',
      tone: MiniTone.Hull,
      pts: leftFoot,
      facets: [{ pts: leftFoot.slice(0, 3), light: 0.3 }],
    },
    { kind: 'foot', tone: MiniTone.Hull, pts: rightFoot },
  ];
}

export function rearPack({ rear, tw, back }: IBipedSpec): IMiniPart[] {
  if (rear === 'jets') {
    const nozzle: Pt[] = [
      [-11, back - 6],
      [-3, back - 6],
      [-2, back + 8],
      [-7, back + 12],
      [-12, back + 8],
    ];
    return pair({
      kind: 'jump-jet',
      tone: MiniTone.Metal,
      pts: nozzle,
      facets: [
        {
          pts: [
            [-9, back + 4],
            [-5, back + 4],
            [-7, back + 9],
          ],
          light: 0.7,
        },
      ],
    });
  }
  if (rear === 'reactor') {
    const hump: Pt[] = [
      [-16, back - 8],
      [16, back - 8],
      [20, back + 6],
      [12, back + 12],
      [-12, back + 12],
      [-20, back + 6],
    ];
    return [
      {
        kind: 'rear',
        tone: MiniTone.Dark,
        pts: hump,
        facets: [-10, -4, 2, 8].map((x) => ({
          pts: [
            [x, back - 2],
            [x + 3, back - 2],
            [x + 3, back + 9],
            [x, back + 9],
          ] as Pt[],
          light: -0.6,
        })),
      },
    ];
  }
  const w = tw - 8;
  const vents: Pt[] = [
    [-w, back - 6],
    [w, back - 6],
    [w - 3, back + 6],
    [-w + 3, back + 6],
  ];
  return [
    {
      kind: 'rear',
      tone: MiniTone.Dark,
      pts: vents,
      facets: [-w + 5, -2, w - 9].map((x) => ({
        pts: [
          [x, back - 3],
          [x + 4, back - 3],
          [x + 4, back + 3],
          [x, back + 3],
        ] as Pt[],
        light: -0.6,
      })),
    },
  ];
}

export function arms(spec: IBipedSpec): IMiniPart[] {
  const { arms: style, ax, aw, front, back } = spec;
  if (!style) return [];
  const h = aw / 2;
  if (style === 'nacelle') {
    const pod: Pt[] = [
      [-ax - h, front - 10],
      [-ax + h, front - 10],
      [-ax + h + 2, back],
      [-ax, back + 5],
      [-ax - h - 2, back],
    ];
    const barrels: Pt[] = [
      [-ax - 4, front - 22],
      [-ax + 4, front - 22],
      [-ax + 4, front - 10],
      [-ax - 4, front - 10],
    ];
    return [
      ...pair({
        kind: 'barrel',
        tone: MiniTone.Metal,
        pts: barrels,
        facets: [
          {
            pts: [
              [-ax - 1, front - 22],
              [-ax + 1, front - 22],
              [-ax + 1, front - 10],
              [-ax - 1, front - 10],
            ],
            light: -0.7,
          },
        ],
      }),
      ...pair({
        kind: 'arm',
        tone: MiniTone.Plate,
        pts: pod,
        facets: [
          {
            pts: [pod[0], pod[1], [-ax + h, front - 2], [-ax - h, front - 2]],
            light: 0.35,
          },
          {
            pts: [[-ax + 1, front - 2], [-ax + h, front - 2], pod[2], pod[3]],
            light: -0.3,
          },
        ],
      }),
    ];
  }
  const fist = style === 'fist';
  const top = fist ? front - 6 : front + 2;
  const forearm: Pt[] = [
    [-ax - h, top],
    [-ax + h, top],
    [-ax + h + 1, back - 2],
    [-ax, back + 4],
    [-ax - h - 1, back - 2],
  ];
  const parts: IMiniPart[] = [];
  if (!fist) {
    parts.push(
      ...pair({
        kind: 'barrel',
        tone: MiniTone.Metal,
        pts: [
          [-ax - 2.5, front - 18],
          [-ax + 2.5, front - 18],
          [-ax + 2.5, top],
          [-ax - 2.5, top],
        ],
      }),
    );
  }
  parts.push(
    ...pair({
      kind: 'arm',
      tone: MiniTone.Hull,
      pts: forearm,
      facets: [
        {
          pts: [forearm[0], forearm[1], [-ax + h, top + 7], [-ax - h, top + 7]],
          light: 0.4,
        },
        {
          pts: [[-ax + 1, top + 7], [-ax + h, top + 7], forearm[2], forearm[3]],
          light: -0.28,
        },
      ],
    }),
  );
  return parts;
}

export function torso({ tw, front, back }: IBipedSpec): IMiniPart {
  const pts: Pt[] = [
    [-tw + 8, front],
    [tw - 8, front],
    [tw, front + 10],
    [tw - 2, back - 8],
    [tw - 10, back],
    [-tw + 10, back],
    [-tw + 2, back - 8],
    [-tw, front + 10],
  ];
  return {
    kind: 'torso',
    tone: MiniTone.Plate,
    pts,
    facets: [
      {
        pts: [pts[0], pts[1], [tw - 13, front + 9], [-tw + 13, front + 9]],
        light: 0.42,
      },
      {
        pts: [pts[7], [-tw + 13, front + 9], [-tw + 12, back - 9], pts[6]],
        light: 0.16,
      },
      {
        pts: [[tw - 13, front + 9], pts[2], pts[3], [tw - 12, back - 9]],
        light: -0.26,
      },
      {
        pts: [[-tw + 12, back - 9], [tw - 12, back - 9], pts[4], pts[5]],
        light: -0.38,
      },
      {
        pts: [
          [-1, front + 9],
          [1, front + 9],
          [1, back - 9],
          [-1, back - 9],
        ],
        light: -0.3,
      },
    ],
  };
}
