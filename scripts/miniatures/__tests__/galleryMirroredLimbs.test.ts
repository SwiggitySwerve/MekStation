/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { SectionCutMode as Mode } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { IFragmentRepair } from '../gallery/repairFragments';

import { fitGalleryCuts, refineGalleryCuts } from '../gallery/cuts';
import { selectedShells } from '../gallery/cutsShell';
import { readGalleryJobs } from '../gallery/inputs';
import { prepareBody } from '../gallery/prepare';
import { repairMirroredLimbs } from '../gallery/repairMirroredLimbs';
import { readGalleryRoster } from '../gallery/rosters';
import { selectGalleryPrint } from '../gallery/selection';
import { winding } from '../gallery/shellWinding';
import { stripMesh } from '../gallery/stripMesh';
import { shellWitness, witnessedShell } from '../gallery/stripShellGeometry';
import { ShellContacts } from '../gallery/stripSupports';
import { countOpenSeams } from '../gallery/verifySeams';
import { correctYokeWinding } from '../gallery/yokeWinding';
import { expectListedGaps, listedVariants } from './listedGaps.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const id = 'hermes-ii-her-2s';

type YokeEvidence = Extract<
  IFragmentRepair['repairs'][number],
  { kind: 'yoke-winding' }
>;

// Independently undo the changed corners and append-only normal splits.
// The digest covers all parts, not just the measured shoulder casting.
function restoreBeforeYoke(
  body: readonly IMiniatureSurface[],
  evidence: YokeEvidence,
) {
  const faces = new Set(evidence.faces);
  let face = 0;
  return body.map((s, i) => {
    if (s.group !== G.Upper) return s;
    const sources =
      evidence.splits.find((row) => row.surface === i)?.vertices ?? [];
    const size = s.positions.length / 3 - sources.length;
    const indices = s.indices.slice(),
      normals = s.normals.slice(0, size * 3);
    const reversed = new Set<number>();
    for (let j = 0; j < indices.length; j += 3) {
      if (!faces.has(face++)) continue;
      for (let k = j; k < j + 3; k++) {
        const id = indices[k];
        if (id < size) reversed.add(id);
        else {
          const from = sources[id - size];
          for (let a = 0; a < 3; a++) {
            if (
              s.positions[id * 3 + a] !== s.positions[from * 3 + a] ||
              s.normals[id * 3 + a] !== -s.normals[from * 3 + a]
            )
              throw Error('Nonidentical split corner');
          }
          indices[k] = from;
        }
      }
      [indices[j], indices[j + 1]] = [indices[j + 1], indices[j]];
    }
    for (const id of reversed)
      for (let a = 0; a < 3; a++) normals[3 * id + a] *= -1;
    return {
      ...s,
      indices,
      normals,
      positions: s.positions.slice(0, size * 3),
    };
  });
}

function edges(mesh: ReturnType<typeof stripMesh>, shell: number) {
  const counts = new Map<string, number[]>();
  for (const t of mesh.shells[shell].triangles) {
    for (let k = 0; k < 3; k++) {
      const a = mesh.indices[t * 3 + k],
        b = mesh.indices[t * 3 + ((k + 1) % 3)];
      const key = [a, b].sort((u, v) => u - v).join('/');
      const entries = counts.get(key) ?? [];
      entries.push(a);
      counts.set(key, entries);
    }
  }
  const all = [...counts.values()];
  return [
    all.filter((e) => e.length === 1).length,
    all.filter((e) => e.length === 2 && e[0] === e[1]).length,
    all.filter((e) => e.length > 2).length,
  ];
}

