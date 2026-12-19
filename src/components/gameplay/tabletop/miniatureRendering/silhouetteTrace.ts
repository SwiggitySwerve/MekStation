/**
 * Trace the painted boundary in grid coordinates. Outer contours wind
 * clockwise on screen and holes wind counterclockwise, so the default SVG
 * fill and the hit target both match the opaque pixels.
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md
 */
import type { IPaintedMiniature } from './paintMiniature';

const dx = [1, 0, -1, 0],
  dy = [0, 1, 0, -1]; // East, south, west, north.
const precise = (n: number) => Math.round(n * 1000) / 1000;

export function silhouetteTrace({
  width,
  height,
  x,
  y,
  rgba,
  density,
}: IPaintedMiniature): string {
  const stride = width + 2;
  // A transparent border lets the walk turn at the edges of a tight crop.
  const mask = new Uint8Array(stride * (height + 2));
  const seen = new Uint8Array(mask.length);
  for (let row = 0; row < height; row++) {
    for (let col = 0; col < width; col++) {
      if (rgba[4 * (row * width + col) + 3] === 255)
        mask[(row + 1) * stride + col + 1] = 1;
    }
  }
  const px = Array.from({ length: width + 1 }, (_, i) =>
    precise(x + i / density),
  );
  const py = Array.from({ length: height + 1 }, (_, i) =>
    precise(y + i / density),
  );
  // Offsets from a grid vertex to the pixel ahead on the right. The pixel
  // on the left is the same offset rotated a quarter turn counterclockwise.
  const right = [stride + 1, stride, 0, 1];
  let path = '';
  for (let row = 0; row <= height; row++)
    for (let col = 0; col < width; col++) {
      const start = row * stride + col;
      // Every contour includes an eastbound edge with paint to its south.
      if (seen[start] || !mask[start + stride + 1] || mask[start + 1]) continue;
      let u = col,
        v = row,
        direction = 0;
      path += 'M' + px[u] + ' ' + py[v];
      for (;;) {
        if (direction === 0) seen[v * stride + u] = 1;
        u += dx[direction];
        v += dy[direction];
        const point = v * stride + u;
        const left = (direction + 3) % 4;
        // Turn right first so pixels touching at a single corner stay separate.
        const next = !mask[point + right[direction]]
          ? (direction + 1) % 4
          : mask[point + right[left]]
            ? left
            : direction;
        if (point === start && next === 0) break;
        if (next !== direction)
          path += direction % 2 ? 'V' + py[v] : 'H' + px[u];
        direction = next;
      }
      path += 'Z';
    }
  return path;
}
