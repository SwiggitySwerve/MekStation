import { useMemo } from 'react';

import type { IRefitWork } from '@/lib/campaign/refit/refitWork';
import type { UnitState } from '@/unit-editor/unitState';

import { campaignRefitWork } from '@/lib/campaign/customizer/campaignCustomizerSession';
import { quoteRefit } from '@/stores/campaign/campaignRefitActions';
import { useUnitStore } from '@/stores/useUnitStore';

import {
  useCampaignCustomizerSession,
  type CampaignCustomizerSession,
} from './CampaignCustomizerSessionContext';

/** What it takes to turn the campaign's unit into the design being edited. */
export function refitWorkOf(
  session: CampaignCustomizerSession,
  edited: UnitState,
): IRefitWork {
  return campaignRefitWork(
    session.openedDesign,
    {
      editorUnitId: session.route.editorUnitId ?? edited.id,
      unit: session.unit,
      currentConfiguration: session.currentConfiguration,
      rulesLevel: session.route.rulesLevel,
    },
    edited,
  );
}

/**
 * What the campaign may not buy for the refit in the editor, for its issue
 * list; undefined outside a campaign refit, where the design's own year counts.
 */
export function useRefitPartLimits(): readonly string[] | undefined {
  const session = useCampaignCustomizerSession();
  const edited = useUnitStore((state) => (session ? state : null));
  return useMemo(
    () =>
      session && edited
        ? (quoteRefit(refitWorkOf(session, edited))?.limits ?? [])
        : undefined,
    [session, edited],
  );
}
