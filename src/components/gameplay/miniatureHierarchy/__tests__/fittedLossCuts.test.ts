/**
 * Fitted loss cuts: which cuts a print gets, what makes it fall back to the
 * default cuts, and what the committed data may hold.
 * @spec openspec/changes/artist-model-hotswap-no-procedural-fallback/specs/unit-sprite-system/spec.md
 */
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { logger } from '@/utils/logger';

import type { IMiniatureSurface } from '../../miniatureAssets/format';

import { defaultBipedSectionCuts } from '../bodySegmentation';
import committed from '../data/fittedLossCuts.json';
import {
  fittedEntryErrors,
  fittedLossCuts,
  lossSections,
  meshKey,
  type FittedBox,
} from '../fittedLossCuts';
import { SectionCutMode } from '../hardpoints';
import { SectionId as S } from '../sectionHierarchy';

function block(group: G, lo: number, hi: number): IMiniatureSurface {
  return {
    group,
    material: 'armor' as IMiniatureSurface['material'],
    positions: new Float32Array([-10, -5, lo, 10, -5, lo, 0, 5, hi]),
    normals: new Float32Array(9),
    indices: new Uint32Array([0, 1, 2]),
  };
}

const body = [block(G.Lower, 0, 20), block(G.Upper, 20, 50)];
const sha256 = 'ab'.repeat(32);
const asset = { id: 'test-print', board: { sha256 } };
const head: FittedBox = [
  0,
  0,
  42,
  0,
  0.34202,
  0.939693,
  -3,
  null,
  null,
  3,
  null,
  null,
];
const shin: FittedBox = [0, 0, 12, 0, 0, -1, null, null, null, 0, 4, null];
const leg = {
  [S.LEFT_THIGH]: shin,
  [S.LEFT_SHIN]: shin,
  [S.LEFT_FOOT]: shin,
};
const prints = {
  'test-print': {
    mesh: sha256.slice(0, 16),
    cuts: { [S.HEAD]: head, ...leg },
  },
};

describe('fittedLossCuts', () => {
  const defaults = defaultBipedSectionCuts(body);

  it('puts each fitted box in place of the default cut of its section', () => {
    const cuts = fittedLossCuts(asset, body, prints)!;
    expect(cuts.map((c) => c.section)).toEqual(defaults.map((c) => c.section));
    expect(cuts.find((c) => c.section === S.HEAD)).toEqual({
      section: S.HEAD,
      group: G.Upper,
      mode: SectionCutMode.CLIP_AND_CAP,
      plane: { point: [0, 0, 42], normal: [0, 0.34202, 0.939693] },
      bounds: { lo: [-3, -1e6, -1e6], hi: [3, 1e6, 1e6] },
      clipBounds: true,
    });
    expect(cuts.find((c) => c.section === S.LEFT_SHIN)).toEqual({
      section: S.LEFT_SHIN,
      group: G.Lower,
      mode: SectionCutMode.CLIP_AND_CAP,
      plane: { point: [0, 0, 12], normal: [0, 0, -1] },
      bounds: { lo: [-1e6, -1e6, -1e6], hi: [0, 4, 1e6] },
      clipBounds: true,
    });
  });

  it('keeps the default cut of every section without a box', () => {
    const fitted: readonly string[] = [S.HEAD, ...Object.keys(leg)];
    const rest = fittedLossCuts(asset, body, prints)!.filter(
      (c) => !fitted.includes(c.section),
    );
    expect(rest.length).toBeGreaterThan(0);
    expect(rest).toEqual(defaults.filter((c) => !fitted.includes(c.section)));
  });

  it('leaves the default cuts themselves as they were', () => {
    fittedLossCuts(asset, body, prints);
    expect(defaultBipedSectionCuts(body)).toEqual(defaults);
    expect(defaults.every((c) => c.clipBounds === undefined)).toBe(true);
  });

  it('has nothing for a print without an entry', () => {
    for (const id of ['other-print', 'constructor'])
      expect(fittedLossCuts({ ...asset, id }, body, prints)).toBeUndefined();
  });

  it('has nothing once the board mesh has changed', () => {
    const changed = { ...asset, board: { sha256: 'cd'.repeat(32) } };
    expect(fittedLossCuts(changed, body, prints)).toBeUndefined();
  });

  it('refuses a bad entry and says why', () => {
    const warn = jest.spyOn(logger, 'warn').mockImplementation(() => {});
    const bad = {
      'test-print': { ...prints['test-print'], cuts: { pelvis: head } },
    };
    expect(fittedLossCuts(asset, body, bad)).toBeUndefined();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('pelvis'));
    warn.mockRestore();
  });
});

