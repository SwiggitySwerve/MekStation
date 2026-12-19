/**
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md
 */
import {
  copyFileSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';

import { parseInspectArgs, runInspect } from '../mounts/inspect';
import { parseReviewArgs, runReview } from '../mounts/review';
import {
  BOARD_POSES,
  CLOSE_VIEWS,
  ReviewSection,
  reviewLayout,
  STUDIO_VIEWS,
} from '../mounts/reviewSheet';
import {
  boxesOverlap,
  hex,
  LABEL,
  placeLabels,
  renderShellSheet,
  SHELL_VIEWS,
  shellColour,
  type IShellSource,
} from '../mounts/shellSheet';

/** `count` unit cubes on a grid; cubes 0 and 1 share a face. */
function cubes(count: number): IShellSource {
  const positions: number[] = [],
    indices: number[] = [];
  const faces = [
    [0, 2, 1],
    [0, 3, 2],
    [4, 5, 6],
    [4, 6, 7],
    [0, 1, 5],
    [0, 5, 4],
    [1, 2, 6],
    [1, 6, 5],
    [2, 3, 7],
    [2, 7, 6],
    [3, 0, 4],
    [3, 4, 7],
  ];
  const shells = [];
  for (let n = 0; n < count; n++) {
    const x = n === 1 ? 1 : (n % 10) * 1.6,
      y = (n % 3) * 0.4,
      z = n === 1 ? 0 : Math.floor(n / 10) * 1.6;
    const base = positions.length / 3;
    for (const [dx, dy, dz] of [
      [0, 0, 0],
      [1, 0, 0],
      [1, 1, 0],
      [0, 1, 0],
      [0, 0, 1],
      [1, 0, 1],
      [1, 1, 1],
      [0, 1, 1],
    ])
      positions.push(x + dx, y + dy, z + dz);
    for (const f of faces) indices.push(...f.map((v) => v + base));
    shells.push({
      id: n,
      triangles: 12,
      lo: [x, y, z] as const,
      hi: [x + 1, y + 1, z + 1] as const,
    });
  }
  return {
    modelId: 'synthetic',
    positions: Float32Array.from(positions),
    indices: Uint32Array.from(indices),
    shells,
  };
}

describe('shell sheet', () => {
  it('gives every ordinal one stable, distinct, saturated colour', () => {
    const colours = Array.from({ length: 70 }, (_, i) => hex(shellColour(i)));
    expect(new Set(colours).size).toBe(70);
    expect(Array.from({ length: 70 }, (_, i) => hex(shellColour(i)))).toEqual(
      colours,
    );
    for (let i = 0; i < 70; i++) {
      const [r, g, b] = shellColour(i);
      expect(Math.max(r, g, b) - Math.min(r, g, b)).toBeGreaterThan(60);
    }
    expect(colours.slice(0, 3)).toEqual(['#e66c37', '#18bf7a', '#e077ee']);
  });

  it('keeps the camera list stable', () => {
    expect(SHELL_VIEWS.map((v) => [v.view, v.azimuth, v.elevation])).toEqual([
      ['front', 0, 0],
      ['back', 180, 0],
      ['left', 270, 0],
      ['right', 90, 0],
      ['top', 0, 90],
      ['front-right', 40, 25],
      ['front-left', 320, 25],
    ]);
  });

  it('labels a 70-shell print without overlapping labels, the same way twice', async () => {
    const source = cubes(70);
    const a = await renderShellSheet(source);
    const b = await renderShellSheet(source);
    expect(a.png.equals(b.png)).toBe(true);
    expect(a.table).toEqual(b.table);
    expect(a.table.sheet.width).toBeGreaterThanOrEqual(1600);
    for (const view of a.table.views) {
      expect(view.labels.length).toBeGreaterThan(0);
      const [cx, cy, cw, ch] = view.cell;
      for (const [i, l] of view.labels.entries()) {
        const [x, y, w, h] = l.box;
        expect(x).toBeGreaterThanOrEqual(cx);
        expect(y).toBeGreaterThanOrEqual(cy);
        expect(x + w).toBeLessThanOrEqual(cx + cw);
        expect(y + h).toBeLessThanOrEqual(cy + ch);
        for (const other of view.labels.slice(i + 1))
          expect(boxesOverlap(l.box, other.box)).toBe(false);
      }
    }
    const front = a.table.views.find((v) => v.view === 'front')!;
    expect(front.labels).toHaveLength(70);
  });

  it('tabulates bounds, centroid, signed volume and touching shells', async () => {
    const { table } = await renderShellSheet(cubes(70));
    const [s0, s1, s2] = table.shells;
    expect(s0).toMatchObject({
      id: 0,
      triangles: 12,
      lo: [0, 0, 0],
      hi: [1, 1, 1],
      centroid: [0.5, 0.5, 0.5],
      signedVolume: 1,
    });
    expect(s0.touches).toContain(1);
    expect(s1.touches).toContain(0);
    expect(s2.touches).not.toContain(0);
  });

  it('hides or isolates shells but keeps every shell in the table', async () => {
    const source = cubes(3);
    await expect(
      renderShellSheet(source, { minTriangles: 13 }),
    ).rejects.toThrow(/No shell is left/);
    const zoom = await renderShellSheet(source, {
      zoom: { shells: [2] },
      highlight: [2],
    });
    expect(
      zoom.table.shells.map((s) => [s.id, s.hidden, s.highlighted]),
    ).toEqual([
      [0, true, false],
      [1, true, false],
      [2, false, true],
    ]);
    expect(zoom.table.shells[2].visibleIn).toHaveLength(7);
    await expect(renderShellSheet(source, { highlight: [3] })).rejects.toThrow(
      /Unknown shell 3/,
    );
  });

  it('rejects a shell table that does not match the mesh', async () => {
    const source = cubes(3);
    await expect(
      renderShellSheet({ ...source, shells: source.shells.slice(0, 2) }),
    ).rejects.toThrow(/2 shells; the mesh has 3/);
    await expect(
      renderShellSheet({
        ...source,
        shells: source.shells.map((s, i) =>
          i === 1 ? { ...s, triangles: 11 } : s,
        ),
      }),
    ).rejects.toThrow(/Shell 1 lists 11 triangles/);
    await expect(
      renderShellSheet({
        ...source,
        shells: source.shells.map((s, i) =>
          i === 2 ? { ...s, hi: [9, 9, 9] as const } : s,
        ),
      }),
    ).rejects.toThrow(/Shell 2 bounds/);
  });

  it('packs dense label columns without overlap and refuses overflow', () => {
    const frame = { left: 200, right: 600, top: 0, bottom: 400, columns: 2 };
    const anchors = Array.from({ length: 70 }, (_, id) => ({
      id,
      x: 400,
      y: 200,
    }));
    const labels = placeLabels(anchors, frame);
    expect(labels).toHaveLength(70);
    for (const [i, l] of labels.entries()) {
      expect(l.box[1]).toBeGreaterThanOrEqual(0);
      expect(l.box[1] + LABEL.height).toBeLessThanOrEqual(400);
      for (const other of labels.slice(i + 1))
        expect(boxesOverlap(l.box, other.box)).toBe(false);
    }
    expect(() =>
      placeLabels(
        Array.from({ length: 80 }, (_, id) => ({ id, x: 400, y: 200 })),
        frame,
      ),
    ).toThrow(/exceed/);
  });
});

describe('review sheet', () => {
  it('keeps the camera and pose lists stable', () => {
    expect(STUDIO_VIEWS.map((v) => [v.key, v.angle, !!v.top])).toEqual([
      ['hero', 143, false],
      ['front', 180, false],
      ['side', 103, false],
      ['opposite', 222, false],
      ['rear', 0, false],
      ['top', 180, true],
    ]);
    expect(CLOSE_VIEWS.map((v) => v.key)).toEqual(['hero', 'front', 'side']);
    expect(
      BOARD_POSES.map((p) => [p.key, p.headingSteps, p.twistSteps, p.posture]),
    ).toEqual([
      ['table', 2, 0, 'standing'],
      ['twist-minus', 2, -1, 'standing'],
      ['twist-plus', 2, 1, 'standing'],
      ['prone', 2, 0, 'prone'],
      ['wrecked', 2, 0, 'wrecked'],
    ]);
  });

  it('lays out every cell once, inside the page and without overlap', () => {
    const input = {
      width: 1800,
      models: ['base', 'trial'],
      regions: ['forearm'],
      play: [76, 70] as const,
      x4: [330, 230] as const,
    };
    const layout = reviewLayout(input);
    expect(reviewLayout(input)).toEqual(layout);
    const count = (s: ReviewSection) =>
      layout.cells.filter((c) => c.section === s).length;
    expect(count(ReviewSection.Studio)).toBe(12);
    expect(count(ReviewSection.Close)).toBe(6);
    expect(count(ReviewSection.Zoom)).toBe(20);
    expect(count(ReviewSection.Play)).toBe(40);
    expect(layout.width).toBe(1800);
    expect(layout.cells[0].rect).toEqual([0, 110, 300, 312]);
    for (const [i, c] of layout.cells.entries()) {
      const [x, y, w, h] = c.rect;
      expect(x + w).toBeLessThanOrEqual(layout.width);
      expect(y + h).toBeLessThanOrEqual(layout.height);
      expect(c.title.length).toBeGreaterThan(0);
      for (const d of layout.cells.slice(i + 1))
        expect(boxesOverlap(c.rect, d.rect)).toBe(false);
    }
    // Wide 4x cells widen the page instead of shrinking below play size.
    expect(reviewLayout({ ...input, x4: [400, 230] }).width).toBe(5 * 412);
  });
});

describe('CLIs', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'mount-sheets-'));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('review rejects bad arguments and a missing pack or model', async () => {
    expect(() => parseReviewArgs(['--model', 'x/y'])).toThrow(/Usage/);
    expect(() => parseReviewArgs(['--model', 'x/y', '--out', 'a.jpg'])).toThrow(
      /\.png/,
    );
    expect(() =>
      parseReviewArgs(['--model', 'x/y', '--out', 'a.png', '--tonnage', '-5']),
    ).toThrow(/tonnage/);
    await expect(
      runReview([
        '--model',
        join(dir, 'trial-panther-8z'),
        '--out',
        join(dir, 'o.png'),
      ]),
    ).rejects.toThrow(/No manifest\.json/);
    await expect(
      runReview([
        '--model',
        'public/miniature-mounts/no-such-trial',
        '--out',
        join(dir, 'o.png'),
      ]),
    ).rejects.toThrow(/is not in/);
  });

  itWithModels(
    'review rejects a missing or mismatched model file',
    async () => {
      const id = 'trial-panther-8z';
      copyFileSync(
        'public/miniature-mounts/manifest.json',
        join(dir, 'manifest.json'),
      );
      copyFileSync(
        `public/miniature-mounts/${id}.studio.glb`,
        join(dir, `${id}.studio.glb`),
      );
      const out = join(dir, 'o.png');
      await expect(
        runReview(['--model', join(dir, id), '--out', out]),
      ).rejects.toThrow(/Missing .*board\.glb/);
      const board = readFileSync(`public/miniature-mounts/${id}.board.glb`);
      board[board.length - 1] ^= 1;
      writeFileSync(join(dir, `${id}.board.glb`), board);
      await expect(
        runReview(['--model', join(dir, id), '--out', out]),
      ).rejects.toThrow(/does not match its manifest digest/);
    },
  );

  it('inspect rejects bad arguments, an unknown model and a print it cannot find', async () => {
    expect(() =>
      parseInspectArgs(['panther-alley-cat-1', '--out', dir]),
    ).toThrow(/Usage/);
    expect(() =>
      parseInspectArgs(['a', 'b', '--sources', dir, '--out', dir]),
    ).toThrow(/One gallery model/);
    expect(() =>
      parseInspectArgs(['a', '--sources', dir, '--out', dir, '--zoom', 'x']),
    ).toThrow(/ordinals/);
    expect(
      parseInspectArgs(['a', '--sources', dir, 'other', '--out', dir]).sources,
    ).toEqual([dir, 'other']);
    await expect(
      runInspect(['no-such-model', '--sources', dir, '--out', dir]),
    ).rejects.toThrow(/Unknown gallery model/);
    await expect(
      runInspect(['panther-alley-cat-1', '--sources', dir, '--out', dir]),
    ).rejects.toThrow();
  });
});
