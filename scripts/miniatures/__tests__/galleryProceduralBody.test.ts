/** @spec docs/miniature-weapon-mounts.md */
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';

import { BODIES } from '../bodies/build';
import { proceduralPaint } from '../bodies/proceduralPaint';
import { splitParts } from '../bodies/sculpted';
import { SCULPTED } from '../bodies/sculptedBodies';
import { encodeStl } from '../bodies/stlFile';
import { TRIANGLE_TARGETS } from '../convert';
import { modelTreatment, type IRecipe } from '../recipes';
import { readStl } from '../stl';
import { converted } from './bodyConversion.test-support';
import { bodyCuts } from './bodyDisplay.test-support';
import {
  counts,
  legLosses,
  UPPER_LOSSES,
  type IBodyLosses,
} from './bodyLosses.test-support';

function armLosses(forearm: string, hand: string): IBodyLosses['losses'] {
  return [
    [S.LEFT_FOREARM, RegExp('^la-' + forearm)],
    [S.RIGHT_FOREARM, RegExp('^ra-' + forearm)],
    [S.LEFT_HAND, RegExp('^la-' + hand)],
    [S.RIGHT_HAND, RegExp('^ra-' + hand)],
  ];
}

const commandoHand = 'frame-(wrist|palm|knuckle|finger|thumb)';
const commandoFoot = '(frame-hinge|ankle|heel|instep|toe|clasp|bridge)';
const riflemanFoot =
  '(frame-ankle|ankle|instep|heel|bridge|left-toe|right-toe)';
const spiderFoot = '(frame-ankle|heel|spur|instep|toe)';

const bodies = [
  {
    name: 'commando',
    original: 'Commando-COM-2D.stl',
    tons: 25,
    waist: 51,
    missing: [],
    losses: [
      ...armLosses(
        '(' +
          commandoHand +
          '|frame-(side-vent|cuff|cooling)|fore|pod|cowl|slide|breech)',
        commandoHand,
      ),
      ...legLosses(
        '(' +
          commandoFoot +
          '|frame-(knee|pivot|shin|boot|calf)|knee|hub|shin|strut|calf)',
        commandoFoot,
      ),
    ],
    glass: [
      'hd-glass-camera',
      'hd-glass-eye1',
      'hd-glass-eye2',
      'hd-glass-eye3',
      'hd-glass-eye4',
      'hd-glass-goggle',
    ],
    frame: ['hd-frame-camera', 'hd-frame-goggle', 'la-palm', 'ra-palm'],
    armor: ['hd-camera', 'hd-goggle-housing', 'ra-pod', 'la-pod'],
  },
  {
    name: 'rifleman',
    original: 'Rifleman-RFL-3N.stl',
    tons: 60,
    waist: 61.85,
    // Each gun cradle is one arm without a separate hand or forearm.
    missing: [S.LEFT_HAND, S.RIGHT_HAND, S.LEFT_FOREARM, S.RIGHT_FOREARM],
    losses: legLosses(
      '(' +
        riflemanFoot +
        '|frame-(knee$|cooling|cuff)|calf|shin|cuff|greave|knee-(pin|collar)|cooling|catch)',
      riflemanFoot,
    ),
    glass: ['hd-glass'],
    frame: ['la-web', 'ra-web', 'lt-lamp-16.1', 'rt-lamp-18.63'],
    armor: ['ra-upper-cradle', 'ct-spine'],
  },
  {
    name: 'spider',
    original: 'Spider-SDR-5V.stl',
    tons: 30,
    waist: 55.12,
    missing: [],
    losses: [
      ...armLosses(
        '(frame-elbow|joint-forearm|guard|joint-catch|clasp|bracer|frame-hand-)',
        'frame-hand-',
      ),
      ...legLosses(
        '(' +
          spiderFoot +
          '|frame-(knee|hinge)|cap|pivot|calf|joint-calf-bed|cuff)',
        spiderFoot,
      ),
    ],
    glass: ['hd-glass-visor'],
    frame: [
      'hd-brow-rim',
      'hd-sill',
      'hd-glass-mouth',
      'la-hand-palm',
      'ra-hand-palm',
    ],
    armor: ['hd-crown', 'hd-casque'],
  },
];

