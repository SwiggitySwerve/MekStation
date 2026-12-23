/**
 * Battle damage on the released models, through the path the battle view
 * takes: `loadBattleParts` with a disclosed section loss, then
 * `omittedParts`. The result is measured against the calibrated cut table in
 * the app's data, read here directly: a cutter given no table falls back to
 * generic cuts and still removes something.
 *
 * The table cannot vouch for itself, so what it takes from each released
 * model is also pinned in `sectionDamage.expected.json`: per loss, and per
 * cut the triangles no other cut of that section takes. A moved, renamed or
 * deleted cut changes those numbers. After a deliberate calibration, copy
 * the new ones from the failure.
 * @spec openspec/changes/artist-model-hotswap-no-procedural-fallback/specs/unit-sprite-system/spec.md
 * @spec openspec/changes/artist-model-hotswap-no-procedural-fallback/specs/tactical-map-interface/spec.md
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { FiringArc } from '@/types/gameplay';

import type { ISectionCut } from '../../miniatureHierarchy/hardpoints';

import manifest from '../../../../../public/miniature-mounts/manifest.json';
import { describeWithModels } from '../../miniatureAssets/__tests__/modelFiles.test-support';
import { stockModel } from '../../miniatureAssets/catalog';
import { defaultBipedSectionCuts } from '../../miniatureHierarchy/bodySegmentation';
import tables from '../../miniatureHierarchy/data/preparedHardpoints.json';
import { PREPARED_HARDPOINTS } from '../../miniatureHierarchy/preparedHardpointRegistry';
import {
  omittedSectionsForLocations,
  type SectionId,
} from '../../miniatureHierarchy/sectionHierarchy';
import { workshopRoster } from '../../miniatureWorkshop/catalog';
import {
  MechPartMaterial,
  type MechPartGroup,
} from '../../tabletop/mechKitParts';
import { boardScaleFactor } from '../boardScale';
import { loadBattleParts } from '../loadBattleParts';
import { mountSignature } from '../mountTrialRoster';
import { omittedParts } from '../omittedParts';
import { resolveBody } from '../resolveBody';
import expected from './sectionDamage.expected.json';
import {
  damageMeter,
  trianglesOf,
  type ITriangle,
} from './sectionDamage.test-support';

jest.mock('../resolveBody', () => ({
  resolveBody: jest.fn(),
  resolveCustomBody: jest.fn(),
}));
// Which viewer may see a mount is proved in mountTrials.test.ts. Here the
// gate is opened for the mount under test.
jest.mock('../mountTrialRoster', () => ({
  ...jest.requireActual('../mountTrialRoster'),
  mountSignature: jest.fn(),
  depictedFittingsShown: () => true,
}));
jest.mock('../../miniatureWorkshop/stockLoadout', () => ({
  loadStockMounts: async () => [],
}));

/** Asset, the design whose unit shows it, tonnage. */
const MODELS = [
  ['panther-alley-cat-1', 'panther-pnt-9r', 35],
  ['trial-panther-new-kit', 'panther-pnt-9r', 35],
  ['wasp-wsp-1l', 'wasp-wsp-1l', 20],
  ['trial-wasp-srm', 'wasp-wsp-1l', 20],
  // The Wasp mount whose chest guns the plain print and the SRM mount lack.
  ['trial-wasp-wsp-1w', 'wasp-wsp-1w', 20],
  ['catapult-cplt-c1', 'catapult-cplt-c1', 65],
  ['trial-c1-lrm', 'catapult-cplt-c1', 65],
  // Prepared, but their tables carry no cuts: generic cuts.
  ['catapult-cplt-c3', 'catapult-cplt-c3', 65],
  ['catapult-cplt-k3', 'catapult-cplt-k3', 65],
  // No table at all: generic cuts.
  ['atlas-r3', 'atlas-as7-d', 100],
] as const;

const LOCATIONS = [
  'head',
  'left_torso',
  'right_torso',
  'left_arm',
  'right_arm',
  'left_leg',
  'right_leg',
];

/**
 * Where the cut leaves rim open today, in body units of length, by the
 * section or location lost. Measured on the released pack. Every other state
 * of these models, and every state of the Catapult C1 and its mount, opens
 * none, but for the left leg of the Catapult K3: it opens 0.24, under the 0.5
 * a state is allowed over its figure. Intact, every model is closed except for
 * 13 edges of the Catapult K3. A loss of two locations is named with `+`.
 *
 * In 16 of these states the figure is all the rim the cut makes: no cap
 * closes any of it today, so this test cannot see capping lost there. They
 * are the arm losses of the Panther and its mount (each arm, and both), the
 * right hand of the Catapult C3, and on the Atlas the head, the left upper
 * arm, both forearms, both hands, the right shin, the left arm, and the head
 * with the left torso.
 *
 * Open app defect: a Panther that loses an arm shows that opening on the
 * board.
 */
