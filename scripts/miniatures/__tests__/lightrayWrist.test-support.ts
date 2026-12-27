/**
 * The Lightray replacements which have no place under the right wrist.
 */
import { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { MODULE_STYLES } from '@/components/gameplay/miniatureAssets/weapons/styles';

import faults from './galleryFaults.json';

const PREFIX = 'wrist-clearance:ra-front@';
const styles = (issues: readonly string[]) =>
  issues.map((issue) => issue.slice(PREFIX.length));
const listed = faults['lightray-lgh-4y'].customIssues;

// At table size these launchers reach the palm from every drop within one
// wrist radius. The studio sculpt has one more: the large rocket pod.
export const NO_WRIST_FIT: Record<MountLevel, readonly string[]> = {
  [MountLevel.Studio]: styles(listed.studio),
  [MountLevel.Board]: styles(listed.board),
};

export const wristIssues = (level: MountLevel): string[] =>
  MODULE_STYLES.filter((s) => NO_WRIST_FIT[level].includes(s)).map(
    (s) => PREFIX + s,
  );
