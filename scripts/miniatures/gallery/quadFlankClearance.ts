/**
 * A raised knee can hide an outer tube while all five central rays clear.
 * Keep the measured heel and fit a plain box rack around that leg.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { IFrame } from '@/components/gameplay/miniatureHierarchy/frames';

import {
  rackShape,
  rackSleeves,
} from '@/components/gameplay/miniatureAssets/weapons/racks';
import { HEEL_INSET } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import type { IChoice } from './seats';

import { lipHeight } from './launcherClearance';

const rack = rackShape({ variant: 'lrm', size: 3, rating: 20 });
const wells = rackSleeves(rack);
const w = rack.w / 2,
  h = rack.h / 2;
const outline = [
  [-w, -h],
  [w, -h],
  [w, h],
  [-w, h],
] as const;

function axis(angle: number) {
  const rise = Math.sin(angle),
    run = Math.cos(angle);
  return { forward: [0, run, rise] as const, up: [0, -rise, run] as const };
}

/** Only unmarked, already elevated front flanks are eligible. Keep the
 * adjustment small and leave the original orientation if none clears. */
export function quadFlankClearance(
  body: readonly IMiniatureSurface[],
  elevation: number,
  prior?: IFrame,
): {
  projection: Pick<IFrame, 'forward' | 'up'> | undefined;
  aim(choice: IChoice): IChoice;
} {
  const base = axis(elevation);
  const trials = [1, 2, 3].map((degrees) =>
    axis(elevation + (degrees * Math.PI) / 180),
  );
  const matches = (a: Pick<IFrame, 'forward' | 'up'>, b: typeof base) =>
    b.forward.every((v, i) => v === a.forward[i] && b.up[i] === a.up[i]);
  // Re-project board contacts along the same direction that found the
  // studio heel. Projecting along the corrected bore moves the pixel grid.
  const projection =
    prior && trials.some((trial) => matches(prior, trial)) ? base : prior;
  function aim(choice: IChoice): IChoice {
    if (!matches(choice, base)) return choice;
    const {
      scale,
      sample: { at: origin },
    } = choice;
    for (const pose of [base, ...trials]) {
      const frame = { ...pose, scale, origin };
      const check = lipHeight(
        { frame, width: rack.w, height: rack.h, outline, wells },
        body,
        rack.end - HEEL_INSET,
      );
      if (!check) return choice;
      if (!check.blocked)
        return pose === base ? choice : { ...choice, ...pose };
    }
    return choice;
  }
  return { projection, aim };
}
