/** Hand-cut half and quarter steps for the two voxel studies. Every run
 * rests on a face of the named host, which keeps its stride and group.
 * Arms, the missile rack and the crest gun are left for the attachment engine.
 * @spec openspec/changes/preview-equipped-miniatures/specs/unit-sprite-system/spec.md
 */
import { MechPartMaterial, type Vec3 } from '../../../tabletop/mechKitParts';
import { ATLAS_STUDY, MARAUDER_STUDY } from '../../recipe';

const { Armor, Trim, Frame, Weapon, Helmet } = MechPartMaterial;

export interface IStudyRun {
  readonly id: string;
  readonly host: string;
  readonly material: MechPartMaterial;
  readonly low: Vec3;
  readonly high: Vec3;
  /** 2 for half-step runs, 4 for quarter-step runs. */
  readonly level: 2 | 4;
}

function author() {
  const runs: IStudyRun[] = [];
  const box = (
    level: 2 | 4,
    id: string,
    host: string,
    material: MechPartMaterial,
    low: Vec3,
    high: Vec3,
  ) => runs.push({ id: 'fine-' + id, host, material, low, high, level });
  // Mirror a right-hand run like the study's own pairs, stride included.
  const pair = (
    level: 2 | 4,
    id: string,
    host: string,
    material: MechPartMaterial,
    low: Vec3,
    high: Vec3,
    stride = 0,
  ) => {
    const [x0, y0, z0] = low;
    const [x1, y1, z1] = high;
    const side = (s: string) => (host.endsWith('-') ? host + s : host);
    box(
      level,
      id + '-l',
      side('l'),
      material,
      [-x1, y0 + stride, z0],
      [-x0, y1 + stride, z1],
    );
    box(
      level,
      id + '-r',
      side('r'),
      material,
      [x0, y0 - stride, z0],
      [x1, y1 - stride, z1],
    );
  };
  return { runs, box, pair };
}

