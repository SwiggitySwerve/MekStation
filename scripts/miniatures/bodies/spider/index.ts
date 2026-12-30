import { bounds } from '../measure';
import { partList, type AddPart, type IPart } from '../mesh';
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
    part(name, tilted);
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
  // Normalize about the soles so the tips retain their taper and root overlap.
  const scale = 100 / bounds(parts.flatMap(({ mesh }) => mesh)).hi[2];
  return parts.map(({ name, mesh }) => ({
    name,
    mesh: place(mesh, { scale }),
  }));
}
