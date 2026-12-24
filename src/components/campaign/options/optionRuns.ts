import type { ICampaignOptionState } from '@/types/campaign/options/workingOptions';

/** Neighbouring options, and what all of them wait for, if anything. */
export interface IOptionRun {
  readonly fields: readonly ICampaignOptionState[];
  /** Set when two or more neighbours wait for the same thing. */
  readonly waits?: { readonly text: string; readonly for: readonly string[] };
}

/** The options in order, cut where the reason they cannot be used changes. */
export function optionRuns(
  fields: readonly ICampaignOptionState[],
): readonly IOptionRun[] {
  const runs: ICampaignOptionState[][] = [];
  for (const field of fields) {
    const last = runs.at(-1);
    if (last && last[0]?.unavailable === field.unavailable) last.push(field);
    else runs.push([field]);
  }
  return runs.map((run) => {
    const [first] = run;
    return run.length > 1 && first?.unavailable
      ? {
          fields: run,
          waits: { text: first.unavailable, for: first.waitsFor },
        }
      : { fields: run };
  });
}
