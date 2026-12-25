/**
 * The prisoners of the loaded campaign with the open matter awaiting an answer.
 * A co-op guest sees no buttons, and nobody in co-op takes a bondsman into
 * service. Renders nothing when there are none and no answer was just given.
 */
import React, { useState } from 'react';

import type { ICommandActionResult } from '@/stores/campaign/campaignCommandActions';
import type { ICampaign } from '@/types/campaign/Campaign';

import { Notice } from '@/components/ui';
import { prisonerCapacity } from '@/lib/campaign/prisoners/capacity';
import { openPrisonerDecision } from '@/lib/campaign/prisoners/decisions';
import { prisonersView } from '@/lib/campaign/prisoners/heldPeople';
import {
  answerPrisonerDecision,
  ransomPrisoner,
  recruitPrisoner,
  releasePrisoner,
} from '@/stores/campaign/prisonerActions';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';

import { PrisonerMatter } from './PrisonerMatter';
import { PrisonersPanel } from './PrisonersPanel';

export function PrisonersCard({
  campaign,
}: {
  readonly campaign: ICampaign;
}): React.ReactElement | null {
  const [refusal, setRefusal] = useState<string>();
  const [outcome, setOutcome] = useState<string>();
  const pilots = useCampaignRosterStore((state) => state.pilots);
  const units = useCampaignRosterStore((state) => state.units);
  const roster = { pilots, units };
  const view = prisonersView(campaign, roster);
  if (!view && !outcome) return null;
  const decision = openPrisonerDecision(campaign, roster);

  const run = (result: ICommandActionResult): void => {
    setRefusal(result.applied ? undefined : result.reason);
    setOutcome(undefined);
  };
  const answer = (openedOn: string, answerId: string): void => {
    const result = answerPrisonerDecision(openedOn, answerId);
    run(result);
    setOutcome(result.note);
  };
  const recruit = (id: string): void => run(recruitPrisoner(id));

  return (
    <PrisonersPanel
      view={view}
      className="mb-4"
      {...(campaign.coopSession?.mode !== 'guest' && {
        onAcceptRansom: () => run(ransomPrisoner()),
        onRelease: (id: string) => run(releasePrisoner(id)),
        onRecruit: recruit,
      })}
      onTakeIntoService={campaign.coopSession ? undefined : recruit}
      matter={
        <>
          {decision && (
            <PrisonerMatter
              campaign={campaign}
              decision={decision}
              capacity={prisonerCapacity(campaign, roster).total}
              onAnswer={(answerId) => answer(decision.openedOn, answerId)}
            />
          )}
          <Notice tone="info">{outcome}</Notice>
        </>
      }
    >
      <Notice>{refusal}</Notice>
    </PrisonersPanel>
  );
}
