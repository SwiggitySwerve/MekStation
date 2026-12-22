/**
 * Protect paired curved fingers whose outer envelope resembles a gun.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Vector3 } from 'three';

import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { ICandidate } from './stripCandidates';
import type { IStripMesh } from './stripMesh';
import type { IGalleryGeometry } from './types';

import { barrelFaces, section } from './barrelAxis';
import { span } from './stripShellGeometry';
import { ShellContacts } from './stripSupports';

/** A pointed straight round can taper too. The middle of a claw bends
 * away from the chord connecting its broad base and pointed tip. */
function hooked(mesh: IStripMesh, shell: number) {
  const part = mesh.shells[shell];
  const faces = barrelFaces(mesh, { kind: 'shell', shell }, 1);
  const right = new Vector3(1, 0, 0),
    forward = new Vector3(0, 1, 0),
    up = new Vector3(0, 0, 1);
  const at = (t: number) =>
    section(faces, forward, part.lo[1] + span(part, 1) * t, right, up);
  const start = 0.2,
    finish = 0.99;
  const root = at(start),
    end = at(finish);
  if (
    !root ||
    !end ||
    end.width >= root.width / 2 ||
    end.height >= root.height / 2
  )
    return false;
  const middle = at((start + finish) / 2);
  return (
    !!middle &&
    Math.hypot(
      middle.x - (root.x + end.x) / 2,
      middle.z - (root.z + end.z) / 2,
    ) >
      Math.min(root.width, root.height) * 0.2
  );
}

/** The tip is a leaf on a two-joint finger. Follow actual shell contacts
 * back to the palm and require a second independent finger there. */
export function handTalon(
  mesh: IStripMesh,
  geometry: IGalleryGeometry,
  candidate: ICandidate,
  location: L,
): boolean {
  const hand =
    location === L.LEFT_ARM
      ? S.LEFT_HAND
      : location === L.RIGHT_ARM
        ? S.RIGHT_HAND
        : undefined;
  if (
    !hand ||
    !geometry.sections.includes(hand) ||
    mesh.group !== G.Upper ||
    candidate.kind !== 'shell' ||
    candidate.insert !== undefined ||
    candidate.support === undefined ||
    candidate.lo[1] <= 0 ||
    !hooked(mesh, candidate.shell)
  )
    return false;
  const contacts = new ShellContacts(mesh);
  const next = (id: number, previous?: number) => {
    const others = contacts.neighbors(id).filter((n) => n !== previous);
    if (others.length === 1) return others[0];
  };
  const tip = candidate.shell;
  const joint = next(tip);
  if (joint !== candidate.support) return false;
  const link = next(joint, tip);
  if (link === undefined) return false;
  const palm = next(link, joint);
  if (palm === undefined || contacts.neighbors(palm).length < 3) return false;
  return contacts.neighbors(palm).some((other) => {
    if (other === link) return false;
    const hinge = next(other, palm);
    if (hinge === undefined) return false;
    const sibling = next(hinge, other);
    return (
      sibling !== undefined &&
      contacts.neighbors(sibling).length === 1 &&
      mesh.shells[sibling].lo[1] > mesh.shells[palm].hi[1] &&
      hooked(mesh, sibling)
    );
  });
}
