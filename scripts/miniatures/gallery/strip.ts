/**
 * Identify and remove stock hardware from a converted gallery appearance.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { IMiniatureMount } from '@/components/gameplay/miniatureWorkshop/loadout/types';

import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  parseStyle,
  type ModuleStyle,
} from '@/components/gameplay/miniatureAssets/weapons';
import {
  isLauncherStyle,
  launcherOpenings,
} from '@/components/gameplay/miniatureAssets/weapons/layout';
import { weaponModuleStyle } from '@/components/gameplay/miniatureAssets/weaponStyle';
import {
  effectiveSection,
  legChainsForConfiguration,
  SectionId,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import {
  hasRearArmor,
  isArmLocation,
  isLegLocation,
} from '@/types/construction/mechConfigHelpers';

import type { IProtrusion, ICandidate } from './stripCandidates';
import type { IStripMesh } from './stripMesh';
import type { IGalleryGeometry, IRemoval, IStripResult } from './types';

import { trimProtrusion } from '../mounts/trim';
import { isTrimError, type ITrimCut } from '../mounts/trimTypes';
import { barrelAxis, barrelSupport } from './barrelAxis';
import { chinBank } from './chinBank';
import { deepRacks } from './deepRacks';
import { diagonalTorsoLenses } from './diagonalTorsoLenses';
import { dorsalTwinStock } from './dorsalTwin';
import { launcherOutline } from './launcherOutline';
import { quadCrown } from './quadCrown';
import { quadDrums } from './quadDrums';
import { resolveAmbiguous } from './resolveAmbiguous';
import { isHelmetFin } from './retainedHeadOptic';
import { roofDrum } from './roofDrum';
import { frontArmBore } from './stripArmBore';
import { fusedArmLaser } from './stripArmLaser';
import { armEnergyPair } from './stripArmPair';
import {
  barrelShells,
  fusedHardware,
  removalShortfall,
  supported,
  twinMortar,
} from './stripCandidates';
import { centerRoofInsert, onCenterRoof } from './stripCenterRoof';
import { chinBarrel, foreheadLens, overheadPair } from './stripChin';
import { clusteredBarrels } from './stripCluster';
import { bracedCannon, nestedTubes, shroudedBarrel } from './stripComposite';
import { containedShaft } from './stripContainedShroud';
import { dorsalCannon } from './stripDorsal';
import { mirroredLiner, tripleLiner } from './stripJacket';
import { laserCluster } from './stripLaserCluster';
import { launcherPlate } from './stripLaunchers';
import { galleryBounds, galleryEyes, stripMesh, StripEdits } from './stripMesh';
import { pairedArmLenses } from './stripPairedLenses';
import { quadTorsoBarrels, turretContact } from './stripQuadBarrels';
import { stripQuadCannon } from './stripQuadCannon';
import { barrelRails } from './stripRails';
import { shellWitness } from './stripShellGeometry';
import { handTalon } from './stripTalon';
import { sleevedTorsoLens, torsoLenses } from './stripTorsoLenses';
import { twinCannons } from './stripTwinCannons';
import { stripWaistBarrel } from './stripWaistBarrel';
import { stripWaistTips } from './stripWaistTips';
import { recessedLauncher } from './stripWells';
import { backingWells } from './stripWellsBacking';
import { splitKnuckle } from './stripWrist';
import { twinMortarFrame } from './twinMortar';
import { twinSleeves } from './twinSleeves';
import { wristSleeves } from './wristSleeves';

interface ITarget {
  readonly location: L;
  readonly rear: boolean;
  readonly group: G;
  readonly openings: number;
  readonly mortar: boolean;
  readonly stockStyle?: ModuleStyle;
  readonly laser: boolean;
  readonly gauss: boolean;
  readonly heavyGauss: boolean;
  readonly hyperGauss: boolean;
  count: number;
}

type Footprint = Pick<IProtrusion, 'lo' | 'hi'>;

interface IUnresolved {
  readonly target: ITarget;
  readonly accepts: (piece: Footprint) => boolean;
  readonly warning: number;
  readonly inspectWells: boolean;
  readonly uniqueCenterRack?: boolean;
  readonly inspectLenses?: boolean;
}

/** A two-tube launcher cannot own a complete larger bank above the
 * cockpit. Keep every other conflicting claim, including a second weapon
 * on this facing or another target with the same tube count. */
