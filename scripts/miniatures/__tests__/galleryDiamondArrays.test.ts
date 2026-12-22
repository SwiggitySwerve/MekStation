/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { relieveBoardSockets } from '../gallery/boardSocketRelief';
import { registerTorsoCollars } from '../gallery/collarBounds';
import { galleryCutPlan } from '../gallery/cuts';
import { selectsExactly } from '../gallery/cutsShell';
import { lipHeight } from '../gallery/launcherClearance';
import { pairPrint } from '../gallery/pairedPrint';
import { registerPodShoulders } from '../gallery/podBounds';
import { rosterStatus } from '../gallery/rosters';
import { frontFace } from '../gallery/stripCandidates';
import { stripMesh, StripEdits } from '../gallery/stripMesh';
import { shellWitness, witnessedShell } from '../gallery/stripShellGeometry';
import { galleryPrintFixture } from './galleryPrint.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const titan = galleryPrintFixture(
  'titan-ii-ti-2p',
  undefined,
  'titan-ii-ti-2pa',
);

itWithModels(
  'loses the complete Titan II arm and fingers while retaining the six-well socket and the whole chest',
  async () => {
    const { studio, board, geometry } = await titan();
    for (const {
      strip: { surfaces },
      paired,
    } of [studio, board]) {
      const { refined } = galleryCutPlan(surfaces, geometry);
      const flanks = registerTorsoCollars(
        surfaces,
        refined,
        paired,
        geometry.configuration,
      );
      const cuts = registerPodShoulders(surfaces, flanks, paired);
      const mesh = stripMesh(surfaces, G.Upper);
      const rack = paired.find((r) => r.openings === 6)!;
      for (const [section, sign] of [
        [S.LEFT_UPPER_ARM, -1],
        [S.RIGHT_UPPER_ARM, 1],
      ] as const) {
        const arm = cuts.find((c) => c.section === section)!;
        const parts = mesh.shells.filter(
          (s) => sign * (sign < 0 ? s.hi[0] : s.lo[0]) > 8,
        );
        expect(parts.length).toBeGreaterThan(12);
        expect(selectsExactly(surfaces, mesh, arm, parts)).toBe(true);
        const wrist = cuts.find(
          (c) => c.section === (sign < 0 ? S.LEFT_HAND : S.RIGHT_HAND),
        )!;
        const elbow = cuts.find(
          (c) => c.section === (sign < 0 ? S.LEFT_FOREARM : S.RIGHT_FOREARM),
        )!;
        const fist = parts.filter((s) => s.lo[1] > 15);
        const lower = parts.filter((s) => s.hi[2] < 38);
        expect(fist).toHaveLength(12);
        expect(selectsExactly(surfaces, mesh, wrist, fist)).toBe(true);
        expect(selectsExactly(surfaces, mesh, elbow, lower)).toBe(true);
        const lost = segmentBodySurfaces(surfaces, [section], [arm]);
        const [x, y, z] = rack.center;
        expect(
          frontFace(stripMesh(lost.surfaces, G.Upper), undefined, x, z, 1)
            .depth,
        ).toBeCloseTo(y, 4);
      }
    }
  },
  90000,
);

