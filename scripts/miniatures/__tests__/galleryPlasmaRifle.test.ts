/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  LEVELS,
  MountLevel,
  transformByFrame,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { IDENTITY_FRAME } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { matchesBarrel } from '../gallery/barrels';
import { measureLevel } from '../gallery/measure';
import { pairPrint } from '../gallery/pairedPrint';
import { registerPreviewContacts } from '../gallery/previewRegistration';
import { distance, seatContact } from '../gallery/seats';
import { frontFace } from '../gallery/stripCandidates';
import { StripEdits, stripMesh } from '../gallery/stripMesh';
import { tableSized } from '../gallery/tableSized';
import {
  exactGalleryPrint,
  galleryPrintFixture,
} from './galleryPrint.test-support';
import { listedGaps } from './listedGaps.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const reference = 'buccaneer-bcn-3r';
const model = 'buccaneer-bcn-5w';
const print = galleryPrintFixture(reference, undefined, model);

async function measure() {
  const p = await print();
  const { asset, stockId, geometry, stock } = p;
  const { job } = exactGalleryPrint(reference, model);
  const request = {
    asset,
    stockId,
    geometry,
    body: job.body,
    views: false,
    loadouts: stock.map(({ roster }) => roster.loadout),
    heldInstances: stock.map(({ roster }) => roster.heldTool),
  };
  const studio = await measureLevel(request, MountLevel.Studio, p.studio);
  const board = await measureLevel(
    request,
    MountLevel.Board,
    p.board,
    studio.record.table.hardpoints,
  );
  // The mech's tonnage sets every gun's size.
  return { studio, board, request, tonnage: job.body.tonnage };
}
let cached: ReturnType<typeof measure> | undefined;
const measured = () => (cached ??= measure());

itWithModels(
  'removes both 5W plasma rifle shells and recovers their exact source faces for stock',
  async () => {
    const p = await print();
    const { asset, stockId, geometry, stock } = p;
    const loadout = stock.find((s) => s.id === stockId)!.roster.loadout;
    for (const level of LEVELS) {
      const data = p[level];
      const { original, strip, paired } = data;
      const roots = paired.filter((r) => r.location === L.RIGHT_ARM);
      expect(roots).toHaveLength(1);
      const [gun] = roots;
      expect(gun).toMatchObject({
        kind: 'shell',
        capTriangles: 0,
        sleeveWells: 1,
        stockPiece: { style: 'ppc.plasma.s2' },
      });
      expect(gun.axis!.frame.origin[1]).toBeCloseTo(25.46, 2);
      expect(gun.axis!.frame.forward[2]).toBeCloseTo(-0.0225, 3);
      expect(gun.axis!.reach).toBeCloseTo(8.62, 2);
      expect(strip.warnings).toEqual([
        'strip-unresolved:Right Torso:front:3/4',
      ]);
      const raw = stripMesh(original, G.Upper);
      const selection = new StripEdits(raw);
      const faces = [...raw.shells[39].triangles, ...raw.shells[40].triangles];
      expect(selection.remove(faces)).toBe(true);
      expect(gun.removedTriangles).toBe(faces.length);
      const bare = stripMesh(strip.surfaces, G.Upper);
      const [x, y, z] = gun.center;
      const hit = frontFace(bare, undefined, x, z, 1);
      expect(hit.depth).toBeCloseTo(y, 3);
      expect(bare.shells[hit.shell!].triangles).toHaveLength(
        raw.shells[26].triangles.length,
      );
      expect(
        bare.shells.filter((s) => s.lo[0] > 8 && s.hi[1] > 17),
      ).toHaveLength(0);
      const { record, artistStock, surfaces } = (await measured())[level];
      const seat = record.table.hardpoints.find((s) => s.id === 'ra-front')!;
      expect(matchesBarrel(seat, gun.axis!)).toBe(true);
      const { tonnage } = await measured();
      // The artist's own faces, scaled to the table about their seat.
      const sized = tableSized(
        { surfaces: selection.removed(original) },
        seat,
        'ppc.plasma.s2',
        level,
        { tonnage, chassisId: record.table.chassisId },
      );
      expect(
        artistStock?.pieces.find((part) => part.hardpointId === seat.id),
      ).toMatchObject({
        surfaceHash: surfaceDigest(sized.surfaces),
        section: S.RIGHT_FOREARM,
        style: 'ppc.plasma.s2',
        openings: 1,
      });
      const current = {
        tonnage,
        assetId: asset.id,
        level,
        bodySurfaces: surfaces,
        table: record.table,
        loadout,
      };
      const equipped = (
        next: typeof current & {
          omittedSections?: ReturnType<typeof sectionSubtree>;
        },
      ) =>
        assembleCustomMount(next, artistStock!.hardware).placements.filter(
          (w) => w.hardpointId === seat.id,
        );
      expect(equipped(current)).toHaveLength(1);
      expect(
        equipped({
          ...current,
          loadout: loadout.filter((m) => m.location !== L.RIGHT_ARM),
        }),
      ).toHaveLength(0);
      for (const section of [S.LEFT_TORSO, S.RIGHT_FOREARM, S.RIGHT_TORSO]) {
        const omittedSections = sectionSubtree(section, geometry.configuration);
        expect(equipped({ ...current, omittedSections })).toHaveLength(
          section === S.LEFT_TORSO ? 1 : 0,
        );
      }
      expect(record.sectionIssues).toEqual([]);
      expect(record.customIssues).toEqual([]);
    }
  },
  120000,
);

