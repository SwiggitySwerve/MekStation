/**
 * Recover corroborated gun envelopes obscured by neighboring armor plugs.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  HardpointFacing,
  type ISeatHardpoint,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';

import type { ISeatFit, Loadout, refineSeats, GalleryTable } from './refine';
import type { IBarrelContacts, ISupportVerifier } from './refineSupport';
import type { IRemoval } from './types';

import { fitBarrels } from './barrels';
import { movableSeats, noNewIssues, mentions } from './refine';
import { collarMatches, detailComparison } from './registration';
import { distance, HEEL_INSET, seatContact } from './seats';

type Fit = ISeatFit & { sectionIssues: string[] };
interface ISocketContacts extends IBarrelContacts {
  readonly alternatives: Parameters<typeof refineSeats>[3];
  podAlternatives?(
    seat: ISeatHardpoint,
    root: IRemoval,
    prior: ISeatHardpoint,
    seats: readonly ISeatHardpoint[],
  ): readonly ISeatHardpoint[];
}

/** An envelope provides dimensions but no bore. Keep the actual contact
 * on exposed armor, even if the geometric center is below a neck cut. */
function* nearby(
  seat: ISeatHardpoint,
  root: IRemoval,
  reference: ISeatHardpoint | undefined,
  search: ISocketContacts,
) {
  if (root.sharedMuzzle) {
    // Retain the exact shared contact. Its straight line must still
    // pass inside the printed muzzle, at the original forward depth.
    const { tip, width, height } = root.sharedMuzzle;
    const center = seatContact(seat);
    const reach = tip[1] - center[1];
    const offset = Math.hypot(tip[0] - center[0], tip[2] - center[2]);
    if (reach <= 0 || offset > Math.min(width, height) / 2) return;
    const [profile] = fitBarrels(
      [{ ...root, center, envelope: { width, height, reach } }],
      [seat],
    );
    if (!profile.barrelFit?.estimated) return;
    const replacement = { ...seat, barrelFit: profile.barrelFit };
    if (!reference || !detailComparison([reference], [replacement])[0].issue)
      yield replacement;
    return;
  }
  const target = reference ? seatContact(reference) : root.center;
  const radius = Math.min(root.width, root.height) / 2;
  const points = search
    .samples(seat)
    .filter(
      (p) =>
        p.group === seat.group &&
        p.section === seat.section &&
        distance(p.at, root.center) <= radius,
    )
    .map((p) => p.at)
    .sort((a, b) => distance(a, target) - distance(b, target));
  // If the simplified patch changed only the scale, keep the verified
  // contact itself before searching its neighboring samples.
  if (seat.barrelFit?.estimated) points.unshift(seatContact(seat));
  for (const at of points.slice(0, 6)) {
    const scale = reference?.anchor.rest.scale ?? seat.anchor.rest.scale;
    const pose = { ...seat.anchor.rest, scale, origin: at };
    const rest = { ...pose, origin: applyFrame(pose, [0, -HEEL_INSET, 0]) };
    const anchor = { ...seat.anchor, rest };
    const [profile] = fitBarrels(
      [root],
      [{ ...seat, anchor, barrelFit: undefined }],
    );
    if (!profile.barrelFit?.estimated) continue;
    const replacement = { ...profile, anchor };
    if (!reference || !detailComparison([reference], [replacement])[0].issue)
      yield replacement;
  }
}

function replace(table: GalleryTable, seat: ISeatHardpoint) {
  return {
    ...table,
    hardpoints: table.hardpoints.map((s) => (s.id === seat.id ? seat : s)),
  };
}

/** Retry a measured patch as a unit with at most one colliding bare plug.
 * Preserve every other collar assignment and all previously passing cases. */
