/**
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import sharp from 'sharp';
import { BoxGeometry } from 'three';

import { partsFromSurfaces } from '@/components/gameplay/miniatureAssets/decode';
import {
  type IMechPart,
  MechPartGroup,
  MechPartMaterial,
} from '@/components/gameplay/tabletop/mechKitParts';

import { GALLERY_SHEET } from '../gallery/reviewLayout';
import {
  frameGalleryViews,
  renderGalleryViews,
  type IGalleryViews,
} from '../gallery/views';
import { SHEET_INK } from '../mounts/shellSheet';

function marker(width: number): IMechPart[] {
  return [
    {
      id: 'marker',
      group: MechPartGroup.Lower,
      material: MechPartMaterial.Armor,
      center: [0, 0, 20],
      size: [width, 3, 40],
      bevel: 0.3,
    },
  ];
}

const input: IGalleryViews = {
  chassis: 'Test & <Sample>',
  modelId: 'test-print',
  stockId: 'test-variant',
  loss: 'Left arm',
  original: marker(20),
  stripped: marker(10),
  stock: marker(30),
  custom: marker(40),
  damaged: marker(5),
};

describe('gallery preparation review sheet', () => {
  it('projects a fitted weapon onto its actual off-center pixels in each camera, at the same scale as the whole sheet', async () => {
    const mesh = new BoxGeometry(6, 3, 5).translate(-9, 8, 30);
    const gun = [
      {
        group: MechPartGroup.Upper,
        material: MechPartMaterial.Weapon,
        positions: new Float32Array(mesh.getAttribute('position').array),
        normals: new Float32Array(mesh.getAttribute('normal').array),
        indices: new Uint32Array(mesh.getIndex()!.array),
      },
    ];
    const data = { ...input, stock: partsFromSurfaces('sample', gun) };
    const sheet = await renderGalleryViews(data);
    const pixels = await sharp(sheet).removeAlpha().raw().toBuffer();
    const frame = frameGalleryViews(data);
    const boxes = frame.locate(gun);
    const { stages, cell, cameras, width } = GALLERY_SHEET;
    const x0 = stages.find((s) => s.key === 'stock')!.x;
    for (const { key, y: y0 } of cameras) {
      let left = Infinity,
        top = Infinity,
        right = -Infinity,
        bottom = -Infinity;
      for (let y = 0; y < cell.height; y++)
        for (let x = 0; x < cell.width; x++) {
          const off = 3 * (width * (y0 + y) + x0 + x);
          if ([0, 1, 2].every((c) => pixels[off + c] === SHEET_INK.panel[c]))
            continue;
          left = Math.min(x, left);
          top = Math.min(y, top);
          right = Math.max(x, right);
          bottom = Math.max(bottom, y);
        }
      const spot = boxes![key]!;
      expect(Math.abs(spot.x - left)).toBeLessThanOrEqual(2);
      expect(Math.abs(spot.y - top)).toBeLessThanOrEqual(2);
      expect(Math.abs(spot.x + spot.width - 1 - right)).toBeLessThanOrEqual(2);
      expect(Math.abs(spot.y + spot.height - 1 - bottom)).toBeLessThanOrEqual(
        2,
      );
    }
    expect(boxes!.hero).not.toEqual(boxes!.front);
    expect(frame.locate([])).toBeUndefined();
  });

  it('shows all five stages twice in order, with the same scale after damage', async () => {
    const png = await renderGalleryViews(input);
    const { data, info } = await sharp(png)
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    expect([info.width, info.height]).toEqual([1500, 680]);
    // Sample the silhouettes, independent of labels and local font metrics.
    const widths = (y: number) =>
      Array.from({ length: 5 }, (_, col) => {
        let painted = 0;
        for (let x = 10; x < 290; x++) {
          const i = 3 * (info.width * y + 300 * col + x);
          if (
            data[i] !== SHEET_INK.panel[0] ||
            data[i + 1] !== SHEET_INK.panel[1] ||
            data[i + 2] !== SHEET_INK.panel[2]
          )
            painted++;
        }
        return painted;
      });
    const angled = widths(235);
    const front = widths(520);
    for (const row of [angled, front]) {
      expect(Math.min(...row)).toBeGreaterThan(0);
      expect(Math.max(...row)).toBeLessThan(280);
      expect([...row].sort((a, b) => a - b)).toEqual([
        row[4],
        row[1],
        row[0],
        row[2],
        row[3],
      ]);
    }
    expect(angled[3]).toBeLessThan(front[3]);
    expect(front[4] / front[3]).toBeCloseTo(5 / 40, 1);
    expect((await renderGalleryViews(input)).equals(png)).toBe(true);
  });

  it('identifies a missing stage instead of painting an empty panel', async () => {
    await expect(renderGalleryViews({ ...input, damaged: [] })).rejects.toThrow(
      /damaged/i,
    );
  });
});