function atlasRuns(): readonly IStudyRun[] {
  const { runs, box, pair } = author();
  // Mask: a heavy brow, hollow sockets, cheekbones and filed teeth.
  box(2, 'brow-ridge', 'brow', Helmet, [-4.5, 10, 50], [4.5, 10.5, 51]);
  box(
    4,
    'brow-ridge-edge',
    'fine-brow-ridge',
    Frame,
    [-3.5, 10.5, 50.25],
    [3.5, 10.75, 50.75],
  );
  pair(2, 'socket', 'visor', Helmet, [1, 8, 45.5], [4.5, 8.5, 46]);
  pair(4, 'lid', 'visor', Frame, [1, 8, 48], [4.5, 8.25, 48.75]);
  pair(2, 'cheek-boss', 'cheek-', Frame, [3.5, 10, 43.5], [5.5, 10.5, 44.5]);
  pair(4, 'fang', 'tooth-', Frame, [2.5, 10, 41.25], [3.5, 10.25, 42.75]);
  box(
    4,
    'incisor-ridge',
    'incisor',
    Frame,
    [-0.5, 10, 41.25],
    [0.5, 10.25, 42.75],
  );
  pair(2, 'temple-plate', 'temple-', Helmet, [7, 1, 45], [7.5, 4, 48]);
  box(2, 'crown-ridge', 'accent-1', Frame, [-1, 0, 53], [1, 6, 53.5]);
  box(
    4,
    'crown-keel',
    'fine-crown-ridge',
    Helmet,
    [-0.5, 0.5, 53.5],
    [0.5, 5.5, 53.75],
  );
  // Shoulders: a lipped right pad with a spined crown and a beaded band,
  // over a layered deltoid on each side.
  box(2, 'pad-lip', 'pad', Trim, [16, 6, 38.5], [25, 6.5, 39.5]);
  box(2, 'pad-edge', 'pad', Trim, [26, -5, 38.5], [26.5, 5, 39.5]);
  box(2, 'pad-spine', 'pad-stripe', Frame, [18.5, -7.5, 46], [19.5, 3.5, 46.5]);
  box(4, 'pad-bead', 'pad-rim', Frame, [26, -9, 40.75], [26.25, 5, 41.25]);
  box(4, 'pad-bead-front', 'pad-rim', Frame, [12, 6, 40.75], [25, 6.25, 41.25]);
  pair(2, 'deltoid', 'shoulder-', Trim, [25, -3, 33], [25.5, 3, 37], 2);
  pair(
    4,
    'deltoid-rib',
    'fine-deltoid-',
    Frame,
    [25.5, -2.5, 34.75],
    [25.75, 2.5, 35.25],
    2,
  );
  pair(2, 'flank', 'torso', Trim, [11, -5, 30.5], [11.5, 6, 32.5]);
  box(2, 'abdomen-plate', 'abdomen', Trim, [-7, 6, 27.5], [7, 6.5, 29.5]);
  box(
    4,
    'abdomen-rib-low',
    'fine-abdomen-plate',
    Frame,
    [-6, 6.5, 27.75],
    [6, 6.75, 28.25],
  );
  box(
    4,
    'abdomen-rib-high',
    'fine-abdomen-plate',
    Frame,
    [-6, 6.5, 28.75],
    [6, 6.75, 29.25],
  );
  // Legs: layered thighs, bossed knees and ridged greaves.
  pair(2, 'thigh-layer', 'thigh-plate-', Trim, [12, -2, 16], [12.5, 2, 19], 1);
  pair(
    4,
    'thigh-seam',
    'fine-thigh-layer-',
    Frame,
    [12.5, -1, 17],
    [12.75, 1, 18],
    1,
  );
  pair(
    2,
    'knee-boss-high',
    'knee-guard-',
    Trim,
    [7.5, 7, 14.5],
    [11.5, 7.5, 15.5],
    2,
  );
  pair(
    2,
    'knee-boss-low',
    'knee-guard-',
    Trim,
    [7.5, 7, 11.5],
    [11.5, 7.5, 12.5],
    2,
  );
  pair(
    4,
    'knee-stud',
    'knee-stripe-',
    Frame,
    [9, 8, 13.25],
    [10, 8.25, 13.75],
    2,
  );
  pair(2, 'shin-plate', 'shin-', Trim, [14, -3, 7], [14.5, 3, 11], 2);
  pair(2, 'greave-ridge', 'greave-', Armor, [9, 5, 7], [11, 5.5, 10], 2);
  pair(
    4,
    'greave-spine',
    'fine-greave-ridge-',
    Frame,
    [9.75, 5.5, 7.5],
    [10.25, 5.75, 9.5],
    2,
  );
  // Boots: heel counter, ankle guard, strap, treads and toe ridge.
  pair(2, 'heel', 'foot-', Armor, [7, -5.5, 0.5], [14, -5, 1.5], 2);
  pair(2, 'ankle-guard', 'ankle-', Armor, [14, -2, 4.5], [14.5, 2, 5.5], 2);
  pair(2, 'strap', 'instep-', Trim, [15, -3, 2.5], [15.5, 3, 3.5], 2);
  for (const y of [-4, -0.5, 4])
    pair(4, 'lug' + y, 'foot-', Frame, [15, y, 0.25], [15.25, y + 1, 1], 2);
  pair(4, 'toe-ridge', 'toe-cap-', Frame, [8, 4, 5], [13, 5, 5.25], 2);
  return runs;
}

