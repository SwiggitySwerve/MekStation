/** Links from an event to the person, unit and battle it is about. */
import Link from 'next/link';

import type { IBaseEvent } from '@/types/events';

import { buttonClasses } from '@/components/ui';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';

/** People and units are offered only while they are on the roster. */
export function EventLinks({
  context,
}: Pick<IBaseEvent, 'context'>): React.ReactElement | null {
  const { campaignId, pilotId, unitId, gameId } = context;
  const pilot = useCampaignRosterStore((state) =>
    state.pilots.find((one) => one.pilotId === pilotId),
  );
  const unit = useCampaignRosterStore((state) =>
    state.units.find((one) => one.unitId === unitId),
  );
  const campaign = `/gameplay/campaigns/${encodeURIComponent(campaignId ?? '')}`;
  const links = [
    campaignId &&
      pilot && {
        label: `Open ${pilot.pilotName}`,
        href: `${campaign}/personnel?pilot=${encodeURIComponent(pilot.pilotId)}`,
      },
    campaignId &&
      unit && {
        label: `Open ${unit.unitName}`,
        href: `${campaign}/repair-bay?unit=${encodeURIComponent(unit.unitId)}`,
      },
    gameId && {
      label: 'Watch Battle',
      href: `/gameplay/games/${encodeURIComponent(gameId)}/replay`,
    },
  ].filter((link) => !!link);
  return links.length ? (
    <div className="flex flex-wrap gap-2">
      {links.map(({ label, href }) => (
        <Link
          key={href}
          href={href}
          prefetch={false}
          className={buttonClasses('secondary')}
        >
          {label}
        </Link>
      ))}
    </div>
  ) : null;
}
