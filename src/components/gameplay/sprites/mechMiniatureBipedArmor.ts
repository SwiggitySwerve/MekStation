/**
 * Biped miniature armour details: pauldrons, launcher racks, cockpit and
 * visor, team accent stripe, dorsal cannon and LAM wings.
 *
 * @spec openspec/specs/unit-sprite-system/spec.md
 *        §Homemade Silhouette Sprite Catalog
 */

import type { IBipedSpec } from './mechMiniatureBipedBody';

import {
  type IMiniFacet,
  type IMiniPart,
  type Pt,
  MiniTone,
  pair,
} from './mechMiniatureParts';

export function pauldrons({ pauldron, tw, front }: IBipedSpec): IMiniPart[] {
  if (!pauldron) return [];
  const f = front;
  const pts: Pt[] =
    pauldron === 'short'
      ? [
          [-tw - 7, f + 3],
          [-tw + 7, f],
          [-tw + 9, f + 15],
          [-tw - 5, f + 19],
        ]
      : pauldron === 'angled'
        ? [
            [-tw - 12, f + 6],
            [-tw + 5, f - 3],
            [-tw + 12, f + 13],
            [-tw + 4, f + 26],
            [-tw - 11, f + 23],
          ]
        : [
            [-tw - 15, f - 1],
            [-tw + 8, f - 5],
            [-tw + 11, f + 24],
            [-tw - 15, f + 27],
          ];
  return pair({
    kind: 'pauldron',
    tone: MiniTone.Plate,
    pts,
    facets: [
      {
        pts: [
          pts[0],
          pts[1],
          [pts[1][0] - 2, pts[1][1] + 7],
          [pts[0][0] + 2, pts[0][1] + 7],
        ],
        light: 0.45,
      },
      {
        pts: [
          [pts[0][0] + 3, pts[0][1] + 9],
          [pts[1][0] - 2, pts[1][1] + 9],
          [pts[1][0] - 2, pts[1][1] + 13],
          [pts[0][0] + 3, pts[0][1] + 13],
        ],
        light: 0,
        accent: true,
      },
    ],
  });
}

export function launchers({ launcher, tw, front }: IBipedSpec): IMiniPart[] {
  if (!launcher) return [];
  const tubes = (x: number, y: number): IMiniFacet[] =>
    [0, 1].flatMap((c) =>
      [0, 1].map((r) => ({
        pts: [
          [x + c * 6, y + r * 6],
          [x + c * 6 + 4, y + r * 6],
          [x + c * 6 + 4, y + r * 6 + 4],
          [x + c * 6, y + r * 6 + 4],
        ] as Pt[],
        light: -0.75,
      })),
    );
  if (launcher === 'shoulder') {
    const x = tw - 12;
    const box: Pt[] = [
      [x, front - 4],
      [x + 15, front - 4],
      [x + 16, front + 12],
      [x - 1, front + 12],
    ];
    return [
      {
        kind: 'launcher',
        tone: MiniTone.Hull,
        pts: box,
        facets: tubes(x + 2.5, front - 1),
      },
    ];
  }
  const x = -tw - 16;
  const rack: Pt[] = [
    [x, front - 6],
    [x + 18, front - 8],
    [x + 19, front + 20],
    [x - 1, front + 22],
  ];
  return pair({
    kind: 'launcher',
    tone: MiniTone.Plate,
    pts: rack,
    facets: [
      { pts: [rack[0], rack[1], [x + 18, front - 2], [x, front]], light: 0.4 },
      ...tubes(x + 3.5, front + 3),
    ],
  });
}

export function head({ head: style, front }: IBipedSpec): IMiniPart[] {
  const f = front;
  if (style === 'pointed') {
    const hood: Pt[] = [
      [0, f - 18],
      [10, f - 4],
      [8, f + 8],
      [-8, f + 8],
      [-10, f - 4],
    ];
    return [
      {
        kind: 'head',
        tone: MiniTone.Plate,
        pts: hood,
        facets: [{ pts: [hood[0], [0, f + 8], hood[3], hood[4]], light: 0.3 }],
      },
      {
        kind: 'visor',
        tone: MiniTone.Visor,
        pts: [
          [-6, f - 4],
          [6, f - 4],
          [4, f + 1],
          [-4, f + 1],
        ],
      },
    ];
  }
  if (style === 'block') {
    const hood: Pt[] = [
      [-10, f - 11],
      [10, f - 11],
      [13, f + 4],
      [-13, f + 4],
    ];
    return [
      {
        kind: 'head',
        tone: MiniTone.Plate,
        pts: hood,
        facets: [
          {
            pts: [
              [-13, f + 4],
              [13, f + 4],
              [12, f],
              [-12, f],
            ],
            light: -0.3,
          },
        ],
      },
      {
        kind: 'visor',
        tone: MiniTone.Visor,
        pts: [
          [-8, f - 9],
          [8, f - 9],
          [7, f - 4],
          [-7, f - 4],
        ],
      },
    ];
  }
  const hood: Pt[] = [
    [-12, f - 5],
    [12, f - 5],
    [10, f + 8],
    [-10, f + 8],
  ];
  return [
    { kind: 'head', tone: MiniTone.Dark, pts: hood },
    {
      kind: 'visor',
      tone: MiniTone.Visor,
      pts: [
        [-10, f - 3],
        [10, f - 3],
        [8, f + 2],
        [-8, f + 2],
      ],
    },
  ];
}

export function accentStripe({ tw, back }: IBipedSpec): IMiniPart {
  return {
    kind: 'team-accent',
    tone: MiniTone.Accent,
    pts: [
      [-tw + 9, back - 15],
      [tw - 9, back - 15],
      [tw - 11, back - 10],
      [-tw + 11, back - 10],
    ],
  };
}

export function dorsalCannon({ dorsal, front, back }: IBipedSpec): IMiniPart[] {
  if (!dorsal) return [];
  return [
    {
      kind: 'barrel',
      tone: MiniTone.Metal,
      pts: [
        [-3, front - 24],
        [3, front - 24],
        [3.5, back - 12],
        [-3.5, back - 12],
      ],
      facets: [
        {
          pts: [
            [-1, front - 24],
            [1, front - 24],
            [1, front - 6],
            [-1, front - 6],
          ],
          light: -0.7,
        },
      ],
    },
    {
      kind: 'turret',
      tone: MiniTone.Hull,
      pts: [
        [-8, front + 10],
        [8, front + 10],
        [10, back - 12],
        [-10, back - 12],
      ],
      facets: [
        {
          pts: [
            [-8, front + 10],
            [8, front + 10],
            [8, front + 14],
            [-8, front + 14],
          ],
          light: 0.4,
        },
      ],
    },
  ];
}

export function lamWings({ tw, front, back }: IBipedSpec): IMiniPart[] {
  const wing: Pt[] = [
    [-tw + 4, front + 8],
    [-tw - 20, back + 4],
    [-tw - 15, back + 12],
    [-tw + 6, back + 2],
  ];
  return pair({
    kind: 'wing',
    tone: MiniTone.Hull,
    pts: wing,
    facets: [{ pts: [wing[0], wing[1], [-tw - 12, back + 2]], light: 0.35 }],
  });
}
