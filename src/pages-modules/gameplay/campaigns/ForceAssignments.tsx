/** Where the campaign's host makes a force and says which units are in it. */
import { useEffect, useState } from 'react';

import type { ICampaign } from '@/types/campaign/Campaign';

import { CampaignPanel } from '@/components/campaign/CampaignPanel';
import { Button, Input, Notice, Select } from '@/components/ui';
import {
  companyTitle,
  forceRuleBreaches,
  isCompany,
} from '@/lib/campaign/campaignForces';
import { readUnitTechBases } from '@/lib/campaign/campaignUnitTechBases';
import {
  addForce,
  moveUnitToForce,
} from '@/stores/campaign/campaignForceActions';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { FormationLevel } from '@/types/campaign/enums';

import { useCommandRoster } from './ForceCommand';

export function ForceAssignments({
  campaign,
}: {
  readonly campaign: ICampaign;
}): React.ReactElement | null {
  const units = useCampaignRosterStore((state) => state.units);
  const roster = useCommandRoster();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [techBases, setTechBases] = useState<ReadonlyMap<string, string>>(
    new Map(),
  );
  const noMixing = campaign.options.allowMixedFormations === false;
  useEffect(() => {
    if (!noMixing) return;
    let current = true;
    void readUnitTechBases(units).then((read) => {
      if (current) setTechBases(read);
    });
    return () => {
      current = false;
    };
  }, [noMixing, units]);
  if (campaign.coopSession?.mode === 'guest') return null;

  const run = async (change: Promise<string | null>): Promise<boolean> => {
    setBusy(true);
    const refusal = await change;
    setError(refusal);
    setBusy(false);
    return refusal === null;
  };
  const forces = Array.from(campaign.forces.values());
  const breaches = forces.flatMap((force) =>
    forceRuleBreaches(campaign, force, (unitId) => techBases.get(unitId), {
      forces: campaign.forces,
      roster,
    }),
  );
  // A company takes no unit; one that already holds some still shows them.
  const options = forces
    .filter((force) => !isCompany(force) || force.unitIds.length > 0)
    .map((force) => ({ value: force.id, label: force.name }));
  const create = (level?: FormationLevel.COMPANY): void => {
    void run(addForce(name, level)).then((added) => added && setName(''));
  };

  return (
    <CampaignPanel
      className="mt-6"
      title="Units by Force"
      note="In a co-op mission each player brings one force."
    >
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          create();
        }}
      >
        <div className="min-w-0 flex-1 basis-48">
          <Input
            label="New Force Name"
            value={name}
            required
            maxLength={60}
            onChange={(event) => setName(event.target.value)}
          />
        </div>
        <Button type="submit" disabled={busy}>
          Add Force
        </Button>
        <Button
          type="button"
          disabled={busy}
          onClick={() => create(FormationLevel.COMPANY)}
        >
          Add {companyTitle(campaign.campaignType)}
        </Button>
      </form>
      {breaches.length > 0 && (
        <Notice tone="warning" className="mt-3">
          <ul aria-label="Force Rule Warnings">
            {breaches.map((breach) => (
              <li key={breach}>{breach}</li>
            ))}
          </ul>
        </Notice>
      )}
      <Notice className="mt-3">{error}</Notice>
      <ul className="mt-4 grid gap-3 sm:grid-cols-2">
        {units.map((unit) => {
          const held = forces.find((force) =>
            force.unitIds.includes(unit.unitId),
          );
          return (
            <li key={unit.unitId}>
              <Select
                label={unit.unitName}
                data-testid={`unit-force-${unit.unitId}`}
                value={held?.id ?? ''}
                placeholder={held ? undefined : 'No Force'}
                options={options}
                disabled={busy}
                onChange={({ target: { value } }) => {
                  if (value) void run(moveUnitToForce(unit.unitId, value));
                }}
              />
            </li>
          );
        })}
      </ul>
    </CampaignPanel>
  );
}
