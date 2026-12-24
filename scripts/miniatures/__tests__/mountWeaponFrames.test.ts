/**
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 * @spec openspec/changes/artist-model-hotswap-no-procedural-fallback/specs/unit-sprite-system/spec.md
 */
import { join } from 'node:path';

import { SeatRole } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { weaponLayout } from '@/components/gameplay/miniatureHierarchy/weaponLayouts';

import { readBodyRecipes } from '../mounts/bodies';
import {
  applyFrame,
  composeFrames,
  MountFacing,
  placementDigest,
  resolvePlacements,
  type IMountRecipe,
  type ISeat,
} from '../mounts/contract';
import {
  buildPreparedHardpointTables,
  readBodyCuts,
  readSeatSections,
} from '../mounts/hardpoints';
import { readPointsFile } from '../mounts/points';

const body = 'panther-alley-cat-1';
const saddle = 'right-forearm';
const alternate = 'right-forearm-turned';
const sections = readSeatSections()[body];
const cuts = readBodyCuts()[body];
/** No points files: the rule reads the seats as each body was fitted. The
 * Panther's file moves its forearm, and a moved seat drops these poses. */
const AS_FITTED = join(__dirname, 'no-points-files');

function panther() {
  return readBodyRecipes().find((recipe) => recipe.body.id === body)!;
}

function frames(recipe: IMountRecipe, section = sections[alternate]) {
  const [table] = buildPreparedHardpointTables(
    [recipe],
    { [body]: { ...sections, [alternate]: section } },
    { [body]: cuts },
    AS_FITTED,
  );
  const layouts = table.hardpoints.find(
    (hp) => hp.id === saddle,
  )!.weaponLayouts;
  const lasers = (['laser.er.s3', 'laser.s3'] as const).flatMap((style) => {
    const pose = weaponLayout(layouts, [style])?.slots[0].frame;
    return pose ? [[style, pose] as const] : [];
  });
  return lasers.length ? Object.fromEntries(lasers) : undefined;
}

