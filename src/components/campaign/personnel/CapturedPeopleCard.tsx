/** The captured people of the loaded campaign, and paying for them. */
import React from 'react';

import type { ICampaign } from '@/types/campaign/Campaign';

import { HostOnly } from '@/components/campaign/coop/HostOnly';
import { useHostChoice } from '@/components/campaign/useHostChoice';
import { Notice } from '@/components/ui';
import { capturedPeopleView } from '@/lib/campaign/prisoners/heldPeople';
import { ransomCaptives } from '@/stores/campaign/prisonerActions';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';

import { CapturedPeoplePanel } from './CapturedPeoplePanel';

export function CapturedPeopleCard({
  campaign,
}: {
  readonly campaign: ICampaign;
}): React.ReactElement | null {
  const pilots = useCampaignRosterStore((state) => state.pilots);
  const { busy, refusal, run } = useHostChoice();
  const view = capturedPeopleView(campaign, pilots);
  if (!view) return refusal ? <Notice>{refusal}</Notice> : null;

  return (
    <CapturedPeoplePanel
      view={view}
      busy={busy}
      className="mb-4"
      {...(campaign.coopSession?.mode !== 'guest' && {
        onPayRansom: () => run(() => ransomCaptives()),
        onBuyBack: (pilotId: string) => run(() => ransomCaptives(pilotId)),
      })}
    >
      <HostOnly to="pay a ransom" />
      <Notice>{refusal}</Notice>
    </CapturedPeoplePanel>
  );
}
