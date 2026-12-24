/** Where the campaign's host makes a force and says which units are in it. */
import { useEffect, useState } from 'react';

import type { ICampaign } from '@/types/campaign/Campaign';

import { Button, Card, Input, Select } from '@/components/ui';
import { forceRuleBreaches } from '@/lib/campaign/campaignForces';
import { readUnitTechBases } from '@/lib/campaign/campaignUnitTechBases';
import {
  addForce,
  moveUnitToForce,
} from '@/stores/campaign/campaignForceActions';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';

export function ForceAssignments({
  campaign,
}: {
  readonly campaign: ICampaign;
}): React.ReactElement | null {
  const units = useCampaignRosterStore((state) => state.units);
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
    forceRuleBreaches(campaign, force, (unitId) => techBases.get(unitId)),
  );
  const options = forces.map((force) => ({
    value: force.id,
    label: force.name,
  }));

  return (
    <Card className="mt-6">
      <h2 className="text-text-theme-primary text-lg font-semibold">
        Units by Force
      </h2>
      <p className="text-text-theme-secondary mt-1 text-sm">
        In a co-op mission each player brings one force.
      </p>
      <form
        className="mt-4 flex flex-wrap items-end gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          void run(addForce(name)).then((added) => added && setName(''));
        }}
      >
        <div className="min-w-0 flex-1 basis-48">
          <Input
            label="New Force Name"
            value={name}
            maxLength={60}
            onChange={(event) => setName(event.target.value)}
          />
        </div>
        <Button type="submit" disabled={busy || name.trim() === ''}>
          Add Force
        </Button>
      </form>
      {breaches.length > 0 && (
        <ul
          aria-label="Force Rule Warnings"
          className="mt-3 text-sm text-amber-300"
        >
          {breaches.map((breach) => (
            <li key={breach}>{breach}</li>
          ))}
        </ul>
      )}
      {error && (
        <p role="alert" className="mt-3 text-sm text-rose-300">
          {error}
        </p>
      )}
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
    </Card>
  );
}