describe('reviewed weapon poses on a primary saddle', () => {
  it('adds the two reviewed alternate laser poses only to the Panther primary forearm', () => {
    const tables = buildPreparedHardpointTables(
      readBodyRecipes(),
      readSeatSections(),
      readBodyCuts(),
      AS_FITTED,
    );
    const affected = tables.flatMap((t) =>
      t.hardpoints
        .filter((hp) =>
          hp.weaponLayouts?.some(
            (layout) =>
              layout.slots.length === 1 &&
              ['laser.er.s3', 'laser.s3'].includes(layout.slots[0].style),
          ),
        )
        .map((hp) => [
          t.chassisId,
          hp.id,
          hp.role ?? SeatRole.PRIMARY,
          hp
            .weaponLayouts!.filter((p) => p.slots.length === 1)
            .map((p) => p.slots[0].style)
            .filter((s) => ['laser.er.s3', 'laser.s3'].includes(s))
            .sort(),
        ]),
    );
    expect(affected).toEqual([
      [body, saddle, SeatRole.PRIMARY, ['laser.er.s3', 'laser.s3']],
    ]);
  });

  it('keeps every pose of a seat that stays and drops those for one gun on a moved seat', () => {
    const build = (points?: string) =>
      buildPreparedHardpointTables(
        readBodyRecipes(),
        readSeatSections(),
        readBodyCuts(),
        points,
      ).flatMap((t) => t.hardpoints.map((hp) => ({ at: t.chassisId, hp })));
    const released = build();
    let kept = 0;
    const dropped: string[] = [];
    for (const { at, hp } of build(AS_FITTED)) {
      if (!hp.weaponLayouts) continue;
      const now = released.find((r) => r.at === at && r.hp.id === hp.id)!.hp;
      const stays = now.moved
        ? hp.weaponLayouts.filter((l) => l.slots.length > 1)
        : hp.weaponLayouts;
      const origin = readPointsFile(at)?.splitPairs?.[hp.id];
      if (origin) {
        expect(now.weaponLayouts).toHaveLength(stays.length);
        for (const layout of stays) {
          if (layout.slots.length === 1) {
            expect(now.weaponLayouts).toContainEqual(layout);
            continue;
          }
          const styles = layout.slots.map((s) => s.style);
          expect(weaponLayout(now.weaponLayouts, styles)).toBeUndefined();
          expect(
            weaponLayout(now.weaponLayouts, [styles[0]])?.slots[0].frame.origin,
          ).toEqual(origin);
        }
      } else expect(now.weaponLayouts ?? []).toEqual(stays);
      kept += stays.length;
      if (stays.length < hp.weaponLayouts.length)
        dropped.push(at + ' ' + hp.id);
    }
    expect(kept).toBeGreaterThan(0);
    expect(dropped).toEqual([body + ' ' + saddle, 'wasp-wsp-1l left-chest']);
  });

  it.each([
    ['pnt-8z', 'laser.s3'],
    ['pnt-12a', 'laser.er.s3'],
  ] as const)(
    'recovers the actual reviewed %s gun in body space',
    (id, style) => {
      const recipe = panther();
      const primary = recipe.seats.find((s) => s.id === saddle)!;
      const turned = recipe.seats.find((s) => s.id === alternate)!;
      const arm = recipe.assemblies
        .find((a) => a.id === id)!
        .occupants.find((o) => o.seat === alternate)!;
      const child = recipe.carriers.find((c) => c.id === arm.carrier)!
        .seats![0];
      const relative = frames(recipe)?.[style];
      expect(relative).toBeDefined();
      const actual = composeFrames(primary.rest, relative!);
      const center = applyFrame(turned.rest, child.offset);
      for (let i = 0; i < 3; i++) {
        expect(actual.origin[i]).toBeCloseTo(center[i], 10);
        expect(actual.up[i]).toBeCloseTo(turned.rest.up[i], 10);
        expect(actual.forward[i]).toBeCloseTo(turned.rest.forward[i], 10);
      }
      expect(actual.scale).toBeCloseTo(turned.rest.scale * child.factor, 10);
    },
  );

  it('uses the primary coordinate system even when its roll and scale differ', () => {
    const recipe = panther();
    const primary = recipe.seats.find((s) => s.id === saddle)!;
    primary.rest.up = [-1, 0, 0];
    primary.rest.scale *= 2;
    // Keep only reviews whose mounted geometry this synthetic change leaves intact.
    recipe.approvals = recipe.approvals.filter((p) => p.assembly === 'pnt-8z');
    const frame = frames(recipe)?.['laser.s3'];
    expect(frame?.scale).toBeCloseTo(0.5);
    expect(frame?.up[2]).toBeCloseTo(-1);
    expect(frame?.origin[2]).toBeCloseTo(0.23);
  });

  it('ignores unreviewed assemblies and unrelated contacts', () => {
    const recipe = panther();
    recipe.approvals = recipe.approvals.filter((p) => p.assembly !== 'pnt-8z');
    expect(Object.keys(frames(recipe) ?? {})).toEqual(['laser.er.s3']);
    expect(frames(recipe, 'right-upper-arm')).toBeUndefined();
  });

  it.each([
    ['location', { location: 'Left Arm' }],
    ['support', { support: 7 }],
    ['facing', { facing: MountFacing.Rear }],
  ] as const)(
    'rejects an alternate with a different %s',
    (_, change: Partial<ISeat>) => {
      const recipe = panther();
      Object.assign(recipe.seats.find((s) => s.id === alternate)!, change);
      expect(frames(recipe)).toBeUndefined();
    },
  );

  it('ignores a displaced saddle even when the source shell matches', () => {
    const recipe = panther();
    recipe.seats.find((s) => s.id === saddle)!.rest.origin[1] += 1;
    expect(frames(recipe)).toBeUndefined();
  });

  it('never promotes part of a shared bracket to a single weapon pose', () => {
    const recipe = panther();
    const assembly = recipe.assemblies.find((a) => a.id === 'pnt-12a')!;
    const paired = assembly.occupants.find((o) => o.children?.length === 2)!;
    assembly.occupants = [{ ...paired, seat: alternate }];
    recipe.approvals.find((p) => p.assembly === assembly.id)!.placements =
      placementDigest(resolvePlacements(recipe, assembly));
    expect(Object.keys(frames(recipe) ?? {})).toEqual(['laser.s3']);
  });

  it('omits a style with conflicting reviewed carrier offsets', () => {
    const recipe = panther();
    const first = recipe.assemblies.find((a) => a.id === 'pnt-8z')!;
    const other = recipe.assemblies.find((a) => a.id === 'pnt-12a')!;
    const arm = first.occupants[0];
    const changed = {
      ...first,
      occupants: [{ ...arm, children: other.occupants[0].children }],
    };
    recipe.assemblies = recipe.assemblies.map((a) =>
      a === first ? changed : a,
    );
    recipe.approvals.find((p) => p.assembly === first.id)!.placements =
      placementDigest(resolvePlacements(recipe, changed));
    expect(frames(recipe)).toBeUndefined();
  });
});
