/**
 * Reassemble an independent, labelled CN11-OD stock print. Its six shell
 * witnesses and cuts never belong to the OE gallery carrier or a custom fit.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { isDeepStrictEqual } from 'node:util';

import type { IGunSizing } from '@/components/gameplay/miniatureAssets/weaponSize';

import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { loadoutSizing } from '@/components/gameplay/miniatureAssets/loadoutSizing';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import {
  merge,
  surfaceDigest,
} from '@/components/gameplay/miniatureAssets/surfaces';
import { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  ChassisSource,
  hardpointTableErrors,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { IHeldTool, IHeldToolInput } from './heldTool';
import type { GalleryTable } from './refine';
import type { rosterStatus } from './rosters';

import { galleryCutPlan } from './cuts';
import { donorGaps, type IFittingGate } from './fittingIssues';
import { attachTools, heldAssembly } from './heldAssembly';
import { shieldArms } from './shieldArms';
import { enclosedHatchet, fittedShield } from './shieldGrip';
import { shieldWeapons } from './shieldWeapons';
import { candidateLibrary, type IArtistStock } from './stockPieces';
import { galleryBounds, StripEdits, stripMesh } from './stripMesh';
import { shellWitness, span } from './stripShellGeometry';
import { tableSized } from './tableSized';
import { continuousToolClearance } from './toolClearance';
import { createGalleryVerifier } from './verify';
import { indices } from './verifyClearance';

type Weapons = ReturnType<typeof rosterStatus>['weapons'];
type Ranged = NonNullable<ReturnType<typeof shieldWeapons>>;
type Mesh = IHeldToolInput['studio'];
type Shell = Parameters<typeof shellWitness>[0];
interface INative {
  readonly body: Mesh;
  readonly height: number;
  readonly guns: readonly (Ranged['guns'][number] & {
    readonly surfaces: Mesh;
    readonly continuousGap: number;
  })[];
  readonly casting: Ranged['casting'];
  readonly axe: Shell;
  readonly guard: Shell;
  readonly shaft: Mesh;
  readonly plate: Mesh;
  readonly grip: NonNullable<ReturnType<typeof enclosedHatchet>>;
  readonly adjusted: NonNullable<ReturnType<typeof fittedShield>>;
  readonly armCuts: NonNullable<ReturnType<typeof shieldArms>>['cuts'];
}

export function shieldParts(
  raw: Mesh,
  high?: Ranged['casting'],
): INative | undefined {
  const { height } = galleryBounds(raw);
  const original = stripMesh(raw, G.Upper);
  const ranged = shieldWeapons(original, height, high);
  if (!ranged) return;
  const axes = original.shells.filter(
    (s) => s.lo[0] > 0.15 * height && span(s, 2) > 0.4 * height,
  );
  const guards = original.shells.filter(
    (s) =>
      s.hi[0] < 0 &&
      s.lo[1] > 0 &&
      span(s, 2) > 0.35 * height &&
      span(s, 0) > 0.25 * height,
  );
  if (axes.length !== 1 || guards.length !== 1) return;
  const [axe] = axes,
    [guard] = guards;
  const combined = new StripEdits(original);
  const pieces: Mesh[] = [];
  for (const id of [...ranged.guns.map((g) => g.shell), axe.id, guard.id]) {
    const { triangles } = original.shells[id];
    const single = new StripEdits(original);
    if (!single.remove(triangles) || !combined.remove(triangles)) return;
    pieces.push(single.removed(raw));
  }
  const body = combined.apply(raw);
  if (indices(body) + indices(pieces.flat()) !== indices(raw)) return;
  const guns = ranged.guns.map((g, i) => ({
    ...g,
    surfaces: pieces[i],
    continuousGap: continuousToolClearance(body, pieces[i]),
  }));
  if (guns.some((g) => !(g.continuousGap > 0))) return;
  const mesh = stripMesh(body, G.Upper);
  const arms = shieldArms(body, mesh, height);
  if (!arms) return;
  const grip = enclosedHatchet(mesh, arms.right, pieces[4], original, axe.id);
  const adjusted = fittedShield(mesh, arms.left, body, pieces[5]);
  if (!grip || !adjusted) return;
  return {
    body,
    height,
    guns,
    casting: ranged.casting,
    axe,
    guard,
    shaft: pieces[4],
    plate: pieces[5],
    grip,
    adjusted,
    armCuts: arms.cuts,
  };
}

/** The artist's guns at the size of the weapon table, as every gun is drawn. */
const sizedGuns = (
  { guns }: INative,
  weapons: Weapons,
  level: MountLevel,
  sizing: IGunSizing,
) => {
  const sizingAt = loadoutSizing(
    guns.map((g, i) => [g.seat, [weapons[i].style]]),
    sizing,
  );
  return guns.map((g, i) =>
    tableSized(g, g.seat, weapons[i].style, level, sizingAt(g.seat)),
  );
};