function checkShoulders(fit: IFragmentRepair, yokeId: number) {
  const { surfaces } = fit;
  const cuts = [...fit.cuts, ...(fit.damageCuts ?? [])];
  const upper = stripMesh(surfaces, G.Upper);
  const yoke = upper.shells[yokeId];
  const head = upper.shells.find((s) =>
    s.triangles.some((t) => upper.materialByTriangle[t] === M.Eye),
  )!;
  const contacts = new ShellContacts(upper);
  const sides = [
    { torso: S.LEFT_TORSO, arm: S.LEFT_UPPER_ARM, sign: -1 },
    { torso: S.RIGHT_TORSO, arm: S.RIGHT_UPPER_ARM, sign: 1 },
  ].map(({ torso, arm, sign }) => {
    const select = (section: S) =>
      selectedShells(
        surfaces,
        upper,
        cuts.find(
          (c) => c.section === section && c.mode === Mode.REMOVE_SHELLS,
        )!,
      );
    const [limb] = select(arm);
    const socket =
      upper.shells[contacts.neighbors(limb.id).find((i) => i !== yokeId)!];
    const axis = (socket.lo[0] + socket.hi[0]) / 2;
    const parts = select(torso);
    expect(parts).toHaveLength(3);
    expect(parts).toEqual(expect.arrayContaining([limb, socket]));
    expect(sign * (sign < 0 ? yoke.lo[0] : yoke.hi[0])).toBeGreaterThan(
      sign * axis,
    );
    return { torso, arm, sign, axis, limb, parts };
  });
  const [left, right] = sides;
  const intact = surfaceDigest(surfaces);
  expect(segmentBodySurfaces(surfaces, [], cuts).surfaces).toBe(surfaces);
  for (const roots of [
    [left.torso],
    [right.torso],
    [left.torso, right.torso],
    [left.arm],
    [right.arm],
  ]) {
    const lost = roots.flatMap((root) => sectionSubtree(root, C.BIPED));
    const chosen = cuts.filter((cut) => lost.includes(cut.section));
    const result = segmentBodySurfaces(surfaces, lost, cuts);
    const after = stripMesh(result.surfaces, G.Upper);
    const has = (s: typeof yoke) => !!witnessedShell(after, shellWitness(s));
    expect(has(head)).toBe(true);
    expect(
      surfaces
        .filter((p) => p.group === G.Lower)
        .every((p) => result.surfaces.includes(p)),
    ).toBe(true);
    expect(countOpenSeams(surfaces, result.surfaces, chosen)).toBe(0);
    for (const { torso, arm, sign, axis, limb, parts } of sides) {
      // The weapon housing, bearing and arm are independent shells. Even
      // after they leave, the integral plate must end inside the bearing.
      for (const part of parts)
        expect(has(part)).toBe(!lost.includes(part === limb ? arm : torso));
      if (lost.includes(torso)) {
        const end = Math.max(
          ...after.shells.map((s) => (sign < 0 ? -s.lo[0] : s.hi[0])),
        );
        expect(end).toBeLessThan(sign * axis);
      } else {
        expect(
          after.shells.some((s) =>
            sign < 0 ? s.lo[0] === yoke.lo[0] : s.hi[0] === yoke.hi[0],
          ),
        ).toBe(true);
      }
    }
    if (roots.includes(left.arm) || roots.includes(right.arm)) {
      expect(has(yoke)).toBe(true);
    } else {
      expect(result.capTriangles).toBeGreaterThan(0);
    }
  }
  expect(surfaceDigest(surfaces)).toBe(intact);
}