itWithModels(
  'registers three separate 5W heavy guns and leaves the controller unmeasured',
  async () => {
    const p = await print();
    const stock = p.stock.findIndex((row) => row.id === model);
    const guns = p.studio.strip.removals
      .filter((r) => r.location === L.RIGHT_TORSO)
      .sort((a, b) => b.center[2] - a.center[2]);
    expect(guns).toHaveLength(3);
    for (const level of LEVELS) {
      const { record, stockIssues } = (await measured())[level];
      const seats = record.table.hardpoints.filter(
        (s) => s.location === L.RIGHT_TORSO && s.id.startsWith('rt-front'),
      );
      expect(seats).toHaveLength(4);
      for (const [i, root] of guns.entries()) {
        expect(matchesBarrel(seats[i], root.axis!)).toBe(true);
        expect(root.axis!.frame.forward[2]).toBeCloseTo(-0.023, 2);
        expect(root.axis!.frame.origin[1]).toBeCloseTo(7.2 - i * 0.572, 2);
      }
      expect(seats[3].barrelFit).toBeUndefined();
      expect(seatContact(seats[3])[2]).toBeGreaterThan(
        guns[0].center[2] + guns[0].width,
      );
      expect(
        seats.map((s) =>
          record.stockPlacements
            .filter((w) => w.hardpointId === s.id)
            .map((w) => w.style),
        ),
      ).toEqual([
        ['machine-gun.heavy.s1'],
        ['machine-gun.heavy.s1'],
        ['machine-gun.heavy.s1'],
        ['machine-gun.array.s2'],
      ]);
      expect(record.warnings).toContain(
        'strip-unresolved:Right Torso:front:3/4',
      );
      expect(record.registrationIssues).toEqual([]);
      expect(record.sectionIssues).toEqual([]);
      expect(record.customIssues).toEqual([]);
      expect(record.probeIssues).toEqual([]);
      // The listed pair of guns, and nothing else.
      expect(stockIssues[stock]).toEqual([
        'collision:rt-front[0]/rt-front-2[0]',
        'collision:rt-front-2[0]/rt-front-3[0]',
      ]);
      const listed = listedGaps({
        modelId: model,
        variants: [{ stockId: model }],
      } as unknown as Parameters<typeof listedGaps>[0]);
      expect(listed.map((g) => [g.kind, g.gun, g.location])).toEqual([
        ['collision', 'Heavy Machine Gun + Heavy Machine Gun', 'Right Torso'],
        ['collision', 'Heavy Machine Gun + Heavy Machine Gun', 'Right Torso'],
      ]);
      expect(record.heldTool).toBeDefined();
    }
  },
  120000,
);

itWithModels(
  'rejects the 5W stack if one coarsened gun bends away beneath its unchanged collar',
  async () => {
    const p = await print();
    const { roster, status } = p.stock.find((row) => row.id === model)!;
    const board = p.board.heldTool!.body;
    const raw = stripMesh(board, G.Upper);
    const top = raw.shells.find(
      (s) =>
        s.lo[0] > 3 &&
        s.hi[0] < 6 &&
        s.hi[1] > 7 &&
        s.lo[2] > 30 &&
        s.hi[2] < 33,
    )!;
    const edit = new StripEdits(raw);
    expect(edit.remove(top.triangles)).toBe(true);
    const bent = edit.removed(board).map((s) => ({
      ...s,
      positions: s.positions.map((v, i) =>
        i % 3 === 0 && s.positions[i + 1] > 4 ? v + 0.18 : v,
      ),
    }));
    const fit = pairPrint({
      studio: p.studio.heldTool!.body,
      board: [...edit.apply(board), ...bent],
      geometry: p.geometry,
      identified: true,
      roster,
      status,
      variants: [status.weapons],
    });
    for (const { paired } of [fit.studio, fit.board]) {
      const bank = paired.filter((r) => r.location === L.RIGHT_TORSO);
      expect(bank).toHaveLength(3);
      expect(bank.every((r) => r.axis)).toBe(false);
    }
  },
  60000,
);

