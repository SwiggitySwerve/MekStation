/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { Vector3 } from 'three';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import {
  merge,
  surfaceDigest,
} from '@/components/gameplay/miniatureAssets/surfaces';
import {
  LEVELS,
  MountLevel,
  transformByFrame,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  IDENTITY_FRAME,
  composeFrames,
  frameErrors,
} from '@/components/gameplay/miniatureHierarchy/frames';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { heldToolPlan } from '../gallery/heldTool';
import { readGalleryJobs } from '../gallery/inputs';
import {
  pairedRetractedTransfer,
  recoverRetractedTransfer,
} from '../gallery/retractedTransfer';
import { stripMesh, StripEdits } from '../gallery/stripMesh';
import { shellTree } from '../gallery/stripShellGeometry';
import { continuousToolClearance } from '../gallery/toolClearance';
import { countOpenSeams } from '../gallery/verifySeams';
import { crosses, meshTree } from '../mounts/checks';
import { readHeldPrint } from './galleryHeldTool.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const sourceId = 'grigori-c-grg-o-invictus',
  carrierId = 'grigori-c-grg-oa-dominus';
const instanceId = 'mount:recovered:retractable-blade:Left Arm@7,8,9,10';

async function fixture() {
  const {
    jobs: [{ body }],
  } = readGalleryJobs([sourceId]);
  const carrier = await readHeldPrint(sourceId, carrierId);
  const donor = await readHeldPrint(sourceId, sourceId);
  return { carrier, donor, body };
}

itWithModels(
  'registers both real Invictus rail pieces on the Dominus cuff, clear of the claw and legs',
  async () => {
    const { carrier, donor, body } = await fixture();
    const pair = pairedRetractedTransfer(carrier, donor, body);
    expect(pair).toBeDefined();
    for (const level of LEVELS) {
      const result = pair![level];
      const {
        held,
        donor: source,
        sourceToFit,
        supports,
        supportShells,
        clearance,
        recess,
      } = result;
      expect(result).toMatchObject({
        carrierCuff: 14,
        donorCuff: 10,
        supportShells: [27, 28],
      });
      expect(source).toMatchObject({
        modelId: sourceId,
        inputHash: donor.asset[level].sha256,
        sourceHash: donor.asset.sourceHash,
        level,
        instanceId,
        shell: 29,
      });
      expect(held).toMatchObject({
        modelId: carrierId,
        inputHash: carrier.asset[level].sha256,
        sourceHash: carrier.asset.sourceHash,
        level,
        instanceId,
        location: L.LEFT_ARM,
        owner: S.LEFT_FOREARM,
        equipmentId: 'retractable-blade',
        sourceToFit,
      });
      expect(held.originalTool).toBe(source.tool);
      expect(held.grip).toEqual({
        ...composeFrames(sourceToFit, source.grip),
        scale: 1,
      });
      expect(frameErrors(held.grip)).toEqual([]);
      expect(frameErrors(sourceToFit)).toEqual([]);
      expect(sourceToFit.scale).toBeCloseTo(1.0535, 2);
      expect(held.grip.forward[2]).toBeCloseTo(-0.322, 2);
      expect(held.grip.up[0]).toBeCloseTo(
        level === MountLevel.Studio ? 0.037 : 0.027,
        2,
      );
      expect(recess).toBeCloseTo(
        level === MountLevel.Studio ? 0.3025 : 0.2661,
        2,
      );
      const mesh = stripMesh(donor[level], G.Upper),
        remove = new StripEdits(mesh);
      expect(
        remove.remove(
          [...supportShells, source.shell].flatMap(
            (i) => mesh.shells[i].triangles,
          ),
        ),
      ).toBe(true);
      const pieces = remove.removed(donor[level]);
      const carrierMesh = stripMesh(carrier[level], G.Upper);
      const full = merge([...supports, ...held.tool]);
      expect(full.reduce((n, s) => n + s.indices.length, 0)).toBe(
        pieces.reduce((n, s) => n + s.indices.length, 0),
      );
      const emptyMesh = stripMesh(source.body, G.Upper);
      const onlySupport = new StripEdits(emptyMesh);
      expect(
        onlySupport.remove(
          supportShells.flatMap((i) => emptyMesh.shells[i].triangles),
        ),
      ).toBe(true);
      expect(surfaceDigest(supports)).toBe(
        surfaceDigest(
          transformByFrame(onlySupport.removed(source.body), sourceToFit),
        ),
      );
      expect(surfaceDigest(held.tool)).toBe(
        surfaceDigest(transformByFrame(source.tool, sourceToFit)),
      );
      expect(surfaceDigest(held.body)).toBe(
        surfaceDigest(merge([...carrier[level], ...supports])),
      );
      expect(clearance).toBeGreaterThan(0.5);
      expect(clearance).toBeCloseTo(
        continuousToolClearance(carrier[level], full),
        5,
      );
      const bracket = meshTree(supports),
        blade = meshTree(held.tool);
      const contacts = carrierMesh.shells.filter((s) =>
        crosses(bracket, shellTree(carrierMesh, s.id)),
      );
      expect(contacts.map((s) => s.id)).toEqual([13, 14, 15]);
      expect(crosses(blade, meshTree(carrier[level]))).toBe(false);
      const mounts = stripMesh(supports, G.Upper);
      expect(mounts.shells).toHaveLength(2);
      for (const part of mounts.shells)
        expect(crosses(blade, shellTree(mounts, part.id))).toBe(true);
      const plan = heldToolPlan(
        held,
        { surfaces: held.body, removals: [], warnings: [] },
        carrier.geometry,
      );
      expect(plan).toBeDefined();
      const cuts = plan!.refined;
      for (const section of [
        S.LEFT_HAND,
        S.LEFT_FOREARM,
        S.LEFT_UPPER_ARM,
        S.LEFT_SHOULDER,
        S.LEFT_TORSO,
        S.RIGHT_TORSO,
      ]) {
        const lost = sectionSubtree(section, carrier.geometry.configuration);
        const damaged = segmentBodySurfaces(held.body, lost, cuts).surfaces;
        expect(crosses(blade, meshTree(damaged))).toBe(
          !lost.includes(S.LEFT_FOREARM),
        );
        expect(
          countOpenSeams(
            held.body,
            damaged,
            cuts.filter((c) => lost.includes(c.section)),
          ),
        ).toBe(0);
      }
    }
  },
  100000,
);

