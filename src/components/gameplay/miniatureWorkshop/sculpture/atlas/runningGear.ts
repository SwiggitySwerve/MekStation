/**
 * The stance is a shallow squat. Hip, knee, ankle and toes lie at different
 * depths. The sole stays level while the upper foot pitches into the greave.
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md
 */
import { Sculpt, M } from '../sculpt';
import { foot, shin, sides } from './lowerLeg';
import { knee, thigh } from './upperLeg';

function pelvis(p: Sculpt) {
  p.shell('keel', M.Frame, [
    [40.26, 0, 1.17, 3.87, 17.24, 0.34],
    [42, 0, 1.45, 8.5, 19.75, 0.39],
    [46.24, 0, 1.89, 10.49, 20.27, 0.46],
    [49.7, 0, 0.44, 14.91, 17.92, 0.55],
    [53, 0, 0, 20.16, 18.64, 0.62],
    [55.05, 0, 0, 19.08, 18.2, 0.62],
  ]);
  p.shell('bow', M.Armor, [
    [40.32, 0, 1.76, 3.03, 18.34, 0.2],
    [40.92, 0, 1.8, 4.79, 19.92, 0.24],
    [46.9, 0, 1.81, 5.51, 22.39, 0.21],
    [48.53, 0, 1.41, 6.32, 22.3, 0.23],
    [49.68, 0, 1.23, 4.35, 20.65, 0.21],
  ]);
  p.shell('saddle', M.Armor, [
    [49.12, 0, 0.6, 7.95, 18.6, 0.35],
    [50.18, 0, 0.53, 12.6, 21.65, 0.41],
    [53.88, 0, 0.25, 20.28, 24.86, 0.52],
    [56.55, 0, 0, 20.74, 24.23, 0.58],
    [58.3, 0, 0, 16.21, 20.76, 0.63],
  ]);
  p.shell('girdle', M.Frame, [
    [52.02, 0, 0, 9.46, 24.06, 0.33],
    [53.1, 0, 0, 16.92, 26.2, 0.3],
    [55.47, 0, 0, 24.66, 26.25, 0.28],
    [57.26, 0, 0, 23.42, 25.43, 0.29],
    [58.3, 0, 0, 18.46, 23.47, 0.3],
  ]);
  p.panel(
    'rear-arch',
    M.Armor,
    [
      [-3.63, 52.24],
      [3.63, 52.24],
      [4.01, 55.47],
      [6.29, 58.38],
      [1.95, 61.31],
      [-1.95, 61.31],
      [-6.29, 58.38],
      [-4.01, 55.47],
    ],
    -10.73,
    -13.92,
    0.52,
    0.66,
    0,
    -0.13,
  );
  for (const s of sides) {
    const side = p.frame(s > 0 ? 'right' : 'left', [0, 0, 0], {}, s);
    side.rod(
      'joint',
      M.Frame,
      [2, 1.04, 48.12],
      [9.14, 1.04, 48.12],
      5.11,
      0.61,
    );
    side.panel(
      'buckle',
      M.Armor,
      [
        [0.12, 52.37],
        [4.08, 52.37],
        [3.39, 54.97],
        [4.83, 58.29],
        [0.12, 58.29],
      ],
      10.61,
      14.24,
      0.45,
      0.28,
      -0.09,
      0.01,
    );
    for (const aft of [false, true]) {
      const d = aft ? -1 : 1;
      side.panel(
        aft ? 'rear-wing' : 'wing',
        M.Armor,
        [
          [3.88, 54.72],
          [6.19, 53.19],
          [9.6, 54.52],
          [11.56, 55.53],
          [9.18, 58.34],
          [5.12, 58.29],
        ],
        10.43 * d,
        13.59 * d,
        0.43,
        0.49,
        -0.19 * d,
        0.05 * d,
      );
    }
    side.shell('rim', M.Armor, [
      [53.51, 8, 0, 3.02, 21.58, 0.44],
      [54.72, 9.26, 0, 4.66, 23.37, 0.32],
      [56.19, 9.71, 0, 5.34, 23.23, 0.35],
      [58, 9.16, 0, 3.77, 21.56, 0.39],
    ]);
  }
  p.shell('turntable', M.Weapon, [
    [57.48, 0, 0, 17, 19.6, 1],
    [58.75, 0, 0, 18.25, 21.25, 1],
    [61.29, 0, 0, 18.47, 21.86, 1],
    [62.14, 0, 0, 17, 21.7, 1],
  ]);
  for (let i = 0; i < 18; i++) {
    const tooth = p.frame('turn-' + i, [0, 0, 0], { yaw: i * 20 });
    tooth.shell('rib', M.Frame, [
      [58.12, 0, 10.19, 3.15, 2.17, 0.25],
      [58.48, 0, 10.32, 3.25, 2.51, 0.22],
      [61.42, 0, 9.13, 2.87, 2.48, 0.27],
      [61.79, 0, 9.09, 2.64, 2.11, 0.26],
    ]);
  }
}

export function runningGear(lower: Sculpt): void {
  pelvis(lower.frame('pelvis'));
  for (const s of sides) {
    const leg = lower.frame(s > 0 ? 'right-leg' : 'left-leg', [0, 0, 0], {}, s);
    thigh(leg);
    knee(leg);
    shin(leg);
    foot(leg);
  }
}