function smallerLauncher(
  target: ITarget,
  active: readonly ITarget[],
): ITarget | undefined {
  if (
    target.group !== G.Upper ||
    target.rear ||
    target.openings < 6 ||
    (target.location !== L.LEFT_TORSO && target.location !== L.RIGHT_TORSO)
  )
    return;
  const others = active.filter(
    (t) =>
      t !== target &&
      !t.rear &&
      (t.location === target.location || t.openings === target.openings),
  );
  const [other] = others;
  if (
    others.length === 1 &&
    other.count === 1 &&
    other.openings === 2 &&
    !other.mortar
  )
    return other;
}

function targetsFor(
  geometry: IGalleryGeometry,
  headGroup: G,
  loadout: readonly IMiniatureMount[],
  warnings: string[],
): ITarget[] {
  const targets: ITarget[] = [];
  for (const mount of loadout) {
    const style = weaponModuleStyle(mount);
    if (!style) continue;
    const { location } = mount;
    const section = location && effectiveSection(undefined, location);
    if (!location || !section || !geometry.sections.includes(section)) {
      warnings.push('strip-unknown-location:' + mount.instanceId);
      continue;
    }
    const group =
      location === L.HEAD
        ? headGroup
        : geometry.rigid || isLegLocation(location)
          ? G.Lower
          : G.Upper;
    const rear = mount.isRearMounted === true;
    const openings = isLauncherStyle(style) ? launcherOpenings(style) : 0;
    const target = targets.find(
      (t) =>
        t.location === location && t.rear === rear && t.openings === openings,
    );
    if (target) target.count++;
    else {
      const { family, variant } = parseStyle(style);
      targets.push({
        location,
        rear,
        group,
        openings,
        mortar: variant === 'mortar',
        stockStyle:
          variant === 'mortar' || family === 'autocannon' ? style : undefined,
        laser: family === 'laser',
        gauss: family === 'gauss',
        hyperGauss: family === 'gauss' && variant === 'hyper',
        heavyGauss:
          family === 'gauss' &&
          (variant === 'heavy' || variant === 'improved-heavy'),
        count: 1,
      });
    }
  }
  return targets;
}

/** Broad anatomical search windows only. The actual ownership comes from the
 * stock mount's declared location, facing and the support behind the muzzle. */
function inRegion(
  piece: Footprint,
  location: L,
  geometry: IGalleryGeometry,
  height: number,
  floor: number,
  span: number,
  eye: ReturnType<typeof groupBounds>,
  shoulderRack: boolean,
  centerOccupied: boolean,
): boolean {
  const { lo, hi } = piece;
  const x = (hi[0] + lo[0]) / 2,
    z = (((hi[2] + lo[2]) / 2 - floor) * 100) / height;
  const [cx, , cz, cw, ch] = geometry.cockpit;
  if (location === L.HEAD && eye.has) {
    // Nose-mounted guns can be below a high turret's waist. Keep the
    // measured glass clear, including when the recipe paints a broad mask.
    return (
      Math.abs((x * 100) / height - cx) < cw + 3 &&
      Math.abs(z - cz) < 10 &&
      (hi[2] < eye.lo[2] ||
        lo[2] > eye.hi[2] ||
        hi[0] < eye.lo[0] ||
        lo[0] > eye.hi[0])
    );
  }
  if (
    lo[2] < floor + height * 0.16 ||
    (Math.abs((x * 100) / height - cx) <= cw &&
      Math.abs(z - cz) <= Math.abs(ch) + 1)
  )
    return false;
  const section = effectiveSection(undefined, location)!;
  if (
    (section.includes('left-') && x >= 0) ||
    (section.includes('right-') && x <= 0)
  )
    return false;
  const radius = Math.abs(x) / span;
  if (isLegLocation(location)) {
    if (z > geometry.waist - 4) return false;
    if (
      (section.startsWith('front-') && lo[1] < 0) ||
      (section.startsWith('rear-') && hi[1] > 0)
    )
      return false;
    return location === L.CENTER_LEG ? radius < 0.1 : radius > 0.04;
  }
  if (isArmLocation(location))
    return radius >= 0.28 && z >= geometry.waist - 18 && z < 97;
  if (z < geometry.waist) return false;
  if (location === L.HEAD)
    return Math.abs((x * 100) / height - cx) < cw + 3 && Math.abs(z - cz) < 10;
  const middle = Math.min(0.145 * span, height * 0.09);
  if (location === L.CENTER_TORSO) return Math.abs(x) <= middle && z < cz + 4;
  // A tilted torso can put the center of the collar just over the
  // nominal boundary. Its outer edge still needs to reach the side,
  // and a center weapon has first claim on the whole central region.
  const overlap = centerOccupied
    ? 0
    : Math.min(middle / 4, (hi[0] - lo[0]) / 2);
  const edge = shoulderRack && z > cz ? 0.35 : 0.28;
  return (
    Math.abs(x) > middle - overlap &&
    (!geometry.sections.includes(SectionId.LEFT_UPPER_ARM) || radius < edge)
  );
}

