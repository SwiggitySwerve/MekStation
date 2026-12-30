/** @spec docs/miniature-weapon-mounts.md */
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';

import { stalker } from '../bodies/stalker';
import { firstFace } from './bodyDisplay.test-support';
import { describeBodyLosses } from './bodyLosses.test-support';
import { obstructingParts } from './bodySurface.test-support';

const foot = '(ankle|foot|heel|shoe|toe)';
const shin =
  '(calf|hock|knee-rim|knee-frame-crosshead|lower-bearing|shank|shell|shin|' +
  foot +
  ')';

describeBodyLosses('stalker', {
  chassisId: 'stalker-original',
  waist: 59.8,
  panes: ['hd-glass'],
  solidFittings: true,
  display: {
    tonnage: 85,
    tests: (read) => {
      it('keeps the canopy visible between the hood and the brow', () => {
        const { parts } = read();
        const sourceTriangles = new Map(stalker.parts);
        for (const name of ['hd-glass', 'hd-mask'])
          expect(parts.find((p) => p.name === name)?.mesh).toHaveLength(
            sourceTriangles.get(name)!,
          );
        const hit = firstFace(parts);
        for (const x of [-2, 0, 2])
          for (const z of [85.5, 87])
            expect(hit([x, 60, z], [0, -1, 0])).toMatchObject({
              name: 'hd-glass',
              front: true,
            });
      });

      // STK-3F socket centers and full firing envelopes in body units.
      it.each([
        ['a-rack', 22.73, -10.4, 83.56, 9.22, 7.78],
        ['a-cradle', 25.16, -7.52, 72.92, 6.6, 5.46],
        ['a-cradle', 21.25, -7.6, 66.8, 6.6, 5.46],
        ['t-rib', 12.05, 12.43, 75.83, 7.14, 5.91],
        ['t-rib', 11.65, 4.08, 66.9, 9.07, 6.47],
      ] as const)(
        'keeps the paired %s sockets at x = ±%s open and level',
        (part, distance, y, z, width, height) => {
          const { parts } = read();
          const hit = firstFace(parts);
          for (const side of ['l', 'r']) {
            const x = side === 'l' ? -distance : distance;
            expect(
              obstructingParts(
                parts,
                [x, y + 0.001, z],
                [width, height, 60 - y],
              ),
            ).toEqual([]);
            for (const dx of [-0.3, 0, 0.3]) {
              const face = hit([x + dx * width, 60, z], [0, -1, 0]);
              expect(face).toMatchObject({ name: side + part, front: true });
              expect(face.distance).toBeCloseTo(60 - y, 3);
            }
          }
        },
      );
    },
  },
  losses: [
    [S.HEAD, /^hd-/],
    [S.LEFT_TORSO, /^l[ta]-/],
    [S.RIGHT_TORSO, /^r[ta]-/],
    [S.LEFT_UPPER_ARM, /^la-/],
    [S.RIGHT_UPPER_ARM, /^ra-/],
    [S.LEFT_THIGH, /^ll-/],
    [S.RIGHT_THIGH, /^rl-/],
    [S.LEFT_SHIN, RegExp('^ll-' + shin)],
    [S.RIGHT_SHIN, RegExp('^rl-' + shin)],
    [S.LEFT_FOOT, RegExp('^ll-' + foot)],
    [S.RIGHT_FOOT, RegExp('^rl-' + foot)],
  ],
});
