import { campaignAvailabilitySentenceId } from '@/components/campaign/CampaignAvailabilityFooter';
import { AppIcon } from '@/components/ui/AppIcon';
import { getModeNotice } from '@/lib/multiplayer/modeAvailability';

/** The same limits before joining and in play. On the dashboard the navigation
 * badge also points to this sentence, so it is read with the badge. */
export function CoopPreviewLimits({
  title = 'Co-op Preview Limits',
  campaignId,
}: {
  readonly title?: string;
  readonly campaignId?: string;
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
        name="warning"
        size="inline"
        className="text-accent mt-0.5 shrink-0"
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
      </div>
    </div>
  );
}