itWithModels(
  'rejects a cross-chassis, unlabelled, stale, duplicate or wrong-arm source before transfer',
  async () => {
    const { carrier, donor, body } = await fixture();
    const bad = [
      { ...body, referenceId: 'other' },
      { ...body, models: body.models.filter((m) => m.id !== sourceId) },
      {
        ...body,
        models: [...body.models, { ...donor.asset, id: 'second-print' }],
      },
    ];
    for (const altered of bad)
      expect(pairedRetractedTransfer(carrier, donor, altered)).toBeUndefined();
    for (const patch of [
      { designId: undefined },
      { sourceHash: carrier.asset.sourceHash },
      { board: carrier.asset.board },
    ])
      expect(
        pairedRetractedTransfer(
          carrier,
          { ...donor, asset: { ...donor.asset, ...patch } },
          body,
        ),
      ).toBeUndefined();
    const loadout = donor.roster.loadout.map((m) =>
      m.instanceId === instanceId ? { ...m, location: L.RIGHT_ARM } : m,
    );
    expect(
      pairedRetractedTransfer(
        carrier,
        { ...donor, roster: { ...donor.roster, loadout } },
        body,
      ),
    ).toBeUndefined();
    expect(
      pairedRetractedTransfer(
        {
          ...carrier,
          geometry: {
            ...carrier.geometry,
            sections: carrier.geometry.sections.filter(
              (s) => s !== S.LEFT_HAND,
            ),
          },
        },
        donor,
        body,
      ),
    ).toBeUndefined();
    expect(pairedRetractedTransfer(donor, carrier, body)).toBeUndefined();
  },
  30000,
);

itWithModels(
  'rejects an upper-arm face that fouls the rotating pin but misses the blade',
  async () => {
    const { carrier, donor } = await fixture();
    const replay = (board: typeof carrier.board) =>
      recoverRetractedTransfer(
        carrier.asset,
        board,
        donor.asset,
        donor.board,
        MountLevel.Board,
        instanceId,
      );
    const transfer = replay(carrier.board)!;
    const pin = shellTree(stripMesh(transfer.supports, G.Upper), 1);
    const center = pin.box.getCenter(new Vector3()).toArray();
    const mesh = stripMesh(carrier.board, G.Upper);
    // This corner of shell 13 is shared by multiple painted faces. Pull
    // all copies through the pin, leaving its existing rail contact intact.
    const corner = mesh.positions.slice(4911 * 3, 4912 * 3);
    const blocked = carrier.board.map((s) => {
      const positions = s.positions.slice();
      for (let i = 0; i < positions.length; i += 3)
        if (corner.every((v, k) => v === positions[i + k]))
          positions.set(center, i);
      return { ...s, positions };
    });
    const upper = shellTree(stripMesh(blocked, G.Upper), 13);
    expect(crosses(upper, pin)).toBe(true);
    expect(crosses(upper, meshTree(transfer.held.tool))).toBe(false);
    expect(replay(blocked)).toBeUndefined();
  },
  30000,
);

itWithModels(
  'a moved side plate, a mismatched detail level or a blocked leg withholds the real paired transfer',
  async () => {
    const { carrier, donor, body } = await fixture();
    const board = carrier.board;
    expect(
      recoverRetractedTransfer(
        carrier.asset,
        board,
        donor.asset,
        donor.studio,
        MountLevel.Board,
        instanceId,
      ),
    ).toBeUndefined();
    expect(
      recoverRetractedTransfer(
        carrier.asset,
        board,
        donor.asset,
        donor.board,
        MountLevel.Board,
        '',
      ),
    ).toBeUndefined();
    const mesh = stripMesh(board, G.Upper),
      edit = new StripEdits(mesh);
    expect(edit.remove(mesh.shells[15].triangles)).toBe(true);
    const moved = transformByFrame(edit.removed(board), {
      ...IDENTITY_FRAME,
      origin: [0, 1, 0],
    });
    // This still touches the cuff, but the plate's surface no longer
    // matches the donor. A contact graph on its own would accept it.
    expect(crosses(meshTree(moved), shellTree(mesh, 14))).toBe(true);
    expect(
      pairedRetractedTransfer(
        { ...carrier, board: [...edit.apply(board), ...moved] },
        donor,
        body,
      ),
    ).toBeUndefined();
    // At rest the rail is clear. Twisting the legs into its rear
    // bracket still clears the blade itself.
    const blocked = board.map((s) =>
      s.group === G.Lower
        ? transformByFrame([s], { ...IDENTITY_FRAME, origin: [3, 0, 0] })[0]
        : s,
    );
    expect(
      recoverRetractedTransfer(
        carrier.asset,
        blocked,
        donor.asset,
        donor.board,
        MountLevel.Board,
        instanceId,
      ),
    ).toBeUndefined();
  },
  60000,
);