const OPEN_TODAY: Readonly<Record<string, Readonly<Record<string, number>>>> = {
  'panther-alley-cat-1': {
    'left-forearm': 47.62,
    'right-forearm': 83.76,
    'right-hand': 34.47,
    left_arm: 22.83,
    right_arm: 24.54,
    'left_arm+right_arm': 47.37,
  },
  'trial-panther-new-kit': {
    'left-forearm': 50.85,
    'right-forearm': 205.14,
    'right-hand': 58.67,
    left_arm: 26.88,
    right_arm: 28.22,
    'left_arm+right_arm': 55.09,
  },
  'wasp-wsp-1l': { 'left-torso': 12.9 },
  'trial-wasp-srm': { 'left-torso': 12.87 },
  'trial-wasp-wsp-1w': { 'left-torso': 12.87 },
  'catapult-cplt-c3': {
    'right-torso': 60.39,
    'right-upper-arm': 21.31,
    'left-forearm': 73.46,
    'right-forearm': 98.03,
    'left-hand': 45.39,
    'right-hand': 103.37,
    'left-thigh': 45.81,
    right_torso: 60.39,
    left_arm: 59.73,
    right_arm: 81.84,
    left_leg: 32.57,
    'left_arm+right_arm': 141.56,
    'left_torso+right_torso': 60.39,
  },
  'catapult-cplt-k3': {
    head: 2.55,
    'left-torso': 68.44,
    'left-forearm': 52.92,
    'right-forearm': 64.74,
    'left-hand': 38.82,
    'right-hand': 48.98,
    'left-thigh': 41.78,
    left_torso: 68.44,
    left_arm: 23.9,
    right_arm: 35.96,
    'left_arm+right_arm': 59.86,
    'left_torso+right_torso': 68.44,
    'head+left_torso': 70.99,
  },
  'atlas-r3': {
    head: 88.61,
    'left-upper-arm': 56.94,
    'left-forearm': 26.75,
    'right-forearm': 40.23,
    'left-hand': 33.11,
    'right-hand': 33.01,
    'right-thigh': 37.66,
    'right-shin': 32.86,
    left_arm: 51.67,
    right_arm: 35.45,
    right_leg: 36.28,
    'left_arm+right_arm': 87.11,
    // More than the two losses open apart: the head alone opens 88.61.
    'head+left_torso': 127.76,
  },
};

/** Losses of more than one location at once. */
const COMBINED = [
  ['left_arm', 'right_arm'],
  ['left_torso', 'right_torso'],
  ['head', 'left_torso'],
];

const EXPECTED: Readonly<
  Record<string, { byState: Record<string, number>; byCut: number[] }>
> = expected;

const designs = tables as unknown as readonly {
  readonly chassisId: string;
  readonly sectionCuts?: readonly ISectionCut[];
}[];
const realFetch = global.fetch;

beforeAll(() => {
  global.fetch = (async (url: string) => {
    const bytes = readFileSync(join('public', url.split('?')[0]));
    return { ok: true, arrayBuffer: async () => new Uint8Array(bytes).buffer };
  }) as unknown as typeof fetch;
});
afterAll(() => {
  global.fetch = realFetch;
});

it('loads every cut table, and each table has a model here', () => {
  expect(PREPARED_HARDPOINTS.dropped).toEqual([]);
  expect(PREPARED_HARDPOINTS.chassisIds).toEqual(
    designs.map((table) => table.chassisId),
  );
  const assets: readonly string[] = MODELS.map(([asset]) => asset);
  const bases = assets.map(baseOf);
  for (const { chassisId, sectionCuts } of designs) {
    expect(bases).toContain(chassisId);
    // A table with cuts is proved on the plain print and on a mount.
    if (!sectionCuts) continue;
    expect(assets).toContain(chassisId);
    expect(
      bases.filter((base) => base === chassisId).length,
    ).toBeGreaterThanOrEqual(2);
  }
});

it('has a model on which each calibrated cut takes something', () => {
  const idle = designs.flatMap(({ chassisId, sectionCuts = [] }) =>
    sectionCuts.flatMap(({ section }, n) =>
      MODELS.some(
        ([asset]) =>
          baseOf(asset) === chassisId && EXPECTED[asset].byCut[n] > 0,
      )
        ? []
        : [`${chassisId} ${n} ${section}`],
    ),
  );
  // One of the Wasp's chest-gun cuts clearly takes no triangle of its own.
  expect(idle).toEqual(['wasp-wsp-1l 4 left-torso']);
});