export function shieldLevel(
  input: IHeldToolInput,
  level: MountLevel,
  raw: INative,
  weapons: Weapons,
  axeId: string,
  shieldId: string,
  tonnage: number,
  gate: IFittingGate,
):
  | {
      readonly hatchet: IHeldTool;
      readonly proof: ReturnType<typeof nativeProof>;
    }
  | undefined {
  const { geometry, asset, roster } = input;
  const { body, guns, axe, shaft, grip, adjusted, armCuts } = raw;
  if (armCuts.some((c) => !geometry.sections.includes(c.section))) return;
  const rest = galleryCutPlan(body, geometry).refined.filter(
    (c) => !armCuts.some((part) => c.section === part.section),
  );
  const sectionCuts = [...rest, ...armCuts];
  const modelId = asset.id;
  const hatchet: IHeldTool = {
    modelId,
    level,
    instanceId: axeId,
    owner: S.RIGHT_HAND,
    location: L.RIGHT_ARM,
    equipmentId: 'hatchet',
    shell: axe.id,
    sourceHash: asset.sourceHash,
    inputHash: asset[level].sha256,
    body,
    tool: shaft,
    grip: grip.grip,
  };
  const shield = {
    modelId,
    level,
    instanceId: shieldId,
    owner: S.LEFT_HAND,
    tool: adjusted.tool,
  } as const;
  const table: GalleryTable = {
    version: 1,
    source: ChassisSource.GALLERY_CANDIDATE,
    chassisId: modelId,
    configuration: geometry.configuration,
    sections: geometry.sections,
    joints: [],
    hardpoints: guns.map((g) => g.seat),
    sectionCuts,
  };
  if (hardpointTableErrors(table).length) return;
  const tools = [hatchet, shield].map((t) => heldAssembly(t, table, body));
  if (tools.some((t) => !(t.continuousGap > 0))) return;
  const sizing = { tonnage, chassisId: modelId };
  const sized = sizedGuns(raw, weapons, level, sizing);
  const entries = guns.map((_, i) => ({
    key: weapons[i].instanceId,
    surfaces: sized[i].surfaces,
  }));
  const library = candidateLibrary({ bodyId: modelId, level }, body, entries);
  const resolve: IArtistStock['hardware'] = (seat, styles, at, sizing) => {
    const i = guns.findIndex((g) => g.seat === seat);
    if (
      i < 0 ||
      at !== level ||
      styles.length !== 1 ||
      styles[0] !== weapons[i].style
    )
      return seatHardware(seat, styles, at, sizing);
    const mesh = library.pieces.get(entries[i].key)!;
    return { supports: [], weapons: [[...mesh]], mouths: sized[i].mouths };
  };
  const verify = createGalleryVerifier(
    body,
    table,
    level,
    tonnage,
    resolve,
    tools,
  );
  const { loadout } = roster;
  // The donor's print takes over the whole body, so its own guns without
  // the hands are the plain build here.
  const plain = createGalleryVerifier(body, table, level, tonnage, resolve);
  if (
    !gate.allows(
      level,
      verify.checkLoadout(loadout),
      [axeId, shieldId],
      donorGaps(plain.checkLoadout(loadout)),
    ) ||
    verify.checkLoadout([]).length ||
    verify.checkSections().length
  )
    return;
  const base = {
    assetId: modelId,
    bodySurfaces: body,
    table,
    level,
    loadout,
    tonnage,
  };
  const empty = assembleCustomMount({ ...base, loadout: [] }, resolve);
  if (empty.placements.length || indices(empty.surfaces) !== indices(body))
    return;
  const stock = assembleCustomMount(base, resolve);
  const proof = nativeProof(
    raw,
    sized,
    table,
    weapons,
    axeId,
    shieldId,
    asset[level].sha256,
  );
  if (
    proof.losses.length !== 10 ||
    !isDeepStrictEqual(
      stock.placements,
      proof.guns.map((g) => g.placement),
    ) ||
    surfaceDigest(attachTools(stock.surfaces, tools)) !== proof.stockHash
  )
    return;
  for (const loss of proof.losses) {
    const omittedSections = sectionSubtree(
      loss.section,
      geometry.configuration,
    );
    const damaged = assembleCustomMount({ ...base, omittedSections }, resolve);
    if (
      !isDeepStrictEqual(
        damaged.placements,
        stock.placements.filter((p) => !omittedSections.includes(p.section)),
      ) ||
      surfaceDigest(attachTools(damaged.surfaces, tools, omittedSections)) !==
        loss.stockHash
    )
      return;
  }
  return { hatchet, proof };
}