itWithModels(
  'restores the shoulder skin, detaches each plate with its torso and keeps arm and leg cuts connected',
  async () => {
    const {
      jobs: [job],
      recipes,
      directory,
    } = readGalleryJobs([id]);
    const rosters = new Map();
    for (const stock of job.body.variantIds)
      rosters.set(stock, await readGalleryRoster(stock, C.BIPED));
    const pick = selectGalleryPrint(job, recipes, rosters, directory);
    for (const { strip, paired } of [pick.studio, pick.board]) {
      const body = strip.surfaces;
      const digest = surfaceDigest(body);
      const cuts = refineGalleryCuts(
        body,
        pick.geometry,
        fitGalleryCuts(body, pick.geometry),
      );
      const fit = repairMirroredLimbs(body, cuts, C.BIPED, paired)!;
      expect(surfaceDigest(body)).toBe(digest);
      expect(
        repairMirroredLimbs(body, cuts, C.BIPED, paired.slice(1)),
      ).toBeUndefined();
      expect(
        repairMirroredLimbs(
          body,
          cuts,
          C.BIPED,
          paired.map((r) => ({ ...r, axis: undefined })),
        ),
      ).toBeUndefined();
      expect(
        repairMirroredLimbs(body, [...cuts, cuts[0]], C.BIPED, paired),
      ).toBeUndefined();
      const corrected = fit.repairs.find((r) => r.kind === 'yoke-winding');
      expect(corrected).toBeDefined();
      if (corrected?.kind !== 'yoke-winding') throw Error('No yoke evidence');
      const isStudio = strip === pick.studio.strip;
      const { surfaces } = fit;
      const repaired = stripMesh(surfaces, G.Upper);
      const yoke = repaired.shells[corrected.shells[0]];
      expect(corrected).toMatchObject({
        section: S.CENTER_TORSO,
        shells: [2],
        triangles: isStudio ? 1100 : 941,
        openEdges: isStudio ? 217 : 183,
        nonManifoldEdges: isStudio ? 56 : 59,
        afterHash: surfaceDigest(surfaces),
      });
      expect(corrected.faces).toHaveLength(corrected.triangles);
      expect(new Set(corrected.faces).size).toBe(corrected.triangles);
      expect(
        corrected.faces.every((t) => repaired.shellByTriangle[t] === yoke.id),
      ).toBe(true);
      expect(
        corrected.splits.reduce((n, row) => n + row.vertices.length, 0),
      ).toBe(isStudio ? 48 : 54);
      const beforeYoke = restoreBeforeYoke(surfaces, corrected);
      expect(surfaceDigest(beforeYoke)).toBe(corrected.beforeHash);
      const originalYoke = stripMesh(beforeYoke, G.Upper);
      expect(edges(originalYoke, yoke.id)).toEqual([
        corrected.openEdges,
        isStudio ? 531 : 532,
        corrected.nonManifoldEdges,
      ]);
      expect(edges(repaired, yoke.id)).toEqual([
        corrected.openEdges,
        0,
        corrected.nonManifoldEdges,
      ]);
      expect(winding(repaired, yoke)).toMatchObject({
        open: corrected.openEdges,
        closed: false,
        reference: false,
      });
      expect(fit.warnings).toEqual(['source-open-shoulder-yoke']);
      checkShoulders(fit, yoke.id);
      expect(correctYokeWinding(beforeYoke, yoke)?.repair).toEqual(corrected);
      expect(correctYokeWinding(surfaces, yoke)).toBeUndefined();
      const protectedBody = beforeYoke.map((part) => ({
        ...part,
        material: M.Helmet,
      }));
      expect(correctYokeWinding(protectedBody, yoke)).toBeUndefined();
      const invalid = beforeYoke.map((part) => ({
        ...part,
        normals: new Float32Array(part.normals.length),
      }));
      expect(correctYokeWinding(invalid, yoke)).toBeUndefined();
      for (const root of [
        S.LEFT_FOREARM,
        S.RIGHT_FOREARM,
        S.LEFT_THIGH,
        S.RIGHT_THIGH,
      ]) {
        const after = segmentBodySurfaces(
          fit.surfaces,
          sectionSubtree(root, C.BIPED),
          fit.cuts,
        );
        const upper = stripMesh(after.surfaces, G.Upper);
        expect(upper.shells).toHaveLength(repaired.shells.length);
        const contacts = new ShellContacts(upper);
        const reachable = new Set([0]);
        for (const shell of reachable)
          for (const next of contacts.neighbors(shell)) reachable.add(next);
        expect(reachable.size).toBe(upper.shells.length);
      }
    }
  },
  90000,
);

itWithModels(
  'closes the Hermes II damage cuts but keeps the open source casting in review',
  async () => {
    const {
      jobs: [job],
      recipes,
      directory,
    } = readGalleryJobs([id]);
    const { record, row } = await prepareBody(job, recipes, directory, false);
    expect(record.modelId).toBe('hermes-ii-her-4k');
    expect(record.checks).toMatchObject({
      sections: true,
      registration: true,
      custom: true,
      removals: true,
      geometry: false,
    });
    await expectListedGaps(record);
    expect(row.clear).toBe(
      job.body.variantIds.length - listedVariants(record).length,
    );
    expect(record.approved).toBe(false);
    for (const level of ['studio', 'board'] as const) {
      const fit = record.levels[level];
      expect(fit.sectionIssues).toEqual([]);
      // The damage-only shoulder planes must not move the two adjacent
      // custom sockets measured on the intact HER-4K.
      const seatX = (name: string) =>
        fit.table.hardpoints.find((p) => p.id === name)!.anchor.rest.origin[0];
      expect(seatX('ct-front')).toBeCloseTo(-0.15, 5);
      expect(seatX('lt-rear')).toBeCloseTo(-5.85, 5);
      for (const torso of [S.LEFT_TORSO, S.RIGHT_TORSO]) {
        expect(
          fit.table.sectionCuts
            ?.filter((c) => c.section === torso)
            .map((c) => c.mode),
        ).toEqual([Mode.REMOVE_SHELLS, Mode.CLIP_AND_CAP]);
      }
      expect(fit.repairs).toEqual([
        expect.objectContaining({
          kind: 'inverted-arm',
          section: S.LEFT_UPPER_ARM,
        }),
        expect.objectContaining({ section: S.LEFT_THIGH, shells: [1] }),
        expect.objectContaining({ section: S.RIGHT_THIGH, shells: [2, 3] }),
        expect.objectContaining({
          kind: 'yoke-winding',
          section: S.CENTER_TORSO,
          afterHash: fit.surfaceHash,
        }),
      ]);
      expect(fit.warnings).toContain('source-open-shoulder-yoke');
      expect(record.review).toContain(level + ':source-open-shoulder-yoke');
      expect(row.issues).toContain(level + ':source-open-shoulder-yoke');
    }
  },
  120000,
);
