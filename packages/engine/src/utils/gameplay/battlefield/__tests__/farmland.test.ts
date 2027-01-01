/** What every map with farmland keeps to, and its pinned maps. */
import { createHash } from 'node:crypto';

import { surveyed } from './countryRules';
import { madeMap, TOWN_SITES } from './townMap';

describe.each([8, 12] as const)('farmland at radius %i', (radius) => {
  const { found, shutIn, stuck, maps, dropped, twins } = surveyed(
    'farmland',
    radius,
    radius === 12 ? 10 : 20,
  );

  it('is never left out', () => {
    expect(maps).toBeGreaterThan(50);
    expect(dropped).toBe(0);
  });

  it('has every farm on a track to the road, fields on free even ground and every guarantee', () => {
    expect(found).toEqual([]);
  });

  it('shuts in no ground that is open without it', () => {
    expect(twins).toBeGreaterThan(5);
    expect(shutIn).toEqual([]);
  });

  it('shuts in no vehicle that could drive away without it', () => {
    expect(stuck).toEqual([]);
  });
});

it('gives the same farmland for the same seed', () => {
  const hashes = TOWN_SITES.flatMap((site) =>
    ([8, 12] as const).flatMap((radius) =>
      [1, 2].map((seed) => {
        const { hexes } = madeMap(
          { ...site, settlement: 'farmland' },
          seed,
          radius,
        );
        const hash = createHash('sha256').update(JSON.stringify(hexes));
        return `${site.landform} ${site.water} ${radius} ${seed} ${hash.digest('hex').slice(0, 16)}`;
      }),
    ),
  );
  expect(hashes).toMatchInlineSnapshot(`
[
  "plain none 8 1 da271c7f9459c327",
  "plain none 8 2 b42e9e197d85f47b",
  "plain none 12 1 fec15f5fdda814ce",
  "plain none 12 2 7aa68b6c1dc7c542",
  "plain river 8 1 cb169c46b4a769f5",
  "plain river 8 2 5c9a8025d562a4ad",
  "plain river 12 1 de4128a86f538138",
  "plain river 12 2 4554f23fb08c05c6",
  "plain lake 8 1 8372caeb03247681",
  "plain lake 8 2 840ee460e6f00026",
  "plain lake 12 1 a9233fb49f25c44b",
  "plain lake 12 2 0035f4a414c8e472",
  "hills none 8 1 d4a5d28b079ff3dd",
  "hills none 8 2 0f1736163411920d",
  "hills none 12 1 bc1a86c91b8674b0",
  "hills none 12 2 a9e7eaeca3630a9b",
  "hills river 8 1 8b3d64e46357b9ee",
  "hills river 8 2 090750a5e4df5cfa",
  "hills river 12 1 a8079224e88d3205",
  "hills river 12 2 f717e181b4b57016",
  "hills lake 8 1 af9192856936deed",
  "hills lake 8 2 387cc12e29c340a8",
  "hills lake 12 1 57b777b1aed6205c",
  "hills lake 12 2 3ee09c0f6f2865eb",
  "valley river 8 1 45a00cfd28694eee",
  "valley river 8 2 d0696aabc61600c2",
  "valley river 12 1 ff8d9203c3a14bf5",
  "valley river 12 2 ffd43447a23900a7",
]
`);
});