itWithModels(
  'removes all eight four-tube receivers and keeps the unidentified array controllers separate',
  async () => {
    const print = await titan();
    for (const { strip, original, paired, socketSource } of [
      print.studio,
      print.board,
    ]) {
      const guns = paired.filter((r) => r.sleeveWells === 4);
      expect(guns).toHaveLength(8);
      const bare = stripMesh(strip.surfaces, G.Upper),
        artist = stripMesh(original, G.Upper);
      expect(
        paired.find((r) => r.location === L.HEAD)?.axis?.frame.origin[2],
      ).toBeCloseTo(52.5544, 3);
      expect(artist.shells.length - bare.shells.length).toBe(40 + 6);
      // The board recess is cut after removal. Recover the exact artist
      // shells missing before that cut, including the four tubes per gun.
      const stripped = socketSource ? stripMesh(socketSource, G.Upper) : bare;
      const missing = new Set(
        artist.shells.filter((s) => !witnessedShell(stripped, shellWitness(s))),
      );
      expect(missing.size).toBe(40 + 6);
      const edits = new StripEdits(artist);
      for (const part of missing)
        expect(edits.remove(part.triangles)).toBe(true);
      expect(surfaceDigest(edits.apply(original))).toBe(
        surfaceDigest(socketSource ?? strip.surfaces),
      );
      expect(strip.removals.reduce((n, r) => n + r.removedTriangles, 0)).toBe(
        (artist.indices.length - stripped.indices.length) / 3,
      );
      for (const location of [L.LEFT_TORSO, L.RIGHT_TORSO]) {
        expect(strip.warnings).toContain(
          'strip-unresolved:' + location + ':front:4/5',
        );
        const side = guns.filter((g) => g.location === location);
        expect(side).toHaveLength(4);
        for (const g of side) {
          const piece = g.stockPiece;
          if (!piece || !('shells' in piece)) throw Error('Missing receiver');
          expect(piece.style).toBe('machine-gun.s1');
          expect(piece.shells).toHaveLength(5);
          let triangles = 0;
          for (const witness of piece.shells) {
            const shell = witnessedShell(artist, witness)!;
            expect(missing.delete(shell)).toBe(true);
            expect(
              location === L.LEFT_TORSO ? -shell.hi[0] : shell.lo[0],
            ).toBeGreaterThan(0);
            triangles += shell.triangles.length;
          }
          expect(triangles).toBe(g.removedTriangles);
          const axis = g.axis!;
          expect(axis.frame.forward[2]).toBeCloseTo(-0.084, 2);
          expect(axis.width).toBeCloseTo(0.89, 1);
          expect(axis.reach).toBeGreaterThan(1.35);
          expect(axis.reach).toBeLessThan(1.48);
          const [x, y, z] = applyFrame(axis.frame, [0, -axis.reach, 0]);
          expect(Math.abs(x)).toBeGreaterThan(4.6);
          expect(Math.abs(x)).toBeLessThan(6.5);
          expect(
            Math.abs(frontFace(bare, undefined, x, z, 1).depth - y),
          ).toBeLessThan(0.001);
        }
      }
      expect(missing.size).toBe(6);
    }
  },
  90000,
);

itWithModels(
  'attributes the board triangle increase only to the left six-well socket',
  async () => {
    const { studio, board, stock, stockId } = await titan();
    expect(studio.socketSource).toBeUndefined();
    const source = board.socketSource!;
    expect(source).toBeDefined();
    const rack = board.paired.find((r) => r.openings === 6)!;
    expect(rack.location).toBe(L.LEFT_TORSO);
    const high = studio.paired.find((r) => r.face === rack.face)!;
    const before = { ...board.strip, surfaces: source };
    const { status } = stock.find((row) => row.id === stockId)!;
    const after = relieveBoardSockets(
      [{ studio: high, board: rack }],
      studio.strip,
      before,
      status.weapons,
    );
    expect(lipHeight(rack.face!, source, -0.5)?.blocked).toBe(true);
    expect(lipHeight(rack.face!, board.strip.surfaces, -0.5)?.blocked).toBe(
      false,
    );
    expect(surfaceDigest(after.surfaces)).toBe(
      surfaceDigest(board.strip.surfaces),
    );
    const changes = board.strip.surfaces.flatMap((s, i) => {
      const delta = (s.indices.length - source[i].indices.length) / 3;
      return delta ? [[s.group, s.material, delta]] : [];
    });
    // Eighteen armor faces become 158, and seven trim faces become 33.
    expect(changes).toEqual([
      [G.Upper, M.Armor, 158 - 18],
      [G.Upper, M.Trim, 33 - 7],
    ]);
  },
  90000,
);

