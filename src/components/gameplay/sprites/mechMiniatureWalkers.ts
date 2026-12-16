/**
 * Non-biped miniature layouts: the armless bird-legged strider and the
 * four-legged quad.
 *
 * @spec openspec/specs/unit-sprite-system/spec.md
 *        §Homemade Silhouette Sprite Catalog
 */

import { type IMiniPart, type Pt, MiniTone, pair } from './mechMiniatureParts';

// =============================================================================
// Strider (armless bird-legged light walker)
// =============================================================================

export function striderParts(): IMiniPart[] {
  const leg: Pt[] = [
    [-12, -6],
    [-32, -16],
    [-40, -8],
    [-35, 3],
    [-14, 6],
  ];
  const claw: Pt[] = [
    [-43, -14],
    [-38, -29],
    [-31, -16],
    [-36, -10],
  ];
  const pod: Pt[] = [
    [-11, -24],
    [11, -24],
    [22, -12],
    [22, 10],
    [12, 20],
    [-12, 20],
    [-22, 10],
    [-22, -12],
  ];
  return [
    ...pair({
      kind: 'leg',
      tone: MiniTone.Dark,
      pts: leg,
      facets: [{ pts: [leg[0], leg[1], [-33, -10], [-13, 0]], light: 0.25 }],
    }),
    ...pair({ kind: 'foot', tone: MiniTone.Hull, pts: claw }),
    ...pair({
      kind: 'barrel',
      tone: MiniTone.Metal,
      pts: [
        [-9, -38],
        [-5, -38],
        [-5, -22],
        [-9, -22],
      ],
    }),
    {
      kind: 'rear',
      tone: MiniTone.Dark,
      pts: [
        [-10, 16],
        [10, 16],
        [7, 26],
        [-7, 26],
      ],
      facets: [
        {
          pts: [
            [-2, 18],
            [2, 18],
            [2, 24],
            [-2, 24],
          ],
          light: -0.6,
        },
      ],
    },
    {
      kind: 'torso',
      tone: MiniTone.Plate,
      pts: pod,
      facets: [
        { pts: [pod[0], pod[1], [8, -14], [-8, -14]], light: 0.45 },
        { pts: [pod[7], [-8, -14], [-9, 8], pod[6]], light: 0.18 },
        { pts: [[8, -14], pod[2], pod[3], [9, 8]], light: -0.25 },
        { pts: [[-9, 8], [9, 8], pod[4], pod[5]], light: -0.35 },
      ],
    },
    {
      kind: 'visor',
      tone: MiniTone.Visor,
      pts: [
        [-9, -21],
        [9, -21],
        [7, -16],
        [-7, -16],
      ],
    },
    {
      kind: 'team-accent',
      tone: MiniTone.Accent,
      pts: [
        [-12, 4],
        [12, 4],
        [10, 8],
        [-10, 8],
      ],
    },
  ];
}

// =============================================================================
// Quad
// =============================================================================

export function quadParts(): IMiniPart[] {
  const frontLeg: Pt[] = [
    [-18, -22],
    [-28, -28],
    [-44, -42],
    [-40, -48],
    [-22, -36],
    [-12, -30],
  ];
  const rearLeg: Pt[] = [
    [-18, 22],
    [-28, 28],
    [-44, 42],
    [-40, 48],
    [-22, 36],
    [-12, 30],
  ];
  const hull: Pt[] = [
    [-14, -38],
    [14, -38],
    [28, -24],
    [28, 26],
    [16, 38],
    [-16, 38],
    [-28, 26],
    [-28, -24],
  ];
  return [
    ...pair({
      kind: 'leg',
      tone: MiniTone.Dark,
      pts: frontLeg,
      facets: [
        { pts: [frontLeg[2], frontLeg[3], [-34, -44], [-36, -38]], light: 0.3 },
      ],
    }),
    ...pair({ kind: 'leg', tone: MiniTone.Dark, pts: rearLeg }),
    {
      kind: 'torso',
      tone: MiniTone.Plate,
      pts: hull,
      facets: [
        { pts: [hull[0], hull[1], [10, -28], [-10, -28]], light: 0.42 },
        { pts: [hull[7], [-10, -28], [-14, 24], hull[6]], light: 0.15 },
        { pts: [[10, -28], hull[2], hull[3], [14, 24]], light: -0.26 },
        { pts: [[-14, 24], [14, 24], hull[4], hull[5]], light: -0.38 },
      ],
    },
    {
      kind: 'team-accent',
      tone: MiniTone.Accent,
      pts: [
        [-20, 14],
        [20, 14],
        [18, 19],
        [-18, 19],
      ],
    },
    ...pair({
      kind: 'barrel',
      tone: MiniTone.Metal,
      pts: [
        [-8, -42],
        [-4, -42],
        [-4, -14],
        [-8, -14],
      ],
    }),
    {
      kind: 'turret',
      tone: MiniTone.Hull,
      pts: [
        [-10, -18],
        [10, -18],
        [15, -6],
        [10, 8],
        [-10, 8],
        [-15, -6],
      ],
      facets: [
        {
          pts: [
            [-10, -18],
            [10, -18],
            [12, -12],
            [-12, -12],
          ],
          light: 0.45,
        },
      ],
    },
    {
      kind: 'visor',
      tone: MiniTone.Visor,
      pts: [
        [-11, -35],
        [11, -35],
        [9, -31],
        [-9, -31],
      ],
    },
  ];
}
