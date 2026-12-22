/**
 * Identify the matching cuff, outer guard and wrist joint. Only the
 * artist's rail and retaining pin are detachable from the donor arm.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Vector3 } from 'three';

import type { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import type { IFrame } from '@/components/gameplay/miniatureHierarchy/frames';

import { transformByFrame } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { composeFrames } from '@/components/gameplay/miniatureHierarchy/frames';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import type { IHeldTool } from './heldTool';

import { crosses, meshTree } from '../mounts/checks';
import { registerCuff, type ICuffSurface } from './cuffRegistration';
import { bladeSupports } from './retractableBlade';
import { stripMesh, StripEdits, type IStripMesh } from './stripMesh';
import {
  shellTree,
  span,
  shellWitness,
  witnessedShell,
} from './stripShellGeometry';
import { ShellContacts } from './stripSupports';

type Shell = IStripMesh['shells'][number];
type Body = IHeldTool['body'];

interface IBracket extends ICuffSurface {
  readonly supports: Body;
  readonly supportShells: readonly [number, number];
}
interface ICarrier extends ICuffSurface {
  readonly upper: Shell;
  readonly wrist: Shell;
  readonly palm: Shell;
}

function plateFor(cuff: Shell, attached: readonly Shell[]) {
  const plates = attached.filter(
    (s) =>
      s.lo[0] < cuff.lo[0] &&
      span(s, 1) > span(cuff, 1) * 0.7 &&
      span(s, 0) < span(cuff, 0) / 2,
  );
  if (plates.length === 1) return plates[0];
}

function contacts(mesh: IStripMesh, tree: ReturnType<typeof meshTree>) {
  return mesh.shells.filter(
    (s) =>
      s.lo.every(
        (v, i) =>
          v <= tree.box.max.getComponent(i) &&
          s.hi[i] >= tree.box.min.getComponent(i),
      ) && crosses(tree, shellTree(mesh, s.id)),
  );
}

function pivot(mesh: IStripMesh, tool: Body) {
  const links = new ShellContacts(mesh);
  const blades = stripMesh(tool, G.Upper).shells;
  if (blades.length !== 1) return;
  const hits = contacts(mesh, meshTree(tool));
  const seat = bladeSupports(hits, blades[0], links);
  if (!seat || seat.sliding) return;
  const { rail } = seat,
    pin = hits.find((s) => s !== rail);
  if (pin) return { rail, pin, links };
}

/** Derive the donor shell IDs in the original GLB. Extract the bracket
 * after independent blade recovery, so the pin is free to leave the cuff. */
function bracket(raw: Body, donor: IHeldTool): IBracket | undefined {
  const mesh = stripMesh(donor.body, G.Upper);
  const originalPivot = pivot(mesh, donor.tool);
  if (!originalPivot) return;
  const { rail, pin, links } = originalPivot;
  const near = links.neighbors(rail.id).map((i) => mesh.shells[i]);
  const [cuff] = [...near].sort((a, b) => span(b, 1) - span(a, 1));
  const plate = plateFor(cuff, near);
  if (!plate || !links.neighbors(cuff.id).includes(plate.id)) return;
  const edits = new StripEdits(mesh);
  if (!edits.remove([...rail.triangles, ...pin.triangles])) return;
  const original = stripMesh(raw, G.Upper);
  const a = witnessedShell(original, shellWitness(rail)),
    b = witnessedShell(original, shellWitness(pin));
  if (!a || !b || witnessedShell(original, shellWitness(cuff))?.id !== cuff.id)
    return;
  return {
    mesh,
    cuff,
    plate,
    supports: edits.removed(donor.body),
    supportShells: [a.id, b.id],
  };
}

