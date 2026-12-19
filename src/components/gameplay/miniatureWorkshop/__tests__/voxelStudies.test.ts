/** @spec openspec/changes/add-miniature-workshop/specs/unit-sprite-system/spec.md */
import { MechPartGroup, MechPartMaterial } from '../../tabletop/mechKitParts';
import { buildWorkshopModel } from '../buildModel';
import { workshopRoster } from '../catalog';
import {
  bounds,
  section,
  joinedGeometry,
} from '../voxelStudies/geometry.test-helpers';
import { studyBuilders } from '../voxelStudies/registry';

const recipe = (id: string) =>
  workshopRoster.find((item) => item.referenceId === id)!;
const atlas = recipe('atlas-as7-d');
const marauder = recipe('marauder-mad-3r');
const { Upper, Lower } = MechPartGroup;

const studies = [...studyBuilders.keys()].map(recipe);
describe.each(studies)('$referenceId voxel study', (entry) => {
  const parts = buildWorkshopModel(entry);

  it.each(['gallery', 'frame'] as const)(
    'uses joined, non-overlapping rectangular runs on the %s voxel grid',
    (presentation) => {
      const parts = buildWorkshopModel(entry, presentation);
      expect(new Set(parts.map((p) => p.id)).size).toBe(parts.length);
      expect(Math.min(...parts.map((p) => bounds(p).low[2]))).toBe(0);
      const boxes = parts.map(bounds);
      expect(
        parts.every(
          (part) => !part.bevel && !part.pitch && !part.roll && !part.yaw,
        ),
      ).toBe(true);
      expect(
        boxes.every(({ low, high }) =>
          low.every(
            (v, i) =>
              Number.isInteger(v) && Number.isInteger(high[i]) && high[i] > v,
          ),
        ),
      ).toBe(true);
      const { overlaps, unmerged, detached } = joinedGeometry(parts);
      expect(overlaps).toEqual([]);
      expect(unmerged).toEqual([]);
      expect(detached).toEqual([]);
    },
  );

  it('grounds both feet and keeps the painted face and arms on the twisting torso', () => {
    const frame = buildWorkshopModel(entry, 'frame');
    expect(frame.length).toBeLessThan(parts.length);
    const lookup = new Map(parts.map((p) => [p.id, p]));
    for (const p of frame) expect(lookup.get(p.id)).toEqual(p);
    const part = (id: string) => parts.find((p) => p.id === id)!;
    for (const side of ['l', 'r']) {
      const foot = part('foot-' + side);
      expect(foot.group).toBe(Lower);
      expect(bounds(foot).low[2]).toBe(0);
      expect(part('forearm-' + side).group).toBe(Upper);
    }
    expect(part('pelvis').group).toBe(Lower);
    for (const id of ['torso', 'head', 'eye', 'glint'])
      expect(part(id).group).toBe(Upper);
    expect(part('eye').material).toBe(MechPartMaterial.Eye);
    expect(part('glint').material).toBe(MechPartMaterial.Glint);
    entry.accents.forEach(([, paint], i) => {
      expect(part('accent-' + i)).toMatchObject({
        group: Upper,
        material: paint,
      });
    });
    expect(new Set(parts.map((p) => p.material))).toEqual(
      new Set(Object.values(MechPartMaterial)),
    );
  });
});

it('keeps a similarly named recipe on the shared builder with its flush chest trim', () => {
  const parts = buildWorkshopModel({
    ...atlas,
    referenceId: 'atlas-as7-d-study',
  });
  // The stock Atlas has its own carved plate. Keep exercising the recipe
  // builder's original placement too, including the absence of a support bar.
  const torso = parts.find((p) => p.id === 'torso')!;
  const plate = parts.find((p) => p.id === 'accent-2')!;
  expect(torso.bevel).toBeGreaterThan(0);
  expect(bounds(plate).low[1]).toBe(bounds(torso).high[1]);
  expect(parts.some((p) => p.id === 'socket-2')).toBe(false);
});

it('leaves open space around the Atlas mask, beneath both shoulders and between the boots', () => {
  const parts = buildWorkshopModel(atlas);
  // The left rack rises above the right pad, separated from the crown.
  const crown = section(parts, 0, 43);
  expect(crown).toHaveLength(2);
  const [rack, mask] = crown;
  expect(rack[1]).toBeLessThan(mask[0] - 2);
  expect(mask[0]).toBeLessThan(0);
  expect(mask[1]).toBeGreaterThan(0);
  expect(section(parts, 0, 28)).toHaveLength(3);
  expect(section(parts, 0, 5)).toHaveLength(2);
});

it('separates the Marauder pods from its waist and bends the hocks behind the feet', () => {
  const parts = buildWorkshopModel(marauder);
  expect(section(parts, 0, 19)).toHaveLength(3);
  const [[, hockFront]] = section(parts, 1, 12);
  expect(hockFront).toBeLessThan(0);
  const [[, toeFront]] = section(parts, 1, 1);
  expect(toeFront).toBeGreaterThan(7);
  // The long right-hand crest is the highest feature, clear of the shell.
  const crest = Math.max(...parts.map((p) => bounds(p).high[2])) - 2;
  const [[spineLeft, spineRight]] = section(parts, 0, crest);
  expect(spineLeft).toBeGreaterThan(0);
  expect(spineRight - spineLeft).toBeLessThan(7);
  const [[, tip]] = section(parts, 1, crest);
  expect(tip).toBeGreaterThan(16);
});

it.each(['atlas-ii-as7-d-h', 'marauder-ii-mad-4a', 'omnimarauder-mad-br-o'])(
  'keeps the ordinary workshop recipe for %s',
  (id) => {
    const entry = recipe(id);
    expect(buildWorkshopModel(entry)).toEqual(
      buildWorkshopModel({ ...entry, referenceId: 'ordinary-recipe' }),
    );
  },
);