export function removeCandidate(
  mesh: IStripMesh,
  edits: StripEdits,
  target: Pick<
    ITarget,
    'location' | 'rear' | 'openings' | 'mortar' | 'stockStyle' | 'count'
  >,
  candidate: ICandidate & Pick<IRemoval, 'supportAxis'>,
  height: number,
): IRemoval | undefined {
  const { location, rear } = target;
  const { kind, center, width, height: h, shell, lo, hi } = candidate;
  const twin =
    candidate.twin && target.mortar
      ? twinMortarFrame(mesh, candidate, rear ? -1 : 1)
      : undefined;
  const axis =
    target.openings || candidate.twin
      ? undefined
      : barrelAxis(mesh, candidate, rear ? -1 : 1);
  // Closed ends occur when a lower detail mesh loses its muzzle recess.
  // Record this observation separately. It can never establish a bore.
  const supportAxis =
    !target.openings && !candidate.twin && !axis
      ? (candidate.supportAxis ?? barrelSupport(mesh, candidate, rear ? -1 : 1))
      : undefined;
  const observation = {
    ...(candidate.stackedLens ? { stackedLens: true as const } : {}),
    ...(twin ? { twin } : {}),
    ...(axis ? { axis } : {}),
    ...(supportAxis ? { supportAxis } : {}),
    reach: candidate.reach,
    ...(target.openings ? { openings: target.openings } : {}),
  };
  const record = {
    location,
    rear,
    kind,
    center,
    width,
    height: h,
  };
  if (kind === 'shell') {
    const triangles = [
      ...mesh.shells[shell].triangles,
      ...(target.openings ? [] : nestedTubes(mesh, candidate, rear ? -1 : 1)),
      ...(axis ? barrelRails(mesh, candidate, axis) : []),
    ];
    const face = target.openings
      ? launcherOutline(mesh, shell, rear ? -1 : 1, target.openings)
      : undefined;
    const backing = face?.wells
      ? backingWells(mesh, candidate, face)
      : undefined;
    if (backing === null) return;
    if (backing) {
      if (
        !edits.closeWells(
          [...triangles, ...backing.removed],
          backing.patch,
          backing.support,
        )
      )
        return;
    } else if (!edits.remove(triangles)) return;
    return {
      ...record,
      ...observation,
      ...dorsalTwinStock(mesh, target, axis, triangles),
      ...(face ? { face } : {}),
      removedTriangles: triangles.length + (backing?.removed.length ?? 0),
      capTriangles: (backing?.patch.indices.length ?? 0) / 3,
    };
  }
  const pad = height * 0.0001;
  const trim: ITrimCut = {
    shell,
    plane: { point: center, normal: [0, rear ? -1 : 1, 0] },
    box: {
      lo: [lo[0] - pad, lo[1] - pad, lo[2] - pad],
      hi: [hi[0] + pad, hi[1] + pad, hi[2] + pad],
    },
  };
  const result = trimProtrusion(mesh, trim);
  if (
    !result.caps.length ||
    result.pieces.filter((p) => p.removed).length !==
      (candidate.twin ? 2 : 1) ||
    (candidate.twin && result.caps.length !== 2)
  )
    return;
  const core =
    !target.openings &&
    !candidate.twin &&
    target.count === 1 &&
    isArmLocation(location)
      ? shroudedBarrel(mesh, candidate, rear ? -1 : 1, height, result)
      : undefined;
  if (core === null) return;
  const { stockStyle } = target;
  const inserts =
    !core &&
    !axis &&
    !supportAxis &&
    !rear &&
    !target.openings &&
    !candidate.twin &&
    target.count === 1 &&
    isArmLocation(location) &&
    stockStyle &&
    parseStyle(stockStyle).family === 'autocannon'
      ? containedShaft(mesh, candidate, shell, result)
      : undefined;
  if (inserts === null) return;
  const extras = core?.triangles ?? inserts?.flatMap((s) => s.triangles);
  const cut = extras
    ? { ...result, removed: [...result.removed, ...extras] }
    : result;
  if (!edits.trim(cut)) return;
  return {
    ...record,
    // The shroud's mouth cannot establish its inner barrel's axis.
    ...(core ? { reach: core.reach, ...core.bore } : observation),
    ...(stockStyle && (twin || inserts)
      ? {
          stockPiece: {
            style: stockStyle,
            cut: trim,
            ...(inserts
              ? {
                  shroud: {
                    carrier: shellWitness(mesh.shells[shell]),
                    inserts: inserts.map(shellWitness),
                  },
                }
              : {}),
          },
        }
      : {}),
    removedTriangles: cut.removed.length + cut.clipped.length,
    capTriangles: result.capTriangles,
  };
}

