/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { Vector3 } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import {
  LEVELS,
  MountLevel,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { isLauncherStyle } from '@/components/gameplay/miniatureAssets/weapons/layout';
import { MODULE_STYLES } from '@/components/gameplay/miniatureAssets/weapons/styles';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { pointKey } from '@/components/gameplay/miniatureHierarchy/bodySegmentationClip';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { galleryCutPlan } from '../gallery/cuts';
import { fitCelerityCuts } from '../gallery/cutsCelerity';
import { legContacts } from '../gallery/cutsLegSeams';
import { measureLevel } from '../gallery/measure';
import { seatContact } from '../gallery/seats';
import { shellSkin } from '../gallery/shellSkin';
import { stripMesh, type IStripMesh } from '../gallery/stripMesh';
import { shellTree } from '../gallery/stripShellGeometry';
import { countOpenSeams } from '../gallery/verifySeams';
import { contactPoints, crosses, meshTree } from '../mounts/checks';
import {
  exactGalleryPrint,
  galleryPrintFixture,
} from './galleryPrint.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const print = ['celerity-clr-02-x-d', C.QUAD, 'celerity-clr-03-oc'] as const;
const selected = galleryPrintFixture(...print);
/** The mech's tonnage sets every gun's size. */
const sizing = () => ({
  tonnage: exactGalleryPrint(print[0], print[2]).job.body.tonnage,
});
/** The launchers that fit the shoulder at their table size. Every other
 * launcher cuts into the jaw, and the fit names it. */
const FITTING = [
  'missile.lrm.s1.r5',
  'missile.srm.s1.r2',
  'streak.srm.s1.r2',
  'missile.mml.s1.r3',
  'missile.mml.s1.r5',
  'missile.thunderbolt.s1.r5',
  'missile.thunderbolt.s2.r10',
  'missile.thunderbolt.s2.r15',
  'missile.narc.s1',
  'streak.lrm.s1.r5',
  'rocket.grenade.s1',
];
async function measured() {
  const choice = await selected();
  const { job } = exactGalleryPrint(print[0], print[2]);
  const input = {
    body: job.body,
    asset: choice.asset,
    geometry: choice.geometry,
    stockId: choice.stockId,
    loadouts: choice.stock.map((s) => s.roster.loadout),
    views: false,
  };
  const studio = await measureLevel(input, MountLevel.Studio, choice.studio);
  const board = await measureLevel(
    input,
    MountLevel.Board,
    choice.board,
    studio.record.table.hardpoints,
  );
  return { studio, board };
}
let cached: ReturnType<typeof measured> | undefined;
const measurements = () => (cached ??= measured());

function keys(mesh: IStripMesh, id: number, material?: M) {
  const result = new Set<string>();
  for (const t of mesh.shells[id].triangles) {
    if (material && material !== mesh.materialByTriangle[t]) continue;
    for (let k = 0; k < 3; k++) {
      const i = mesh.indices[3 * t + k] * 3;
      result.add(
        pointKey(
          mesh.positions[i],
          mesh.positions[i + 1],
          mesh.positions[i + 2],
        ),
      );
    }
  }
  return result;
}

function onArmor(raw: readonly IMiniatureSurface[], at: Vector3) {
  const armor = stripMesh(
    raw.filter((s) => s.material === M.Armor),
    G.Lower,
  );
  return armor.shells.some((s) => shellSkin(armor, s)(at, 0.0005));
}

itWithModels(
  'preserves the twelve leg cuts, rejects other carriers and reports a missing shoulder seat',
  async () => {
    const { asset, geometry, board } = await selected();
    const raw = board.strip.surfaces;
    const { refined } = board.cutPlan ?? galleryCutPlan(raw, geometry);
    const fit = fitCelerityCuts(
      asset,
      raw,
      refined,
      geometry,
      MountLevel.Board,
      sizing(),
    )!;
    expect(fit.cuts).toHaveLength(15);
    expect(
      fit.cuts
        .filter((cut, index) => cut !== refined[index])
        .map((cut) => cut.section),
    ).toEqual([S.HEAD, S.LEFT_TORSO, S.RIGHT_TORSO]);
    for (const altered of [
      { ...asset, source: 'other' },
      { ...asset, designId: undefined },
      { ...asset, id: 'other' },
    ])
      expect(
        fitCelerityCuts(
          altered,
          raw,
          refined,
          geometry,
          MountLevel.Board,
          sizing(),
        ),
      ).toBeUndefined();
    expect(
      fitCelerityCuts(
        asset,
        raw.filter((s) => s.material !== M.Eye),
        refined,
        geometry,
        MountLevel.Board,
        sizing(),
      ),
    ).toBeUndefined();
    expect(
      fitCelerityCuts(
        asset,
        raw,
        [...refined, refined[0]],
        geometry,
        MountLevel.Board,
        sizing(),
      ),
    ).toBeUndefined();
    const warnings: string[] = [];
    expect(fit.place([], warnings)).toEqual([]);
    expect(warnings).toEqual(['shoulder-clearance:lt-front']);
  },
  120_000,
);

itWithModels(
  'takes the complete OC jaw and keeps the flanges, roof, shoulder housings and leg posts connected',
  async () => {
    const results = await measurements();
    for (const level of LEVELS) {
      const { surfaces: raw, record } = results[level];
      const { table } = record;
      const mesh = stripMesh(raw, G.Lower);
      expect(mesh.shells).toHaveLength(40);
      // Independent witnesses on this print. Four small cab details change
      // shell order on the coarse mesh. The core and shoulder are shared.
      const cab =
        level === MountLevel.Studio
          ? [0, 1, 2, 5, 6, 7, 8]
          : [0, 1, 2, 18, 19, 20, 21];
      const shared = [3, 4];
      const ct = new Vector3(
        ...seatContact(table.hardpoints.find((s) => s.id === 'ct-front')!),
      );
      expect(onArmor(raw, ct)).toBe(true);
      const cuts = [S.HEAD, S.LEFT_TORSO, S.RIGHT_TORSO].map(
        (id) => table.sectionCuts!.find((cut) => cut.section === id)!,
      );
      for (let mask = 1; mask < 8; mask++) {
        const dropped = cuts.filter((_, i) => mask & (1 << i));
        const { surfaces } = segmentBodySurfaces(
          raw,
          dropped.map((c) => c.section),
          table.sectionCuts!,
        );
        const after = stripMesh(surfaces, G.Lower);
        const connected = legContacts(after).component(
          after.shells[0],
          after.shells,
        );
        expect(connected.length).toBe(after.shells.length);
        expect(countOpenSeams(raw, surfaces, dropped)).toBe(0);
        expect(onArmor(surfaces, ct)).toBe(true);
        if (dropped.length !== 1) continue;
        const remaining = new Set(
          after.shells.flatMap((s) => [...keys(after, s.id)]),
        );
        for (const { id } of mesh.shells) {
          const lost = [...keys(mesh, id)].filter((p) => !remaining.has(p));
          if (mask === 1 && cab.includes(id)) {
            expect(lost.length).toBe(keys(mesh, id).size);
          } else if (mask === 1 && shared.includes(id)) {
            expect(
              [...keys(mesh, id, M.Weapon)].filter((p) => !remaining.has(p)),
            ).toEqual([]);
          } else if (mask !== 1 && id === 4) {
            expect(lost.length).toBeGreaterThan(0);
          } else {
            expect(lost.length).toBe(0);
          }
        }
      }
      expect(record.sectionIssues).toEqual([]);
      expect(record.registrationIssues).toEqual([]);
    }
  },
  240_000,
);

itWithModels(
  'supports every front left OC rack on the shoulder without intersecting the jaw',
  async () => {
    const results = await measurements();
    const styles = MODULE_STYLES.filter(isLauncherStyle);
    expect(styles).toHaveLength(43);
    const blocked = styles.filter((style) => !FITTING.includes(style));
    expect(blocked).toHaveLength(styles.length - FITTING.length);
    for (const level of LEVELS) {
      const {
        surfaces,
        record: { table, warnings },
      } = results[level];
      expect(
        warnings.filter((w) => w.startsWith('shoulder-clearance:')),
      ).toEqual(blocked.map((style) => 'shoulder-clearance:lt-front@' + style));
      const mesh = stripMesh(surfaces, G.Lower);
      const seat = table.hardpoints.find((s) => s.id === 'lt-front')!;
      const right = table.hardpoints.find((s) => s.id === 'rt-front')!;
      expect(seatContact(seat).slice(1)).toEqual(seatContact(right).slice(1));
      expect(seat.anchor.rest.scale).toBe(right.anchor.rest.scale);
      expect(seat.anchor.rest.forward).toEqual(right.anchor.rest.forward);
      expect(seat.anchor.rest.up).toEqual(right.anchor.rest.up);
      const damaged = (loss: S[]) =>
        meshTree(
          segmentBodySurfaces(surfaces, loss, table.sectionCuts!).surfaces,
        );
      const retained = damaged([S.HEAD, S.RIGHT_TORSO]);
      const detached = damaged([S.LEFT_TORSO]);
      const trees = mesh.shells.map((s) => shellTree(mesh, s.id));
      const reaching: string[] = [];
      for (const style of styles) {
        const hw = seatHardware(seat, [style], level, sizing());
        const rack = meshTree([...hw.supports, ...hw.weapons.flat()]);
        expect(crosses(rack, retained)).toBe(true);
        if (crosses(rack, detached)) reaching.push(style);
        const contacts = contactPoints(rack, trees[4]);
        for (const axis of ['x', 'z'] as const) {
          const values = contacts.map((p) => p[axis]);
          expect(Math.max(...values) - Math.min(...values)).toBeGreaterThan(
            seat.anchor.rest.scale,
          );
        }
        const intrusions = trees.flatMap((t, i) =>
          i !== 4 && crosses(rack, t) ? [i] : [],
        );
        expect({ level, style, clear: !intrusions.length }).toEqual({
          level,
          style,
          clear: FITTING.includes(style),
        });
      }
      // A rack that fits leaves with the left torso. Only the named ones
      // still touch the body without it.
      expect(reaching).toEqual(blocked);
    }
  },
  240_000,
);
