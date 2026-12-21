/**
 * Pixel positions shared by the local sheet renderer and its aligned viewer.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
const column = 300;
const cell = { width: column - 10, height: 278 };
const stages = [
  ['original', 'Artist model'],
  ['stripped', 'After removal'],
  ['stock', 'Stock fit'],
  ['custom', 'Custom swap'],
  ['damaged', 'After damage'],
] as const;
const cameras = [
  ['hero', 'Three-quarter'],
  ['front', 'Front'],
] as const;

export const GALLERY_SHEET = {
  width: column * stages.length,
  height: 680,
  cell,
  stages: stages.map(([key, title], i) => ({
    key,
    title,
    x: i * column + (column - cell.width) / 2,
  })),
  cameras: cameras.map(([key, title], i) => ({
    key,
    title,
    y: 98 + i * (cell.height + 8),
  })),
} as const;
