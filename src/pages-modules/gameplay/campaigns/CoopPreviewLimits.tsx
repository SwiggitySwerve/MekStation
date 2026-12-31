import type { CoopSessionMode } from '@/types/campaign/CoopSession';

import { campaignAvailabilitySentenceId } from '@/components/campaign/CampaignAvailabilityFooter';
import { CampaignDashboardLink } from '@/components/campaign/dashboard/CampaignDashboardLink';
import { AppIcon } from '@/components/ui/AppIcon';
import { getModeNotice } from '@/lib/multiplayer/modeAvailability';

/** The same limits before joining and in play. On the dashboard the navigation
 * badge also points to this sentence, so it is read with the badge, and each
 * role reads its own step for a missing result: Missions asks the server for it
 * again and lets the host record one that waits. `quiet`:
 * beside the campaigns, where the triangle is for one that is at risk. */
export function CoopPreviewLimits({
  title = 'Co-op Preview Limits',
  campaignId,
  role,
  quiet = false,
}: {
  readonly title?: string;
  readonly campaignId?: string;
  readonly role?: CoopSessionMode;
  readonly quiet?: boolean;
}): React.ReactElement | null {
  const notice = getModeNotice('coop');
  if (!notice) return null;
  const inCampaign = campaignId !== undefined;
  const Heading = inCampaign ? 'h3' : 'p';
  return (
    <div
      data-testid={inCampaign ? 'coop-preview-limits' : undefined}
      className={`border-edge-box flex items-start gap-2 border-l-2 pl-3 text-sm${inCampaign ? ' my-6' : ''}`}
    >
      <AppIcon
        name={quiet ? 'info' : 'warning'}
        size="inline"
        className={`mt-0.5 shrink-0 ${quiet ? 'text-text-theme-secondary' : 'text-accent'}`}
      />
      <div>
        <Heading className="text-text-theme-primary font-semibold">
          {title}
        </Heading>
        <p
          id={
            inCampaign ? campaignAvailabilitySentenceId(campaignId) : undefined
          }
          className="text-text-theme-secondary max-w-prose text-pretty"
        >
          {notice.sentence}
        </p>
        {role && (
          <div className="flex flex-wrap items-center gap-x-3">
            <p className="text-text-theme-primary">
              {role === 'guest'
                ? 'Tell the host if a result is missing.'
                : 'If a result is missing, don’t advance the day.'}
            </p>
            {inCampaign && role === 'host' && (
              <CampaignDashboardLink
                href={`/gameplay/campaigns/${encodeURIComponent(campaignId)}/missions`}
              >
                Check Missions
              </CampaignDashboardLink>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