itWithModels(
  'reprojects the unused left shin onto the same armor ray with the complete 5W assembly',
  async () => {
    const {
      studio,
      board,
      request: { geometry, loadouts },
      tonnage,
    } = await measured();
    const shin = (r: typeof studio.record) =>
      r.table.hardpoints.find((s) => s.id === 'll-front')!;
    const before = seatContact(shin(studio.record)),
      anchor = seatContact(shin(board.record));
    expect(distance(before, anchor)).toBeGreaterThan(1);
    const result = registerPreviewContacts(
      geometry,
      loadouts,
      studio,
      board,
      tonnage,
    );
    expect(result.details.filter((d) => d.issue)).toEqual([]);
    expect(shin(result.levels.board)).toEqual(shin(board.record));
    const p = seatContact(shin(result.levels.studio));
    expect(p[0]).toBeCloseTo(anchor[0], 5);
    expect(p[2]).toBeCloseTo(anchor[2], 5);
    expect(distance(p, anchor)).toBeLessThan(0.12);
    for (const level of LEVELS) {
      const prior = level === MountLevel.Studio ? studio : board;
      const after = result.levels[level];
      const [x, y, z] = seatContact(shin(after));
      const hit = frontFace(
        stripMesh(prior.surfaces, G.Lower),
        undefined,
        x,
        z,
        1,
      );
      expect(hit.depth).toBeCloseTo(y, 4);
      expect(after.table.hardpoints.filter((s) => s.id !== 'll-front')).toEqual(
        prior.record.table.hardpoints.filter((s) => s.id !== 'll-front'),
      );
      expect(after.heldTool).toEqual(prior.record.heldTool);
      expect(after.stockPieces).toEqual(prior.record.stockPieces);
    }
  },
  120000,
);

itWithModels(
  'keeps the original shin when an unevaluated second grip or incomplete assembly makes the proof unsafe',
  async () => {
    const {
      studio,
      board,
      request: { geometry, loadouts },
      tonnage,
    } = await measured();
    const grip = studio.grip!;
    const omit = jest.fn((armed: Parameters<typeof grip.attach>[0]) => armed);
    const hardware = jest.fn(studio.artistStock!.hardware);
    for (const unsafe of [
      { ...studio, grip: undefined },
      {
        ...studio,
        record: { ...studio.record, secondTool: studio.record.heldTool },
      },
      {
        ...studio,
        artistStock: { ...studio.artistStock!, hardware },
        grip: { ...grip, attach: omit },
      },
    ]) {
      const result = registerPreviewContacts(
        geometry,
        loadouts,
        unsafe,
        board,
        tonnage,
      );
      expect(result.levels.studio).toBe(unsafe.record);
      expect(result.levels.board).toBe(board.record);
      expect(result.details.find((d) => d.id === 'll-front')?.issue).toBe(
        'seat-detail:ll-front',
      );
    }
    expect(omit).toHaveBeenCalled();
    expect(hardware).toHaveBeenCalled();
  },
  120000,
);

itWithModels(
  'rejects an offset board sleeve even if it still touches both the core and arm',
  async () => {
    const p = await print();
    const { roster, status } = p.stock.find((s) => s.id === model)!;
    const board = p.board.heldTool!.body;
    const raw = stripMesh(board, G.Upper);
    const sleeve = raw.shells.find(
      (s) => s.lo[0] > 9 && s.hi[1] > 24 && s.hi[1] < 25,
    )!;
    const edit = new StripEdits(raw);
    expect(edit.remove(sleeve.triangles)).toBe(true);
    const offset = transformByFrame(edit.removed(board), {
      ...IDENTITY_FRAME,
      origin: [0.24, 0, 0],
    });
    const fit = pairPrint({
      studio: p.studio.heldTool!.body,
      board: [...edit.apply(board), ...offset],
      geometry: p.geometry,
      identified: true,
      roster,
      status,
      variants: [status.weapons],
    });
    for (const { strip, paired } of [fit.studio, fit.board]) {
      expect(paired.some((r) => r.location === L.RIGHT_ARM)).toBe(false);
      expect(strip.warnings).toContain('strip-unresolved:Right Arm:front:0/1');
      expect(paired.filter((r) => r.location === L.RIGHT_TORSO)).toHaveLength(
        3,
      );
    }
  },
  60000,
);
