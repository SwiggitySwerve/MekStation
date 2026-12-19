import type { DetailSheet } from './frame';

/** Leg detail: greaves, thigh plates, knees, boots and toes.
 * @spec openspec/changes/preview-equipped-miniatures/specs/unit-sprite-system/spec.md
 */
import { MechPartMaterial } from '../../../tabletop/mechKitParts';
import { HALF, QUARTER, outboard, request, type IRequest } from './requests';

const { Armor, Trim, Frame } = MechPartMaterial;

/** Centres along a strut, clear of the knee box at one end and the foot or
 * pelvis at the other, from the roomiest band to the tightest. */
const strutBands = (len: number, across: number) =>
  [
    [0, 0.4],
    [-0.08, 0.3],
    [0.08, 0.3],
    [0, 0.22],
    [-0.15, 0.18],
    [0.15, 0.18],
  ].map(
    ([c, s]) =>
      [
        [0, len * c!],
        [across, len * s!],
      ] as const,
  );
export function legRequests(sheet: DetailSheet, key: string): IRequest[] {
  const out: IRequest[] = [];
  const shin = sheet.get('shin-' + key);
  const thigh = sheet.get('thigh-' + key);
  const joint = sheet.get('joint-' + key);
  const foot = sheet.get('foot-' + key);
  const toe = sheet.get('toe-' + key);
  const guard = sheet.get('knee-guard-' + key);
  // A reverse leg's hock points backwards, so its cap faces the rear.
  const reverse = !!sheet.get('heel-' + key);
  if (shin) {
    const [w, d, len] = shin.size;
    const bands = strutBands(len, w * 0.62);
    out.push(request(2, shin.id, 'greave', '+y', Trim, bands));
    out.push(
      request(
        4,
        shin.id,
        'greave-rib',
        '+y',
        Frame,
        [
          [
            [0, 0],
            [HALF, len],
          ],
        ],
        {
          on: 'greave',
        },
      ),
    );
    const side = outboard(shin);
    if (side)
      out.push(
        request(
          2,
          shin.id,
          'shin-panel',
          side,
          Trim,
          strutBands(len, d * 0.55),
        ),
      );
  }
  if (thigh) {
    const [w, d, len] = thigh.size;
    const side = outboard(thigh);
    if (side)
      out.push(
        request(
          2,
          thigh.id,
          'thigh-plate',
          side,
          Armor,
          strutBands(len, d * 0.6),
        ),
      );
    out.push(
      request(
        2,
        thigh.id,
        'thigh-front',
        '+y',
        Trim,
        strutBands(len, w * 0.55),
        {
          unless: 'thigh-plate',
        },
      ),
    );
    for (const [i, z] of [0.12, -0.12].entries())
      out.push(
        request(4, thigh.id, 'thigh-slat-' + i, '+y', Trim, [
          [
            [0, len * z],
            [w * 0.6, HALF],
          ],
          [
            [0, len * z * 0.5],
            [w * 0.5, QUARTER * 2],
          ],
        ]),
      );
  }
  if (joint) {
    const [w, d, h] = joint.size;
    out.push(
      request(2, joint.id, 'kneecap', reverse ? '-y' : '+y', Trim, [
        [
          [0, 0],
          [w * 0.62, h * 0.7],
        ],
        [
          [0, 0],
          [w * 0.4, h * 0.5],
        ],
      ]),
    );
    const side = outboard(joint);
    if (side) {
      out.push(
        request(
          2,
          joint.id,
          'knee-disc',
          side,
          Trim,
          [
            [
              [0, 0],
              [d * 0.5, h * 0.5],
            ],
            [
              [0, 0],
              [d * 0.35, h * 0.35],
            ],
          ],
          {
            unless: 'kneecap',
          },
        ),
      );
      out.push(
        request(4, joint.id, 'knee-bolt', side, Frame, [
          [
            [0, 0],
            [0.75, 0.75],
          ],
        ]),
      );
    }
  }
  if (guard) {
    const [w, , h] = guard.size;
    out.push(
      request(2, guard.id, 'guard-boss', '+y', Armor, [
        [
          [0, 0],
          [w * 0.5, h * 0.5],
        ],
      ]),
    );
  }
  if (foot) {
    const [w, d, h] = foot.size;
    out.push(
      request(2, foot.id, 'heel', '-y', Armor, [
        [
          [0, -h / 2 + 1.25],
          [w * 0.6, 1],
        ],
      ]),
    );
    out.push(
      request(
        4,
        foot.id,
        'heel-seam',
        '-y',
        Frame,
        [
          [
            [0, 0],
            [w * 0.4, HALF],
          ],
        ],
        {
          on: 'heel',
        },
      ),
    );
    const side = outboard(foot);
    if (side) {
      out.push(
        request(2, foot.id, 'boot-strap', side, Trim, [
          [
            [-d * 0.2, -h / 2 + 1.5],
            [d * 0.35, 1],
          ],
          [
            [-d * 0.2, -h / 2 + 1.5],
            [d * 0.2, 0.5],
          ],
        ]),
      );
      for (const [i, y] of [0.12, 0.32].entries())
        out.push(
          request(4, foot.id, 'lug-' + i, side, Frame, [
            [
              [d * y, -h / 2 + 0.625],
              [0.75, 0.75],
            ],
          ]),
        );
    }
  }
  if (toe)
    out.push(
      request(4, toe.id, 'toe-ridge', '+z', Frame, [
        [
          [0, 0],
          [toe.size[0] * 0.5, HALF],
        ],
      ]),
    );
  return out;
}
