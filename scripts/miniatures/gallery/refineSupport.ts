/**
 * A whole-shell cut can take a neighboring seat's only support even if
 * its anchor is outside the nominal cut plane. Search the surviving
 * armor and validate replacements on the original body.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { ICustomWeaponPlacement } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import type { ISeatHardpoint } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  resolveOmittedSections,
  type SectionId,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';

import type { ISeatSample } from './seatProjection';
import type { IRemoval } from './types';

import {
  mentions,
  movableSeats,
  noNewIssues,
  trySeat,
  type CheckLoadout,
  type GalleryTable,
  type ISeatFit,
  type Loadout,
} from './refine';
import { collarMatches, detailComparison } from './registration';
import { distance, HEEL_INSET, seatContact } from './seats';

export interface ISupportVerifier {
  checkLoadout: CheckLoadout;
  checkSections(table: GalleryTable): string[];
}

type Alternatives = (
  placed: readonly ISeatHardpoint[],
  id: string,
  omitted: readonly SectionId[],
) => readonly ISeatHardpoint[];

// Each trial can invoke the whole damage suite. Leave an unsolved fit
// explicitly flagged for review once these six measured patches fail.
const MAX_PATCHES = 6;

export interface IBarrelContacts {
  readonly paired: readonly IRemoval[];
  readonly reference?: readonly ISeatHardpoint[];
  placements(table: GalleryTable): readonly ICustomWeaponPlacement[];
  samples(
    seat: ISeatHardpoint,
  ): readonly Pick<ISeatSample, 'at' | 'section' | 'group'>[];
}

/** A plain stub defines a physical envelope but no exact bore center.
 * Search only exposed armor inside its own registered collar. Use the
 * neighboring envelope to avoid spending trials on overlapping plates. */
function barrelContacts(
  seat: ISeatHardpoint,
  root: IRemoval,
  peers: readonly ISeatHardpoint[],
  search: IBarrelContacts,
): ISeatHardpoint[] {
  const { rest } = seat.anchor;
  const barrel = seat.barrelFit;
  if (!barrel) return [];
  const prior = search.reference?.find((s) => s.id === seat.id);
  const target = prior ? seatContact(prior) : root.center;
  const radius = Math.min(root.width, root.height) / 2;
  const bounds = peers.flatMap((s) =>
    s.barrelFit
      ? [
          {
            at: seatContact(s),
            x:
              (barrel.width * rest.scale +
                s.barrelFit.width * s.anchor.rest.scale) /
              2,
            z:
              (barrel.height * rest.scale +
                s.barrelFit.height * s.anchor.rest.scale) /
              2,
          },
        ]
      : [],
  );
  return search
    .samples(seat)
    .filter(
      (p) =>
        p.group === seat.group &&
        p.section === seat.section &&
        distance(p.at, root.center) <= radius &&
        bounds.every(
          (b) =>
            Math.abs(p.at[0] - b.at[0]) >= b.x ||
            Math.abs(p.at[2] - b.at[2]) >= b.z,
        ),
    )
    .sort((a, b) => distance(a.at, target) - distance(b.at, target))
    .flatMap(({ at }) => {
      const origin = applyFrame({ ...rest, origin: at }, [0, -HEEL_INSET, 0]);
      const replacement = {
        ...seat,
        anchor: { ...seat.anchor, rest: { ...rest, origin } },
      };
      return prior && detailComparison([prior], [replacement])[0].issue
        ? []
        : [replacement];
    });
}

export function refineSupport(
  initial: ISeatFit,
  loadouts: readonly Loadout[],
  verifier: ISupportVerifier,
  alternatives: Alternatives,
  barrels?: IBarrelContacts,
): ISeatFit & { sectionIssues: string[] } {
  let fit = initial;
  let sectionIssues = verifier.checkSections(fit.table);
  const { configuration, sectionCuts = [] } = initial.table;
  for (const seat of movableSeats(initial.table)) {
    const issue = (id: SectionId) => 'cut-support:' + id + '@' + seat.id;
    const failed = sectionCuts.filter((c) =>
      sectionIssues.includes(issue(c.section)),
    );
    if (!failed.length) continue;
    const omitted = resolveOmittedSections(
      failed.map((c) => c.section),
      configuration,
    );
    const patches = alternatives(fit.table.hardpoints, seat.id, omitted);
    for (const replacement of patches.slice(0, MAX_PATCHES)) {
      if (replacement.section !== seat.section) continue;
      const trial = trySeat(
        fit,
        loadouts,
        verifier.checkLoadout,
        seat,
        replacement,
      );
      if (!trial) continue;
      const observed = verifier.checkSections(trial.table);
      if (
        !noNewIssues(sectionIssues, observed) ||
        failed.some((c) => observed.includes(issue(c.section)))
      )
        continue;
      fit = trial;
      sectionIssues = observed;
      break;
    }
  }
  if (!barrels) return { ...fit, sectionIssues };
  for (const seat of fit.table.hardpoints) {
    if (!seat.barrelFit?.estimated) continue;
    const failures = fit.issues
      .flat()
      .filter(
        (i) =>
          /^(collision|blocked|cross-group):/.test(i) && mentions([i], seat.id),
      );
    if (!failures.length) continue;
    const placements = barrels.placements(fit.table);
    const before = collarMatches(
      barrels.paired,
      fit.table.hardpoints,
      placements,
    );
    const root = before.get(seat);
    if (!root?.envelope || root.axis) continue;
    const peers = fit.table.hardpoints.filter(
      (s) => s !== seat && mentions(failures, s.id),
    );
    const patches = barrelContacts(seat, root, peers, barrels);
    for (const replacement of patches.slice(0, MAX_PATCHES)) {
      const trial = trySeat(
        fit,
        loadouts,
        verifier.checkLoadout,
        seat,
        replacement,
      );
      if (!trial || trial.issues.some((row) => mentions(row, seat.id)))
        continue;
      // Changing a contact must not exchange two overlapping collars.
      const after = collarMatches(
        barrels.paired,
        trial.table.hardpoints,
        placements,
      );
      if (
        [...before].some(
          ([s, r]) => after.get(s === seat ? replacement : s) !== r,
        )
      )
        continue;
      const observed = verifier.checkSections(trial.table);
      if (!noNewIssues(sectionIssues, observed)) continue;
      fit = trial;
      sectionIssues = observed;
      break;
    }
  }
  return { ...fit, sectionIssues };
}