function carriers(mesh: IStripMesh, source: IBracket) {
  const links = new ShellContacts(mesh),
    found: ICarrier[] = [];
  for (const cuff of mesh.shells) {
    if (
      cuff.hi[0] >= 0 ||
      span(cuff, 1) < span(source.cuff, 1) * 0.7 ||
      span(cuff, 0) < span(source.cuff, 0) / 2
    )
      continue;
    const neighbors = links.neighbors(cuff.id).map((i) => mesh.shells[i]);
    const plate = plateFor(cuff, neighbors);
    if (!plate || links.neighbors(plate.id).length !== 1) continue;
    const upper = neighbors.filter(
      (s) =>
        s !== plate &&
        s.hi[2] > cuff.hi[2] &&
        span(s, 2) > 0.65 * span(cuff, 2),
    );
    const wrist = neighbors.filter(
      (s) =>
        s.lo[1] > cuff.hi[1] - span(cuff, 1) / 4 &&
        links.neighbors(s.id).length === 2,
    );
    if (upper.length !== 1 || wrist.length !== 1) continue;
    const id = links.neighbors(wrist[0].id).find((i) => i !== cuff.id);
    if (id === undefined || links.neighbors(id).length < 5) continue;
    const parts = [cuff, plate, upper[0], wrist[0], mesh.shells[id]];
    if (
      new Set(parts).size !== parts.length ||
      parts.some(
        (s) =>
          s.hi[0] >= 0 || s.triangles.some((t) => mesh.protectedFaces.has(t)),
      )
    )
      continue;
    found.push({
      mesh,
      cuff,
      plate,
      upper: upper[0],
      wrist: wrist[0],
      palm: mesh.shells[id],
    });
  }
  return found;
}

/** Seat the whole bracket behind the claw. Its closest projected face
 * must clear both the wrist ball and palm, even on the reduced mesh. */
function inset(
  source: IBracket,
  target: ICarrier,
  registered: IFrame,
  grip: IFrame,
) {
  const { mesh, wrist, palm } = target;
  const forward = new Vector3(...composeFrames(registered, grip).forward),
    p = new Vector3();
  let front = -Infinity,
    back = Infinity;
  for (const part of transformByFrame(source.supports, registered)) {
    for (let i = 0; i < part.positions.length; i += 3)
      front = Math.max(front, p.fromArray(part.positions, i).dot(forward));
  }
  for (const shell of [wrist, palm])
    for (const t of shell.triangles)
      for (let k = 0; k < 3; k++)
        back = Math.min(
          back,
          p.fromArray(mesh.positions, mesh.indices[t * 3 + k] * 3).dot(forward),
        );
  // Leave 0.03 gallery units beyond the common separating plane. A
  // correction longer than 1/40 of the cuff signals a different casting.
  const recess = Math.max(0, front - back + 0.03);
  if (!(recess < span(target.cuff, 1) / 40)) return;
  const origin = new Vector3(...registered.origin)
    .addScaledVector(forward, -recess)
    .toArray();
  return { sourceToFit: { ...registered, origin }, recess };
}

export interface IRetractedPlacement {
  readonly sourceToFit: IFrame;
  readonly recess: number;
  readonly supports: Body;
  readonly tool: Body;
  /** Rail followed by retaining pin in the original donor print. */
  readonly supportShells: readonly [number, number];
  readonly carrierCuff: number;
  readonly donorCuff: number;
}

export function fitRetractedBracket(
  carrier: Body,
  raw: Body,
  level: MountLevel,
  donor: IHeldTool,
): IRetractedPlacement | undefined {
  const source = bracket(raw, donor);
  if (!source) return;
  const mesh = stripMesh(carrier, G.Upper);
  const matched = carriers(mesh, source).flatMap((target) => {
    const frame = registerCuff(source, target, level);
    return frame ? [{ target, frame }] : [];
  });
  if (matched.length !== 1) return;
  const [{ target, frame }] = matched;
  const fit = inset(source, target, frame, donor.grip);
  if (!fit) return;
  const supports = transformByFrame(source.supports, fit.sourceToFit);
  const tool = transformByFrame(donor.tool, fit.sourceToFit);
  const hardware = stripMesh(supports, G.Upper);
  if (hardware.shells.length !== 2) return;
  const seat = pivot(hardware, tool);
  if (!seat) return;
  // Only the rail is bolted to the arm. Checking the combined silhouette
  // would miss a jammed pin against a part the rail also touches.
  const hits = contacts(mesh, shellTree(hardware, seat.rail.id));
  if (
    hits.length !== 3 ||
    ![target.cuff, target.plate, target.upper].every((s) => hits.includes(s)) ||
    contacts(mesh, shellTree(hardware, seat.pin.id)).length ||
    contacts(mesh, meshTree(tool)).length
  )
    return;
  return {
    ...fit,
    supports,
    tool,
    supportShells: source.supportShells,
    carrierCuff: target.cuff.id,
    donorCuff: source.cuff.id,
  };
}
