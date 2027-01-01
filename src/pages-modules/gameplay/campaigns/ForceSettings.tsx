/** What is set for a force, in one line that opens to change it. */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IForce } from '@/types/campaign/Force';

import { Disclosure } from '@/components/ui';
import { ForceRole } from '@/types/campaign/enums';

import { ForceCommand, useForceCommand } from './ForceCommand';
import { ALL_CONTRACTS, forceDuty, ForceRolePicker } from './ForceRolePicker';
import { FORCE_ROLES } from './missionContractDisplay';

export function ForceSettings({
  campaign,
  force,
}: {
  readonly campaign: ICampaign;
  readonly force: IForce;
}): React.ReactElement | null {
  const view = useForceCommand(campaign, force);
  const { commander, picks, moves } = view;
  const { fights, typed, role, contracts, sentTo } = forceDuty(campaign, force);
  const facts = [
    ['Commander', commander],
    [
      'Type',
      typed || force.forceType !== ForceRole.STANDARD
        ? force.forceType
        : undefined,
    ],
    ['Role', fights && FORCE_ROLES.find(({ value }) => value === role)?.label],
    ['Assigned To', contracts.length > 0 && (sentTo?.name ?? ALL_CONTRACTS)],
  ].filter(([, value]) => value);
  const line = (
    <span className="flex min-w-0 flex-wrap gap-x-4 text-sm font-normal">
      {facts.length === 0
        ? 'Settings'
        : facts.map(([label, value]) => (
            <span key={label as string}>
              {label}: <span className="text-text-theme-primary">{value}</span>
            </span>
          ))}
    </span>
  );
  const guest = campaign.coopSession?.mode === 'guest';
  if (guest || !(picks || moves || fights || typed))
    return facts.length === 0 ? null : (
      <div className="text-text-theme-secondary px-3">{line}</div>
    );
  return (
    <Disclosure title={line} data-testid={`force-settings-${force.id}`}>
      <div className="flex flex-wrap items-start gap-3 pt-1">
        <ForceCommand campaign={campaign} force={force} view={view} />
        <ForceRolePicker key={campaign.id} campaign={campaign} force={force} />
      </div>
    </Disclosure>
  );
}