describe.each(bodies)(
  '$name body paint',
  ({ name, original, tons, waist, glass, frame, armor, losses, missing }) => {
    const parts = BODIES[name].make(new Map());
    const { bytes, sha256 } = encodeStl(parts.flatMap((p) => p.mesh));
    const model = {
      id: name + '-original',
      name: 'Original',
      original,
      sha256,
    };
    const recipe: IRecipe = {
      sourceId: model.id,
      referenceId: name,
      source: { title: '', author: '', listing: '', license: '' },
      treatment: { forward: '+y', waist, cockpit: [0, 0, 86, 3, 0] },
      models: [model],
    };
    const treatment = () => modelTreatment(recipe, tons, model);

    it('refuses an unrelated known sculpture even before the first valid lookup', () => {
      const other = { ...model, sha256: SCULPTED.awesome.sha256 };
      expect(() => modelTreatment(recipe, tons, other)).toThrow(
        /requires build/,
      );
      expect(() =>
        modelTreatment(recipe, tons, {
          ...model,
          original: original.toLowerCase(),
        }),
      ).toThrow(original);
      expect(proceduralPaint(model)?.original).toBe(original);
      expect(() => modelTreatment(recipe, tons, other)).toThrow(
        /requires build/,
      );
    });

    it('paints the named parts, including the glass, without an external print', () => {
      const { vertexFinishes } = treatment();
      expect(vertexFinishes).toBeDefined();
      const raw = readStl(bytes);
      const identity = Uint32Array.from(
        { length: raw.positions.length / 3 },
        (_, i) => i,
      );
      const finishes = vertexFinishes!(raw, identity);
      let first = 0;
      const eyes = new Set<string>();
      const colors = new Map<string, Set<M>>();
      const protectedFaces = new Set<number>();
      for (const part of parts) {
        const next = first + encodeStl(part.mesh).triangles;
        const materials = new Set<M>();
        for (let i = first; i < next; i++) {
          const finish = finishes[raw.indices[3 * i]];
          materials.add(finish.material);
          if (finish.material === M.Eye) eyes.add(part.name);
          if (
            name === 'spider' &&
            ['hd-brow-rim', 'hd-glass-visor', 'hd-sill'].includes(part.name)
          )
            protectedFaces.add(i);
        }
        if (/^[lr]l-/.test(part.name))
          expect(finishes[raw.indices[3 * first]].group).toBe(G.Lower);
        if (
          name === 'rifleman' &&
          /^ct-(belt|pelvis|buckle|clasp|apron)/.test(part.name)
        )
          expect(finishes[raw.indices[3 * first]].group).toBe(G.Lower);
        if (/^(hd|[lr][at])-/.test(part.name))
          expect(finishes[raw.indices[3 * first]].group).toBe(G.Upper);
        colors.set(part.name, materials);
        first = next;
      }
      expect(first * 3).toBe(raw.indices.length);
      expect(eyes).toEqual(new Set(glass));
      for (const part of frame)
        expect(colors.get(part)).toEqual(new Set([M.Frame]));
      for (const part of armor)
        expect(colors.get(part)).toEqual(new Set([M.Armor]));
      if (name === 'spider') {
        expect(treatment().keepFaces).toEqual(protectedFaces);
        for (const side of ['rt', 'lt'])
          expect(colors.get(side + '-frame-tower-recess')).toEqual(
            new Set([M.Frame, M.Armor]),
          );
      }
    });

    it('rejects both a different file and a changed source after a successful lookup', () => {
      treatment();
      expect(() =>
        modelTreatment(recipe, tons, { ...model, original: 'other.stl' }),
      ).toThrow(/other.stl/);
      expect(() =>
        modelTreatment(recipe, tons, { ...model, sha256: '0'.repeat(64) }),
      ).toThrow(/requires build/);
    });

    it.each(Object.values(TRIANGLE_TARGETS))(
      'removes each section in whole named pieces at target %i',
      async (target) => {
        const body = proceduralPaint(model)!;
        const raw = readStl(bytes);
        const split = splitParts(body, raw);
        const { surfaces, owners } = await converted(
          { body, raw, parts: split },
          waist,
          target,
        );
        const cuts = bodyCuts(surfaces, model.id, missing).sectionCuts;
        const before = counts(surfaces, owners);
        const sections = [...UPPER_LOSSES, ...losses];
        expect(new Set(cuts.map((c) => c.section))).toEqual(
          new Set(sections.map(([section]) => section)),
        );
        for (const [section, pattern] of sections) {
          expect([...before.keys()].some((part) => pattern.test(part))).toBe(
            true,
          );
          const result = segmentBodySurfaces(surfaces, [section], cuts);
          expect({ section, caps: result.capTriangles }).toEqual({
            section,
            caps: 0,
          });
          const after = counts(result.surfaces, owners);
          const wrong = [...before]
            .filter(
              ([part, n]) =>
                (after.get(part) ?? 0) !== (pattern.test(part) ? 0 : n),
            )
            .map(([part]) => part);
          expect({ section, wrong }).toEqual({ section, wrong: [] });
        }
      },
      30000,
    );
  },
);