function baseOf(asset: string): string {
  const mount = manifest.models.find((model) => model.id === asset);
  return mount ? mount.mountTrial.baseId : asset;
}

async function loadIntact(asset: string, design: string, tonnage: number) {
  const mount = manifest.models.find((model) => model.id === asset);
  const recipe = workshopRoster.find(
    (r) => stockModel(design, mount?.id, tonnage, r.referenceId)?.id === asset,
  )!;
  jest.mocked(resolveBody).mockResolvedValue({ id: design, recipe, tonnage });
  jest.mocked(mountSignature).mockReturnValue(mount?.mountTrial.rosterHash);
  const parts = await loadBattleParts(
    {
      reference: design,
      tonnage,
      appearance: mount?.id,
      sectionLoss: true,
      weapons: [
        {
          id: 'one',
          name: 'Medium Laser',
          location: 'CENTER_TORSO',
          mountingArc: FiringArc.Front,
        },
      ],
    },
    new AbortController().signal,
  );
  // A refused mount or a missing file would quietly show another model.
  expect([...new Set(parts?.map((part) => part.assetId))]).toEqual([asset]);
  return parts!;
}

/** The cuts the generic rule gives a body without a table of its own. */
function genericCuts(intact: readonly ITriangle[]) {
  return defaultBipedSectionCuts(
    intact.map(({ group, points }) => ({
      group: group as MechPartGroup,
      material: MechPartMaterial.Armor,
      positions: new Float32Array(points.flat()),
      normals: new Float32Array(9),
      indices: new Uint32Array([0, 1, 2]),
    })),
  );
}

/** Each section the table cuts on its own, then each location the battle
 * view can report destroyed. */
function lossStates(cuts: readonly ISectionCut[]) {
  const states = new Map<string, [string, readonly SectionId[]]>();
  const add = (name: string, omitted: readonly SectionId[]) => {
    const key = omitted.join();
    if (!states.has(key)) states.set(key, [name, omitted]);
  };
  for (const { section } of cuts) add(section, [section]);
  for (const location of LOCATIONS)
    add(location, omittedSectionsForLocations([location]));
  for (const locations of COMBINED)
    add(locations.join('+'), omittedSectionsForLocations(locations));
  return [...states.values()];
}

describeWithModels('section damage on the released models', () => {
  it.each(MODELS)(
    'takes what the cuts name, and only that, from %s',
    async (asset, design, tonnage) => {
      const parts = await loadIntact(asset, design, tonnage);
      const scale = boardScaleFactor(tonnage);
      const intact = trianglesOf(parts, scale);
      const table = designs.find((t) => t.chassisId === baseOf(asset));
      const cuts = table?.sectionCuts ?? genericCuts(intact);
      const { measure, own } = damageMeter(intact, cuts);
      const allowed = OPEN_TODAY[asset] ?? {};
      const problems: string[] = [];
      const byState: Record<string, number> = {};
      const states = lossStates(cuts);
      expect(states.map(([name]) => name)).toEqual(
        expect.arrayContaining(Object.keys(allowed)),
      );
      for (const [name, omitted] of states) {
        const drawn = trianglesOf(omittedParts(parts, omitted), scale);
        const { taken, goneLeft, goneRight, stillDrawn, lost, newRim } =
          measure(drawn, omitted);
        byState[name] = taken;
        const report = (text: string) => problems.push(name + ': ' + text);
        if (!drawn.length) report('nothing is drawn');
        if (!taken) report('the cuts take no triangle');
        // A loss named for one side takes nothing from the other.
        const side = name.includes('+') ? null : /^(left|right)/.exec(name);
        const across = side && (side[0] === 'left' ? goneRight : goneLeft);
        // A few by the middle go either way: the generic cuts split at the
        // middle of a part's box, which is not always x = 0.
        if (across && across * 20 > goneLeft + goneRight)
          report(across + ' gone on the other side');
        if (stillDrawn) report(stillDrawn + ' inside the cut still drawn');
        if (lost) report(lost + ' outside every cut gone');
        if (newRim > (allowed[name] ?? 0) + 0.5)
          report('new open rim ' + newRim.toFixed(2));
      }
      expect({ problems, byState, byCut: own }).toEqual({
        problems: [],
        ...EXPECTED[asset],
      });
    },
    60_000,
  );
});