export function stripGalleryWeapons(
  surfaces: readonly IMiniatureSurface[],
  geometry: IGalleryGeometry,
  loadout: readonly IMiniatureMount[],
): IStripResult {
  const removals: IRemoval[] = [],
    warnings: string[] = [];
  const { eye, headGroup } = galleryEyes(
    surfaces,
    geometry.rigid ? G.Lower : G.Upper,
  );
  const targets = targetsFor(geometry, headGroup, loadout, warnings);
  if (!targets.length)
    return { surfaces, removals, warnings: [...warnings, 'strip-no-roster'] };
  const { lower, upper, floor, height } = galleryBounds(surfaces);
  if (!Number.isFinite(height) || height <= 0)
    return { surfaces, removals, warnings: [...warnings, 'strip-empty-mesh'] };
  let output = surfaces;
  for (const group of [G.Upper, G.Lower]) {
    const active = targets.filter((t) => t.group === group);
    if (!active.length) continue;
    const mesh = stripMesh(output, group),
      edits = new StripEdits(mesh);
    const bounds = group === G.Lower ? lower : upper;
    const span = Math.max(height * 0.35, bounds.hi[0] - bounds.lo[0]);
    const separate = mesh.shells
      .filter((s) => !s.triangles.some((t) => mesh.protectedFaces.has(t)))
      .map(
        ({ id, lo, hi }): IProtrusion => ({ kind: 'shell', shell: id, lo, hi }),
      );
    const fused = new Map<number, IProtrusion[]>();
    const barrels = new Map<number, IProtrusion[]>();
    const unresolved: IUnresolved[] = [];
    let lenses: IRemoval[] = [];
    if (
      group === G.Upper &&
      active.filter((t) => t.laser && !t.rear && t.count === 1).length === 3
    ) {
      const front = barrelShells(mesh, separate, 1, height);
      barrels.set(1, front);
      lenses = laserCluster(
        mesh,
        edits,
        front,
        height,
        loadout,
        (p, location) =>
          inRegion(
            p,
            location,
            geometry,
            height,
            floor,
            span,
            eye,
            false,
            true,
          ),
      );
      removals.push(...lenses);
    }
    for (const target of active) {
      const { location, rear, count, openings } = target,
        sign = rear ? -1 : 1;
      if (!rear && !openings && lenses.some((r) => r.location === location))
        continue;
      const label = location + ':' + (rear ? 'rear' : 'front');
      const shoulderRack =
        openings > 0 &&
        !active.some(
          (t) =>
            t.rear === rear &&
            t.openings === openings &&
            isArmLocation(t.location),
        );
      const candidates: ICandidate[] = [];
      const centerOccupied = active.some(
        (t) => t.rear === rear && t.location === L.CENTER_TORSO,
      );
      const accepts = (piece: Footprint) =>
        inRegion(
          piece,
          location,
          geometry,
          height,
          floor,
          span,
          eye,
          shoulderRack,
          centerOccupied,
        );
      const centerRoof =
        location === L.CENTER_TORSO &&
        group === G.Upper &&
        !rear &&
        count === 1 &&
        openings >= 4 &&
        !targets.some(
          (t) =>
            t !== target &&
            !t.rear &&
            (t.location === L.HEAD ||
              t.location === location ||
              t.openings === openings),
        );
      const collect = (pieces: readonly IProtrusion[]) => {
        for (const piece of pieces) {
          const outside = !accepts(piece);
          if (outside && (!centerRoof || !onCenterRoof(piece, eye))) continue;
          if (piece.kind === 'trim') {
            if ((piece.openings ?? 0) !== openings) continue;
          } else if (
            openings &&
            !launcherPlate(mesh, piece, sign, height, openings, () =>
              launcherOutline(mesh, piece.shell, sign, openings),
            )
          )
            continue;
          const fit = supported(mesh, piece, sign, height, openings > 0);
          if (
            fit &&
            !openings &&
            !rear &&
            (splitKnuckle(output, geometry, mesh, fit, location, lower.hi[2]) ||
              handTalon(mesh, geometry, fit, location))
          )
            continue;
          if (fit && (!outside || centerRoofInsert(mesh, fit, openings)))
            candidates.push(fit);
        }
      };
      if (!openings && !barrels.has(sign))
        barrels.set(sign, barrelShells(mesh, separate, sign, height));
      collect(openings ? separate : barrels.get(sign)!);
      if (!openings && count === 1 && candidates.length > 1) {
        const chosen = resolveAmbiguous(mesh, candidates, location, sign);
        if (chosen) candidates.splice(0, candidates.length, chosen);
      }
      // A full set of separate parts can still compete with a barrel on
      // another shell. A trim of an already selected shell is the same part.
      const singleHag =
        target.hyperGauss &&
        count === 1 &&
        !openings &&
        (location === L.LEFT_TORSO || location === L.RIGHT_TORSO);
      if (candidates.length <= count || singleHag) {
        const whole = new Set(candidates.map((c) => c.shell));
        if (!fused.has(sign)) {
          const racks = new Set(
            active
              .filter((t) => t.rear === rear && t.openings >= 4)
              .map((t) => t.openings),
          );
          fused.set(sign, fusedHardware(mesh, sign, height, racks));
        }
        collect(fused.get(sign)!.filter((p) => !whole.has(p.shell)));
      }
      if (singleHag && candidates.length > 1) {
        const liner = tripleLiner(
          mesh,
          candidates,
          barrels.get(sign)!.filter(accepts),
          sign,
          height,
        );
        if (liner) candidates.splice(0, candidates.length, liner);
      }
      if (
        location === L.CENTER_TORSO &&
        !rear &&
        !openings &&
        count === 2 &&
        candidates.length === 2 &&
        active.some(
          (t) =>
            t.location === L.HEAD && !t.rear && !t.openings && t.count === 1,
        )
      ) {
        const pair = overheadPair(
          mesh,
          eye,
          height,
          candidates,
          barrels.get(sign)!,
          loadout,
        );
        if (pair) candidates.splice(0, candidates.length, ...pair);
      }
      if (
        group === G.Upper &&
        !rear &&
        count === 1 &&
        target.laser &&
        !candidates.length &&
        (location === L.LEFT_TORSO || location === L.RIGHT_TORSO)
      ) {
        const lens = sleevedTorsoLens(
          mesh,
          barrels.get(sign)!.filter(accepts),
          height,
        );
        if (lens) candidates.push(lens);
      }
      if (
        location === L.HEAD &&
        !rear &&
        count === 1 &&
        !openings &&
        !candidates.length &&
        !targets.some((t) => !t.rear && t.location === L.CENTER_TORSO)
      ) {
        const chin = chinBarrel(mesh, eye, height);
        if (chin) candidates.push(chin);
      }
      if (
        location === L.HEAD &&
        !rear &&
        count === 1 &&
        !openings &&
        candidates.length === 1 &&
        centerOccupied
      ) {
        const lens = foreheadLens(
          mesh,
          eye,
          height,
          candidates[0],
          barrels.get(sign)!.filter(accepts),
          removals,
        );
        if (lens) candidates[0] = lens;
      }
      if (
        location === L.HEAD &&
        !rear &&
        count === 1 &&
        !openings &&
        candidates.length === 1 &&
        isHelmetFin(mesh, eye, height, candidates[0], loadout)
      )
        candidates.length = 0;
      if (target.mortar && count === 1 && candidates.length === 2) {
        const joint = twinMortar(
          mesh,
          candidates[0],
          candidates[1],
          sign,
          height,
        );
        if (joint) candidates.splice(0, 2, joint);
      }
      if (
        group === G.Upper &&
        targets.length === 1 &&
        count === 1 &&
        !rear &&
        !openings &&
        !candidates.length
      ) {
        const roof = dorsalCannon(
          mesh,
          eye,
          height,
          location,
          barrels.get(sign)!,
          fused.get(sign)!,
        );
        if (roof) candidates.push(roof);
      }
      if (
        location === L.CENTER_TORSO &&
        !openings &&
        count === 1 &&
        candidates.length === 1
      ) {
        const side = candidates[0].center[0] < 0 ? L.LEFT_TORSO : L.RIGHT_TORSO;
        const isolated =
          target.heavyGauss &&
          !active.some((t) => t.location === side && t.rear === rear);
        const resolved = bracedCannon(
          mesh,
          candidates[0],
          sign,
          height,
          isolated,
        );
        if (!resolved) {
          warnings.push('strip-ambiguous:' + label + ':brace');
          continue;
        }
        candidates[0] = resolved;
      }
      if (isArmLocation(location) && !openings && count > 1) {
        if (!rear && group === G.Upper && count === 2) {
          const sleeves = wristSleeves(
            mesh,
            edits,
            candidates,
            barrels.get(sign)!.filter(accepts),
            height,
            loadout,
            location,
          );
          if (sleeves) {
            removals.push(...sleeves);
            continue;
          }
        }
        const beams =
          !rear && armEnergyPair(mesh, edits, candidates, loadout, location);
        if (beams) {
          removals.push(...beams);
          continue;
        }
        if (!rear && count === 2 && candidates.length === 1) {
          const pair = twinCannons(
            mesh,
            edits,
            candidates[0],
            barrels.get(sign)!,
            height,
            loadout,
            location,
            accepts,
          );
          if (pair) {
            removals.push(...pair);
            continue;
          }
        }
        const cluster = clusteredBarrels(
          mesh,
          candidates,
          barrels.get(sign)!.filter(accepts),
          count,
          sign,
          height,
        );
        if (cluster) candidates.splice(0, candidates.length, ...cluster);
        else if (!rear) {
          const lenses = pairedArmLenses(
            mesh,
            candidates,
            barrels.get(sign)!,
            height,
            loadout,
            accepts,
          );
          if (lenses) candidates.splice(0, candidates.length, ...lenses);
        }
      }
      if (
        target.gauss &&
        !openings &&
        count === 1 &&
        candidates.length === 2 &&
        (location === L.LEFT_TORSO || location === L.RIGHT_TORSO) &&
        active.some(
          (t) =>
            t.location ===
              (location === L.LEFT_TORSO ? L.RIGHT_TORSO : L.LEFT_TORSO) &&
            t.rear === rear &&
            t.count === 1 &&
            t.gauss &&
            !t.openings,
        )
      ) {
        const liner = mirroredLiner(
          mesh,
          candidates,
          barrels.get(sign)!,
          sign,
          height,
        );
        if (liner) candidates.splice(0, candidates.length, liner);
      }
      const quadTorso =
        !rear &&
        !openings &&
        hasRearArmor(location) &&
        legChainsForConfiguration(geometry.configuration).length === 4;
      if (quadTorso && candidates.length !== count) {
        const guns = quadTorsoBarrels(
          mesh,
          eye,
          height,
          location,
          count,
          separate,
          candidates,
        );
        if (guns) candidates.splice(0, candidates.length, ...guns);
        if (target.heavyGauss && count === 1 && !candidates.length) {
          const cannon = stripQuadCannon(output, mesh, edits, location, height);
          if (cannon) {
            output = cannon.surfaces;
            removals.push(cannon.removal);
            continue;
          }
        }
      }
      if (
        isArmLocation(location) &&
        !rear &&
        !openings &&
        count === 1 &&
        candidates.length !== 1
      ) {
        const lowEye =
          group === G.Upper &&
          eye.has &&
          eye.hi[2] < floor + (height * geometry.waist) / 100
            ? eye
            : undefined;
        const gun = frontArmBore(
          mesh,
          candidates,
          separate.filter(accepts),
          height,
          loadout,
          location,
          lowEye,
        );
        if (gun) candidates.splice(0, candidates.length, gun);
        else if (!candidates.length && group === G.Upper) {
          const laser = fusedArmLaser(
            mesh,
            fused.get(sign)!,
            height,
            loadout,
            location,
            accepts,
          );
          if (laser) candidates.push(laser);
        }
      }
      if (
        group === G.Upper &&
        !rear &&
        !openings &&
        target.laser &&
        count === 2 &&
        (location === L.LEFT_TORSO || location === L.RIGHT_TORSO)
      ) {
        const pair = diagonalTorsoLenses(
          mesh,
          candidates,
          height,
          location,
          loadout,
        );
        if (pair) candidates.splice(0, candidates.length, ...pair);
      }
      candidates.sort((a, b) => b.reach - a.reach || a.shell - b.shell);
      if (candidates.length > count) {
        unresolved.push({
          target,
          accepts,
          warning: warnings.length,
          inspectWells: false,
        });
        warnings.push(
          'strip-ambiguous:' + label + ':' + candidates.length + '/' + count,
        );
        continue;
      }
      let matched = 0;
      for (const candidate of candidates) {
        try {
          const removal = removeCandidate(
            mesh,
            edits,
            target,
            candidate,
            height,
          );
          if (removal) {
            removals.push(
              quadTorso && group === G.Upper
                ? turretContact(mesh, candidate, removal)
                : removal,
            );
            matched++;
          }
        } catch (error) {
          if (!isTrimError(error)) throw error;
          warnings.push('strip-' + error.failure + ':' + label);
        }
      }
      if (matched < count) {
        unresolved.push({
          target,
          accepts,
          warning: warnings.length,
          inspectWells: !candidates.length && openings >= 2 && count === 1,
          uniqueCenterRack: centerRoof,
          inspectLenses:
            !candidates.length &&
            !rear &&
            !openings &&
            (count === 3 || (count === 1 && target.laser && centerOccupied)),
        });
        warnings.push(removalShortfall(target, matched, count));
      }
    }
    if (group === G.Upper && unresolved.length === 2) {
      const [left, right] = [L.LEFT_TORSO, L.RIGHT_TORSO].map((side) =>
        unresolved.find((u) => u.target.location === side && u.inspectLenses),
      );
      if (left && right) {
        const bank = torsoLenses(
          mesh,
          edits,
          barrels.get(1)!,
          height,
          loadout,
          left.accepts,
          right.accepts,
          removals,
        );
        if (bank.length) {
          for (const n of [left.warning, right.warning].sort((a, b) => b - a))
            warnings.splice(n, 1);
          removals.push(...bank);
        }
      }
    }
    const racks = unresolved.filter(
      (u) => u.inspectWells && u.target.openings >= 4,
    );
    const pending = racks.filter(
      ({ target }) =>
        !active.some(
          (t) =>
            t !== target &&
            t.location === target.location &&
            t.rear === target.rear,
        ),
    );
    const turretDrums =
      pending.length === 2 &&
      unresolved.length === 2 &&
      pending.every((u) => u.target.openings === 4) &&
      legChainsForConfiguration(geometry.configuration).length === 4;
    // A pair of independent raised banks can share each torso with guns.
    // Only the two unambiguous launcher requests can claim these bores.
    if (
      (!pending.length || turretDrums) &&
      racks.length === 2 &&
      active.filter((t) => t.openings).length === 2
    ) {
      const [left, right] = [L.LEFT_TORSO, L.RIGHT_TORSO].map((location) =>
        racks.find((u) => u.target.location === location && !u.target.rear),
      );
      if (left && right && left.target.openings === right.target.openings) {
        const pair = turretDrums
          ? quadDrums(mesh, edits, eye, height, left.accepts, right.accepts)
          : deepRacks(
              mesh,
              edits,
              eye,
              height,
              left.target.openings,
              left.accepts,
              right.accepts,
            );
        if (pair.length) {
          for (const n of [left.warning, right.warning].sort((a, b) => b - a))
            warnings.splice(n, 1);
          removals.push(...pair);
        }
      }
    }
    // A shared torso requires a complete measured socket. The second
    // launcher remains unresolved unless its own sleeves can be verified.
    const neighbor =
      eye.has && racks.length === 1
        ? smallerLauncher(racks[0].target, active)
        : undefined;
    if (pending.length === 1 || neighbor) {
      const query = pending[0] ?? racks[0];
      const { location, rear, openings } = query.target;
      const accepts = (piece: Footprint) =>
        query.accepts(piece) &&
        (!neighbor || piece.lo[2] > eye.hi[2]) &&
        !unresolved.some(
          (u) =>
            u !== query &&
            u.target !== neighbor &&
            u.target.rear === rear &&
            u.accepts(piece),
        );
      let fit = recessedLauncher(
        mesh,
        height,
        rear ? -1 : 1,
        openings,
        accepts,
      );
      if (!fit && query.uniqueCenterRack) {
        if (openings === 6 && unresolved.length === 1)
          fit = roofDrum(mesh, height, eye);
        if (openings === 10) fit = chinBank(mesh, height, eye, accepts);
        if (
          openings === 15 &&
          unresolved.length === 3 &&
          legChainsForConfiguration(geometry.configuration).length === 4 &&
          [L.LEFT_TORSO, L.RIGHT_TORSO].every((side) =>
            unresolved.some(
              ({ target: t }) =>
                t.location === side && !t.rear && !t.openings && t.count === 2,
            ),
          )
        ) {
          const crown = quadCrown(mesh, edits, eye, height, openings, removals);
          if (crown.length) {
            for (const u of unresolved.slice().reverse())
              warnings.splice(u.warning, 1);
            removals.push(...crown);
          }
        }
      }
      if (
        fit &&
        (!neighbor || (fit.reach && fit.face?.wells?.length === openings)) &&
        (fit.trim
          ? edits.trim(fit.trim)
          : edits.closeWells(fit.removed, fit.patch, fit.support))
      ) {
        const other =
          neighbor &&
          unresolved.find((u) => u.target === neighbor && u.inspectWells);
        const pair =
          other &&
          twinSleeves(
            mesh,
            height,
            (piece) =>
              other.accepts(piece) &&
              piece.hi[2] < eye.lo[2] &&
              !unresolved.some(
                (u) =>
                  u !== other &&
                  u !== query &&
                  !u.target.rear &&
                  u.accepts(piece),
              ),
          );
        const trimmed = pair && edits.trim(pair.trim);
        // A slotted end may also be a fastener. Keep the candidate in
        // visual review even after both contacts have been measured.
        if (other && trimmed)
          warnings[other.warning] =
            'strip-review-twin-sleeves:' + location + ':front';
        warnings.splice(query.warning, 1);
        removals.push({
          kind: 'wells',
          location,
          rear,
          openings,
          center: fit.center,
          ...(fit.face ? { face: fit.face, reach: fit.reach } : {}),
          ...(fit.cappedRack ? { cappedRack: fit.cappedRack } : {}),
          width: fit.width,
          height: fit.height,
          removedTriangles:
            fit.removed.length + (fit.trim?.clipped.length ?? 0),
          capTriangles: fit.trim?.capTriangles ?? fit.patch.indices.length / 3,
        });
        if (pair && trimmed) {
          const { face, center, reach, trim } = pair;
          removals.push({
            kind: 'trim',
            location,
            rear,
            openings: 2,
            center,
            reach,
            face,
            width: face.width,
            height: face.height,
            removedTriangles: trim.removed.length + trim.clipped.length,
            capTriangles: trim.capTriangles,
          });
        }
      }
    }
    output = edits.apply(output);
    if (group === G.Upper && lower.has) {
      const tips = stripWaistTips(
        output,
        () => edits.removed(surfaces),
        removals,
        lower.hi[2],
      );
      if (tips) {
        output = tips.surfaces;
        removals.splice(0, removals.length, ...tips.removals);
      }
    }
    if (
      group === G.Upper &&
      lower.has &&
      removals.some((r) => r.kind === 'trim' && r.axis)
    ) {
      const split = stripWaistBarrel(output, edits.removed(surfaces), removals);
      if (split) {
        output = split.surfaces;
        removals.splice(0, removals.length, ...split.removals);
      }
    }
  }
  return { surfaces: output, removals, warnings };
}
