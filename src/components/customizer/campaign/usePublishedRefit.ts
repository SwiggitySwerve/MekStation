/**
 * What a campaign that allows only published refits tells the editor: the
 * designs that may be ordered, before any work, and whether the one being
 * edited is among them. Both are absent while the campaign allows any design.
 */
import { useEffect, useMemo, useState } from 'react';

import type { UnitState } from '@/unit-editor/unitState';

import {
  loadPublishedDesigns,
  publishedRefitRefusal,
} from '@/lib/campaign/refit/publishedRefit';
import { getCampaignStoreForRoster } from '@/stores/campaign/campaignStoreAccessor';

export function usePublishedRefit(edited: UnitState): {
  readonly notice?: string;
  readonly refusal?: string;
} {
  const only =
    getCampaignStoreForRoster()?.getState().campaign?.options
      .publishedRefitsOnly === true;
  const { chassis, tonnage } = edited;
  const key = `${chassis}|${tonnage}`;
  const [loaded, setLoaded] = useState<{
    readonly key: string;
    readonly designs: readonly UnitState[];
  }>();

  useEffect(() => {
    if (!only) return;
    let current = true;
    void loadPublishedDesigns({ chassis, tonnage })
      // A catalog that cannot be read lists nothing, so nothing is ordered.
      .catch(() => [])
      .then((designs) => {
        if (current) setLoaded({ key, designs });
      });
    return () => {
      current = false;
    };
  }, [only, chassis, tonnage, key]);

  const designs = loaded?.key === key ? loaded.designs : undefined;
  const refusal = useMemo(
    () => designs && publishedRefitRefusal(edited, designs),
    [edited, designs],
  );
  if (!only) return {};
  if (!designs) {
    const wait = 'Reading the published designs.';
    return { notice: wait, refusal: wait };
  }
  return {
    notice:
      designs.length > 0
        ? `Only published refits can be ordered. Published ${chassis} designs: ${designs.map((one) => one.model).join(', ')}.`
        : `Only published refits can be ordered, and there is no published ${chassis} design of ${tonnage} tons.`,
    refusal,
  };
}