describe('fittedEntryErrors', () => {
  const box = (at: number, ...values: (number | null)[]) => {
    const out = [...head];
    out.splice(at, values.length, ...values);
    return out;
  };
  const errors = (cuts: unknown, mesh: unknown = '0123456789abcdef') =>
    fittedEntryErrors({ mesh, cuts }).join('\n');

  it('accepts a good entry', () => {
    expect(fittedEntryErrors(prints['test-print'])).toEqual([]);
  });

  it.each([
    ['a section without a default cut', { pelvis: head }, 'unknown section'],
    ['a short box', { head: head.slice(1) }, '12 numbers'],
    ['a point that is no number', { head: box(0, null) }, 'finite'],
    ['a wall that is no number', { head: box(6, Infinity) }, 'finite'],
    ['a normal that is not a unit', { head: box(3, 0, 0, 2) }, 'unit'],
    ['a box without width', { head: box(6, 3) }, 'empty box'],
    [
      'a box wholly on the kept side',
      { head: box(3, 0, 0, 1, null, null, null, null, null, 41) },
      'removes nothing',
    ],
    ['no cuts', {}, 'no cuts'],
    [
      'a loss with only a part of its sections',
      { [S.LEFT_SHIN]: shin },
      'left_leg: only a part',
    ],
  ])('refuses %s', (_, cuts, reason) => {
    expect(errors(cuts)).toContain(reason);
  });

  it('refuses a mesh name that is not 16 hex digits', () => {
    expect(errors({ head }, 'abc')).toContain('mesh');
    expect(errors({ head }, null)).toContain('mesh');
  });

  it('refuses anything that is not an entry', () => {
    expect(fittedEntryErrors(null)).not.toEqual([]);
    expect(fittedEntryErrors([])).not.toEqual([]);
  });
});

describe('the names of a fit', () => {
  it('takes a whole limb as one loss', () => {
    expect(lossSections('head')).toEqual([S.HEAD]);
    expect(lossSections('left_arm')).toEqual([
      S.LEFT_UPPER_ARM,
      S.LEFT_FOREARM,
      S.LEFT_HAND,
    ]);
    expect(lossSections('right_leg')).toEqual([
      S.RIGHT_THIGH,
      S.RIGHT_SHIN,
      S.RIGHT_FOOT,
    ]);
  });

  it('takes a side torso without its arm, which has its own boxes', () => {
    expect(lossSections('left_torso')).toEqual([S.LEFT_TORSO]);
    expect(lossSections('right_torso')).toEqual([S.RIGHT_TORSO]);
    const entry = (cuts: object) => ({ ...prints['test-print'], cuts });
    expect(fittedEntryErrors(entry({ 'left-torso': head }))).toEqual([]);
  });

  it('names a mesh by the start of its hash', () => {
    expect(meshKey('0123456789abcdef'.repeat(4))).toBe('0123456789abcdef');
  });
});

describe('the committed fitted loss cuts', () => {
  const entries = Object.entries(committed as Record<string, unknown>);

  it('holds only good entries', () => {
    expect(entries.length).toBeGreaterThan(0);
    const faults = entries.flatMap(([id, entry]) =>
      fittedEntryErrors(entry).map((error) => `${id}: ${error}`),
    );
    expect(faults).toEqual([]);
  });
});
