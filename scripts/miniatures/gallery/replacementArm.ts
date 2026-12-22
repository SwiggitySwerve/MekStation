/**
 * Shared physical checks for a complete arm or forearm exchanged at
 * one retained artist joint. Each print identifies its own joint.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { merge } from '@/components/gameplay/miniatureAssets/surfaces';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import type { IHeldTool } from './heldTool';

import { crosses, meshTree } from '../mounts/checks';
import { stripMesh } from './stripMesh';
import {
  shellTree,
  type shellWitness,
  witnessedShell,
} from './stripShellGeometry';
import { continuousToolClearance } from './toolClearance';
import { clearsLegs } from './toolGrip';

type Body = IHeldTool['body'];

/** The housing must meet only the retained joint. The removable tool
 * itself must clear all remaining geometry, including the other arm. */
export function joinReplacementArm(
  rest: Body,
  joint: ReturnType<typeof shellWitness>,
  supports: Body,
  tool: Body,
): Body | undefined {
  const mesh = stripMesh(rest, G.Upper);
  const root = witnessedShell(mesh, joint);
  if (!root) return;
  const assembly = meshTree(supports);
  const touched = mesh.shells.filter((s) =>
    crosses(assembly, shellTree(mesh, s.id)),
  );
  if (
    touched.length !== 1 ||
    touched[0] !== root ||
    crosses(meshTree(tool), meshTree(rest))
  )
    return;
  return merge([...rest, ...supports]);
}

/** Recheck the complete assembly against all leg poses and the swept
 * volume, including after the selected body's motion-group repairs. */
export function armClearance(body: Body, supports: Body, tool: Body): number {
  const complete = [...supports, ...tool];
  const gap = continuousToolClearance(body, complete);
  return gap > 0 && clearsLegs(body, complete) ? gap : 0;
}