itWithModels(
  'separates each long plasma rifle from its shallow inboard wrist lens on both prints',
  async () => {
    const { studio, board } = await titan();
    for (const level of [studio, board]) {
      const bare = stripMesh(level.strip.surfaces, G.Upper);
      for (const arm of [L.LEFT_ARM, L.RIGHT_ARM]) {
        const pair = level.paired.filter((r) => r.location === arm);
        expect(pair).toHaveLength(2);
        expect(level.strip.warnings).not.toContain(
          'strip-unresolved:' + arm + ':front:1/2',
        );
        const [gun, lens] = pair.sort(
          (a, b) => Math.abs(b.center[0]) - Math.abs(a.center[0]),
        );
        expect(Math.abs(gun.axis!.frame.origin[0])).toBeCloseTo(18.93, 1);
        expect(gun.axis!.reach).toBeCloseTo(6.37, 1);
        expect(Math.abs(lens.axis!.frame.origin[0])).toBeCloseTo(13.95, 1);
        expect(lens.axis!.frame.forward[2]).toBeCloseTo(-0.084, 2);
        expect(lens.axis!.reach).toBeCloseTo(0.255, 2);
        const [x, y, z] = applyFrame(lens.axis!.frame, [
          0,
          -lens.axis!.reach,
          0,
        ]);
        expect(frontFace(bare, undefined, x, z, 1).depth).toBeCloseTo(y, 4);
        const raw = level.strip.removals.find(
          (r) => r.location === arm && Math.abs(r.center[0]) < 16,
        )!;
        if (level === board) {
          expect(raw.axis).toBeUndefined();
          expect(raw.coverShift).toBeGreaterThan(0.14);
          expect(raw.coverShift).toBeLessThan(0.28);
        } else expect(raw.axis).toEqual(lens.axis);
      }
    }
  },
  90000,
);

itWithModels(
  'keeps the detailed wrist lenses when one low-detail shaft is missing',
  async () => {
    const { studio, board, stock, stockId, geometry } = await titan();
    const { roster } = stock.find((row) => row.id === stockId)!;
    const mesh = stripMesh(board.original, G.Upper),
      edits = new StripEdits(mesh);
    const lens = mesh.shells.find(
      (s) =>
        s.lo[0] > -15 &&
        s.hi[0] < -13 &&
        s.lo[1] > 10 &&
        s.lo[2] > 28 &&
        s.hi[2] < 31,
    );
    expect(lens).toBeDefined();
    expect(edits.remove(lens!.triangles)).toBe(true);
    const status = rosterStatus(roster, false);
    const pair = pairPrint({
      studio: studio.original,
      board: edits.apply(board.original),
      geometry,
      identified: true,
      roster,
      status,
      variants: [status.weapons],
    });
    for (const fit of [pair.studio, pair.board]) {
      expect(fit.paired.filter((r) => r.sleeveWells === 4)).toHaveLength(8);
      for (const arm of [L.LEFT_ARM, L.RIGHT_ARM]) {
        expect(fit.strip.warnings).toContain(
          'strip-unresolved:' + arm + ':front:1/2',
        );
        expect(fit.paired.filter((r) => r.location === arm)).toHaveLength(1);
      }
    }
  },
  90000,
);

itWithModels(
  'rejects an incomplete board receiver, reversed stock order or an unidentified appearance',
  async () => {
    const { studio, board, geometry, stock, stockId } = await titan();
    expect(board.paired.filter((r) => r.sleeveWells === 4)).toHaveLength(8);
    const { roster } = stock.find((row) => row.id === stockId)!;
    const mesh = stripMesh(board.original, G.Upper),
      edits = new StripEdits(mesh);
    const tube = mesh.shells.find(
      (s) =>
        s.lo[0] > -6 &&
        s.hi[0] < -5 &&
        s.lo[2] > 36 &&
        s.hi[2] < 38 &&
        s.hi[1] > 8.9,
    );
    expect(tube).toBeDefined();
    expect(edits.remove(tube!.triangles)).toBe(true);
    const reversed = { ...roster, loadout: [...roster.loadout].reverse() };
    for (const [low, rows, identified] of [
      [edits.apply(board.original), roster, true],
      [board.original, reversed, true],
      [board.original, roster, false],
    ] as const) {
      const status = rosterStatus(rows, false);
      const pair = pairPrint({
        studio: studio.original,
        board: low,
        geometry,
        identified,
        roster: rows,
        status,
        variants: [status.weapons],
      });
      for (const fit of [pair.studio, pair.board])
        expect(fit.paired.some((r) => r.sleeveWells === 4)).toBe(false);
    }
  },
  90000,
);
