/**
 * The prisoners of the loaded campaign with the open matter awaiting an answer.
 * A co-op guest sees no buttons, and nobody in co-op takes a bondsman into
 * service. Renders nothing when there are none and no answer was just given.
 */
import React, { useState } from 'react';

import type { ICampaign } from '@/types/campaign/Campaign';

import { useHostChoice } from '@/components/campaign/useHostChoice';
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
  const { busy, refusal, run } = useHostChoice();
  const [outcome, setOutcome] = useState<string>();
  const pilots = useCampaignRosterStore((state) => state.pilots);
  const units = useCampaignRosterStore((state) => state.units);
  const roster = { pilots, units };
  const view = prisonersView(campaign, roster);
  if (!view && !outcome && !refusal) return null;
  const decision = openPrisonerDecision(campaign, roster);

  const choose = (
    action: () => ReturnType<typeof answerPrisonerDecision>,
  ): void => run(action, ({ note }) => setOutcome(note));
  const recruit = (id: string): void => choose(() => recruitPrisoner(id));

  return (
    <PrisonersPanel
      view={view}
      busy={busy}
      className="mb-4"
      {...(campaign.coopSession?.mode !== 'guest' && {
        onAcceptRansom: () => choose(ransomPrisoner),
        onRelease: (id: string) => choose(() => releasePrisoner(id)),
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
              busy={busy}
              onAnswer={(answerId) =>
                choose(() =>
                  answerPrisonerDecision(decision.openedOn, answerId),
                )
              }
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
