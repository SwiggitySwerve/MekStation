import { bounds } from '../measure';
import { mapVertices, partList, type AddPart, type IPart } from '../mesh';
import { place } from '../solids';
import { arm } from './arms';
import { helmet } from './helmet';
import { jets } from './jets';
import { leg } from './legs';
import { trunk } from './upper';

/** Spider SDR-5V, with an empty socket for the centre torso weapons. */
export function spider(): IPart[] {
  const { part, parts } = partList();
  const upper: AddPart = (name, m) => {
    const tilted = place(place(m, { at: [0, 0, -58] }), {
      rot: [-9, 0, 0],
      at: [0, 0, 58],
    });
    // Pin the swept fin tips to the height datum without rescaling the body.
    if (name === 'rt-tip' || name === 'lt-tip') {
      const scale = (100 - 92) / (bounds(tilted).hi[2] - 92);
      part(
        name,
        mapVertices(tilted, ([x, y, z]) => [x, y, 92 + (z - 92) * scale]),
      );
    } else part(name, tilted);
  };
  trunk(upper, part);
  helmet((name, m) =>
    part(
      name,
      place(place(m, { at: [0, -10, -86] }), {
        at: [0, 11.42, 81.85],
        scale: 0.792,
        rot: [-4, 0, 0],
      }),
    ),
  );
  for (const s of [1, -1] as const) {
    arm(upper, s);
    leg(part, s);
    jets(part, s);
  }
  return parts;
}