function tryContact(
  fit: Fit,
  seat: ISeatHardpoint,
  root: IRemoval,
  before: ReadonlyMap<ISeatHardpoint, IRemoval>,
  loadouts: readonly Loadout[],
  verifier: ISupportVerifier,
  search: ISocketContacts,
): Fit | undefined {
  const candidate = replace(fit.table, seat);
  const check = (table: GalleryTable) =>
    loadouts.map((row) => verifier.checkLoadout(row, table));
  const issues = check(candidate);
  const newIssues = issues.flatMap((row, i) =>
    row.filter((x) => !fit.issues[i].includes(x)),
  );
  const accept = (
    table: GalleryTable,
    observed: string[][],
    moved: string[],
  ) => {
    if (observed.some((row, i) => !noNewIssues(fit.issues[i], row))) return;
    const after = collarMatches(
      search.paired,
      table.hardpoints,
      search.placements(table),
    );
    if (
      after.get(seat) !== root ||
      [...before].some(([s, r]) => s.id !== seat.id && after.get(s) !== r)
    )
      return;
    const sectionIssues = verifier.checkSections(table);
    if (!noNewIssues(fit.sectionIssues, sectionIssues)) return;
    return {
      table,
      issues: observed,
      sectionIssues,
      moved: [...new Set([...fit.moved, ...moved])],
    };
  };
  if (!newIssues.length) return accept(candidate, issues, [seat.id]);
  if (root.sharedMuzzle || root.openings) return;
  if (
    newIssues.some(
      (x) => !x.startsWith('collision:') || !mentions([x], seat.id),
    )
  )
    return;
  const peers = movableSeats(candidate).filter((p) =>
    mentions(newIssues, p.id),
  );
  if (peers.length !== 1) return;
  const [peer] = peers;
  if (
    search.paired.some(
      (r) =>
        r.location === peer.location &&
        r.rear === (peer.facing === HardpointFacing.REAR),
    )
  )
    return;
  const prior = search.reference?.find((s) => s.id === peer.id);
  for (const other of search
    .alternatives(candidate.hardpoints, peer.id)
    .slice(0, 6)) {
    if (
      other.id !== peer.id ||
      other.section !== peer.section ||
      other.location !== peer.location ||
      other.group !== peer.group ||
      other.facing !== peer.facing ||
      (prior && detailComparison([prior], [other])[0].issue)
    )
      continue;
    const both = replace(candidate, other);
    const passed = accept(both, check(both), [seat.id, peer.id]);
    if (passed) return passed;
  }
}

export function refineSocketContacts(
  initial: Fit,
  loadouts: readonly Loadout[],
  verifier: ISupportVerifier,
  search: ISocketContacts,
): Fit {
  let fit = initial;
  let previous: ReadonlyMap<ISeatHardpoint, IRemoval> | undefined;
  for (const root of search.paired) {
    if ((!root.envelope && !root.sharedMuzzle) || root.axis || root.openings)
      continue;
    const matches = (seat: ISeatHardpoint) =>
      seat.location === root.location &&
      (seat.facing === HardpointFacing.REAR) === root.rear;
    const before = (previous ??= collarMatches(
      search.paired,
      fit.table.hardpoints,
      search.placements(fit.table),
    ));
    const registered = [...before].find(([, r]) => r === root)?.[0];
    const possible = movableSeats(fit.table).filter(matches);
    const seat = registered ?? possible[0];
    if (!seat) continue;
    const prior = search.reference?.find((s) => s.id === seat.id);
    if (search.reference && !prior?.barrelFit?.estimated) continue;
    if (root.sharedMuzzle) {
      if (!registered || possible.length !== 1 || possible[0] !== registered)
        continue;
    } else if (registered) {
      if (
        !registered.barrelFit?.estimated ||
        !prior ||
        !detailComparison([prior], [registered])[0].issue
      )
        continue;
    } else if (
      possible.length !== 1 ||
      search.paired.some(
        (r) =>
          r !== root && r.location === root.location && r.rear === root.rear,
      )
    )
      continue;
    for (const replacement of nearby(seat, root, prior, search)) {
      const trial = tryContact(
        fit,
        replacement,
        root,
        before,
        loadouts,
        verifier,
        search,
      );
      if (trial) {
        fit = trial;
        previous = undefined;
        break;
      }
    }
  }
  // Only an already registered insert can seek a different supporting
  // point. An unconfirmed profile or a new collision remains a failure.
  if (!search.reference || !search.podAlternatives) return fit;
  for (const root of search.paired) {
    if (root.kind !== 'shell' || !root.face?.wells || !root.openings) continue;
    const seats = fit.table.hardpoints;
    const before = (previous ??= collarMatches(
      search.paired,
      seats,
      search.placements(fit.table),
    ));
    const seat = [...before].find(([, r]) => r === root)?.[0];
    const prior = search.reference.find((s) => s.id === seat?.id);
    if (!seat?.podFace || !prior?.podFace) continue;
    const detail = detailComparison([prior], [seat])[0];
    if (!detail.sizeChanged || detail.directionChanged) continue;
    for (const other of search.podAlternatives(seat, root, prior, seats)) {
      if (detailComparison([prior], [other])[0].issue) continue;
      const trial = tryContact(
        fit,
        other,
        root,
        before,
        loadouts,
        verifier,
        search,
      );
      if (trial) {
        fit = trial;
        previous = undefined;
        break;
      }
    }
  }
  return fit;
}