function marauderRuns(): readonly IStudyRun[] {
  const { runs, box, pair } = author();
  // Cockpit: framed canopy, hooded visor, vented cheeks and a chin guard.
  pair(2, 'canopy-sill', 'canopy', Frame, [4, 12, 32], [5, 15, 32.5]);
  pair(2, 'cheek-vent', 'head', Frame, [6, 13.5, 27.5], [6.5, 14.5, 30.5]);
  for (const z of [28, 29.5])
    pair(
      4,
      'cheek-slat' + z,
      'fine-cheek-vent-',
      Weapon,
      [6.5, 13.75, z],
      [6.75, 14.25, z + 0.5],
    );
  box(2, 'brow-strip', 'visor', Armor, [-4.5, 16, 30.5], [4.5, 16.5, 31]);
  box(2, 'under-eye', 'visor', Frame, [-4.5, 16, 27], [4.5, 16.5, 27.5]);
  pair(4, 'visor-slit', 'visor', Frame, [4.25, 16, 28], [4.75, 16.25, 30]);
  box(2, 'chin-guard', 'chin', Armor, [-2, 19, 24.5], [2, 19.5, 25.5]);
  box(
    4,
    'chin-seam',
    'fine-chin-guard',
    Frame,
    [-1, 19.5, 24.75],
    [1, 19.75, 25.25],
  );
  // Carapace: layered roof, chines along the prow and swept edges.
  box(2, 'roof-plate', 'torso', Trim, [-7.5, -8.5, 31], [7.5, -5.5, 31.5]);
  box(
    2,
    'mantle-plate-l',
    'mantle',
    Armor,
    [-7.5, -4.5, 33],
    [-5.5, 5.5, 33.5],
  );
  box(2, 'mantle-plate-r', 'mantle', Armor, [5, 2.5, 33], [9.5, 5.5, 33.5]);
  pair(2, 'chine', 'prow', Trim, [9, 7.5, 26.5], [9.5, 10.5, 30.5]);
  pair(2, 'flank', 'torso', Trim, [12, 2.5, 26.5], [12.5, 6.5, 30.5]);
  pair(2, 'sweep-plate', 'sweep-', Armor, [13.5, -8.5, 31], [15.5, 1.5, 31.5]);
  // Rear vents: framed louvres, a centre divider and slatted intakes.
  pair(2, 'vent-frame-high', 'accent-2', Frame, [1, -13.5, 30], [8, -13, 30.5]);
  pair(2, 'vent-frame-low', 'accent-2', Frame, [1, -13.5, 27.5], [8, -13, 28]);
  box(2, 'vent-divider', 'accent-2', Trim, [-1, -13.5, 27.5], [1, -13, 30.5]);
  for (const z of [28.5, 29.25])
    pair(
      4,
      'vent-slat' + z,
      'vent-',
      Frame,
      [1.5, -14.25, z],
      [7.5, -14, z + 0.25],
    );
  for (const z of [27.75, 28.75])
    pair(
      4,
      'intake-slat' + z,
      'intake-',
      Weapon,
      [9.5, -10.25, z],
      [11.5, -10, z + 0.5],
    );
  // Reverse legs: armoured hocks, a capped knee and a spurred heel.
  pair(2, 'ankle-plate', 'ankle-', Trim, [13, -1.5, 2.5], [13.5, 4.5, 4.5], 2);
  pair(
    4,
    'ankle-rib',
    'fine-ankle-plate-',
    Frame,
    [13.5, 0, 3.25],
    [13.75, 3, 3.75],
    2,
  );
  pair(
    2,
    'shin-guard',
    'shin-plate-',
    Trim,
    [13, -8.5, 7.5],
    [13.5, -3.5, 8.5],
    2,
  );
  pair(
    2,
    'brace-plate',
    'brace-',
    Trim,
    [13, -10.5, 9.5],
    [13.5, -5.5, 10.5],
    1,
  );
  pair(2, 'hock-knee', 'joint-', Armor, [8, -7, 11.5], [12, -6.5, 14.5], 1);
  pair(
    4,
    'hock-knee-stud',
    'fine-hock-knee-',
    Frame,
    [9.5, -6.5, 12.5],
    [10.5, -6.25, 13.5],
    1,
  );
  pair(
    2,
    'heel-spur',
    'heel-',
    Armor,
    [8.5, -16.5, 12.5],
    [11.5, -16, 14.5],
    1,
  );
  pair(
    4,
    'heel-spur-tip',
    'fine-heel-spur-',
    Frame,
    [9.5, -16.75, 13],
    [10.5, -16.5, 14],
    1,
  );
  pair(
    2,
    'thigh-guard',
    'thigh-',
    Trim,
    [12, -9.5, 15.5],
    [12.5, -3.5, 16.5],
    1,
  );
  pair(
    4,
    'thigh-seam',
    'fine-thigh-guard-',
    Frame,
    [12.5, -8, 15.75],
    [12.75, -5, 16.25],
    1,
  );
  pair(2, 'hip-plate', 'hip-', Trim, [10, -2.5, 19.5], [10.5, 3.5, 20.5]);
  pair(2, 'talon-guard', 'talon-', Armor, [6.5, 9.5, 2], [8.5, 12.5, 2.5], 2);
  pair(2, 'spur-guard', 'spur-', Armor, [12.5, 9.5, 2], [14.5, 10.5, 2.5], 2);
  for (const y of [0, 3])
    pair(4, 'lug' + y, 'foot-', Frame, [14, y, 0.25], [14.25, y + 1, 1], 2);
  return runs;
}

/** Study runs keyed by the stock reference, plus the part that proves the
 * list really is that study rather than a recipe with a similar id. */
export const studyRuns: ReadonlyMap<
  string,
  { readonly marker: string; readonly runs: readonly IStudyRun[] }
> = new Map([
  [ATLAS_STUDY, { marker: 'pad-stripe', runs: atlasRuns() }],
  [MARAUDER_STUDY, { marker: 'pod-ridge-l', runs: marauderRuns() }],
]);