/** Expected surfaces, computed from the six isolated parts without using
 * the assembly resolver or its selected placements. */
function nativeProof(
  raw: INative,
  sized: ReturnType<typeof sizedGuns>,
  table: GalleryTable,
  weapons: Weapons,
  axeId: string,
  shieldId: string,
  inputHash: string,
) {
  const { body, guns, axe, guard, shaft, plate, grip, adjusted } = raw;
  const gear = [
    ...guns.map((g, i) => ({
      key: weapons[i].instanceId,
      surfaces: sized[i].surfaces,
      owner: g.seat.section,
    })),
    { key: axeId, surfaces: shaft, owner: S.RIGHT_HAND },
    { key: shieldId, surfaces: adjusted.tool, owner: S.LEFT_HAND },
  ];
  const cuts = table.sectionCuts ?? [];
  const roots = new Set(cuts.map((c) => c.section));
  const losses = [];
  for (const section of roots) {
    const omitted = sectionSubtree(section, table.configuration);
    if (!omitted.includes(S.LEFT_HAND) && !omitted.includes(S.RIGHT_HAND))
      continue;
    const remaining = segmentBodySurfaces(body, omitted, cuts).surfaces;
    const kept = gear.filter((p) => !omitted.includes(p.owner));
    const stockHash = surfaceDigest(
      merge([...remaining, ...kept.flatMap((t) => t.surfaces)]),
    );
    losses.push({ section, stockHash, kept: kept.map((t) => t.key) });
  }
  return {
    inputHash,
    bodyHash: surfaceDigest(body),
    stockHash: surfaceDigest(
      merge([...body, ...gear.flatMap((g) => g.surfaces)]),
    ),
    table,
    guns: guns.map(({ surfaces, seat, ...g }, i) => ({
      ...g,
      placement: {
        instanceId: weapons[i].instanceId,
        hardpointId: seat.id,
        section: seat.section,
        style: weapons[i].style,
      },
      surfaceHash: surfaceDigest(surfaces),
    })),
    hatchet: {
      ...grip,
      instanceId: axeId,
      owner: S.RIGHT_HAND,
      witness: shellWitness(axe),
      surfaceHash: surfaceDigest(shaft),
      continuousGap: continuousToolClearance(body, shaft),
    },
    shield: {
      instanceId: shieldId,
      owner: S.LEFT_HAND,
      grip: adjusted.grip,
      contacts: adjusted.contacts,
      adjustment: adjusted.adjustment,
      sourceToFit: adjusted.sourceToFit,
      witness: shellWitness(guard),
      originalHash: surfaceDigest(plate),
      surfaceHash: surfaceDigest(adjusted.tool),
      continuousGap: continuousToolClearance(body, adjusted.tool),
    },
    losses,
  };
}

export function matchesShieldSource(
  raw: INative,
  proof: ReturnType<typeof nativeProof>,
  weapons: Weapons,
  level: MountLevel,
  tonnage: number,
): boolean {
  const { table, hatchet, shield, inputHash } = proof;
  const cuts = table.sectionCuts?.filter((c) =>
    raw.armCuts.some((a) => a.section === c.section),
  );
  if (
    table.source !== ChassisSource.GALLERY_CANDIDATE ||
    !isDeepStrictEqual(cuts, raw.armCuts) ||
    !isDeepStrictEqual(
      table.hardpoints,
      raw.guns.map((g) => g.seat),
    ) ||
    !(hatchet.continuousGap > 0 && shield.continuousGap > 0)
  )
    return false;
  return isDeepStrictEqual(
    proof,
    nativeProof(
      raw,
      sizedGuns(raw, weapons, level, { tonnage, chassisId: table.chassisId }),
      table,
      weapons,
      hatchet.instanceId,
      shield.instanceId,
      inputHash,
    ),
  );
}
