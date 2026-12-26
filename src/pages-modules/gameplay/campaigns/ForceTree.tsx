/**
 * The campaign's forces, each with its units first and its settings folded
 * below. The host moves a unit to another force in the unit's own line.
 */
import { useEffect, useRef, useState } from 'react';

import type { ICampaign } from '@/types/campaign/Campaign';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';

import { CampaignPanel } from '@/components/campaign/CampaignPanel';
import { Badge, IconButton, Notice, Select } from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';
import { forceRuleBreaches, isCompany } from '@/lib/campaign/campaignForces';
import { readUnitTechBases } from '@/lib/campaign/campaignUnitTechBases';
import { moveUnitToForce } from '@/stores/campaign/campaignForceActions';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { FormationLevel } from '@/types/campaign/enums';
import { getAllUnits, type IForce } from '@/types/campaign/Force';

import { useCommandRoster } from './ForceCommand';
import { ForceSettings } from './ForceSettings';

const FORMATION_VARIANT: Partial<
  Record<FormationLevel, 'blue' | 'emerald' | 'yellow' | 'violet'>
> = {
  [FormationLevel.LANCE]: 'blue',
  [FormationLevel.COMPANY]: 'emerald',
  [FormationLevel.BATTALION]: 'yellow',
  [FormationLevel.REGIMENT]: 'violet',
};

type UnitLines = (
  units: readonly IRosterUnitProjection[],
  label: string,
  force?: IForce,
) => React.ReactElement | null;

function ForceNode({
  campaign,
  force,
  unitLines,
  units,
}: {
  readonly campaign: ICampaign;
  readonly force: IForce;
  readonly unitLines: UnitLines;
  readonly units: readonly IRosterUnitProjection[];
}): React.ReactElement {
  const [open, setOpen] = useState(true);
  const children = force.subForceIds.flatMap(
    (id) => campaign.forces.get(id) ?? [],
  );
  const count = getAllUnits(force, campaign.forces).length;
  return (
    <li className="space-y-2">
      <div className="flex items-center gap-x-3">
        <AppIcon name="force" className="text-accent" />
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1 sm:flex-nowrap">
          <h3 className="text-text-theme-primary w-full min-w-0 font-semibold [overflow-wrap:anywhere] sm:w-auto sm:flex-1">
            {force.name}
          </h3>
          <span className="text-text-theme-secondary text-sm">
            {count} {count === 1 ? 'unit' : 'units'}
          </span>
          <Badge variant={FORMATION_VARIANT[force.formationLevel] ?? 'slate'}>
            {force.formationLevel}
          </Badge>
        </div>
        {children.length > 0 && (
          <IconButton
            icon="chevron-down"
            label={`Forces In ${force.name}`}
            aria-expanded={open}
            className={open ? 'rotate-180' : ''}
            onClick={() => setOpen(!open)}
          />
        )}
      </div>
      {unitLines(
        force.unitIds.flatMap(
          (id) => units.find(({ unitId }) => unitId === id) ?? [],
        ),
        `Units Of ${force.name}`,
        force,
      )}
      <ForceSettings campaign={campaign} force={force} />
      {children.length > 0 && open && (
        <ul className="border-border-theme-subtle ml-2 space-y-5 border-l pt-2 pl-3">
          {children.map((child) => (
            <ForceNode
              key={child.id}
              campaign={campaign}
              force={child}
              unitLines={unitLines}
              units={units}
            />
          ))}
        </ul>
      )}
    </li>
  );
}

export function ForceTree({
  campaign,
  root,
}: {
  readonly campaign: ICampaign;
  readonly root: IForce;
}): React.ReactElement {
  const roster = useCommandRoster();
  const units = useCampaignRosterStore((state) => state.units);
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<{
    readonly unitId: string;
    readonly reason: string;
  } | null>(null);
  const [techBases, setTechBases] = useState<ReadonlyMap<string, string>>(
    new Map(),
  );
  const guest = campaign.coopSession?.mode === 'guest';
  const noMixing = !guest && campaign.options.allowMixedFormations === false;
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

  const forces = Array.from(campaign.forces.values());
  const breaches = guest
    ? []
    : forces.flatMap((force) =>
        forceRuleBreaches(campaign, force, (unitId) => techBases.get(unitId), {
          forces: campaign.forces,
          roster,
        }),
      );
  // A company takes no unit; one that already holds some still shows them.
  const options = forces
    .filter((force) => !isCompany(force) || force.unitIds.length > 0)
    .map((force) => ({ value: force.id, label: force.name }));
  // The moved unit's line is built anew elsewhere, and a field that is off
  // loses the focus. The keyboard goes on with the next unit of the list.
  const focusNext = useRef<string | null>(null);
  const move = async (
    unitId: string,
    forceId: string,
    neighbour: string,
  ): Promise<void> => {
    setBusy(true);
    const reason = await moveUnitToForce(unitId, forceId);
    focusNext.current = reason === null ? neighbour : unitId;
    setRefused(reason === null ? null : { unitId, reason });
    setBusy(false);
  };
  const takeFocus = (unitId: string, field: HTMLSelectElement | null): void => {
    if (!field || field.disabled || focusNext.current !== unitId) return;
    focusNext.current = null;
    // Not from somebody who has gone on to something else.
    if (document.activeElement === document.body) field.focus();
  };

  const unitLines: UnitLines = (listed, label, force) =>
    listed.length === 0 ? null : (
      <ul
        aria-label={label}
        className="divide-border-theme-subtle border-border-theme-subtle divide-y border-y"
      >
        {listed.map(({ unitId, unitName, pilotId }, index) => {
          const pilot = roster.pilots.find(
            (one) => one.pilotId === pilotId,
          )?.pilotName;
          return (
            <li
              key={unitId}
              className="flex flex-wrap items-center gap-x-3 py-1.5"
            >
              <div className="min-w-0 flex-1 text-sm">
                <p className="text-text-theme-primary">{unitName}</p>
                <p className="text-text-theme-secondary">
                  {pilot ?? 'No Pilot'}
                </p>
              </div>
              {!guest && (
                <div className="w-40 shrink-0 sm:w-60">
                  <Select
                    ref={(field) => takeFocus(unitId, field)}
                    variant="compact"
                    // Two units can have the same name.
                    aria-label={`Move ${unitName}${pilot ? ` (${pilot})` : ''} To Force`}
                    data-testid={`unit-force-${unitId}`}
                    value={force?.id ?? ''}
                    placeholder={force ? undefined : 'No Force'}
                    options={options}
                    disabled={busy}
                    onChange={({ target: { value } }) => {
                      if (!value) return;
                      const next = listed[index + 1] ?? listed[index - 1];
                      void move(unitId, value, next?.unitId ?? unitId);
                    }}
                  />
                </div>
              )}
              {refused?.unitId === unitId && (
                <Notice className="w-full">{refused.reason}</Notice>
              )}
            </li>
          );
        })}
      </ul>
    );
  const held = new Set(forces.flatMap(({ unitIds }) => unitIds));
  const loose = units.filter(({ unitId }) => !held.has(unitId));

  return (
    <CampaignPanel
      title="Force Hierarchy"
      note="In a co-op mission each player brings one force."
    >
      {breaches.length > 0 && (
        <Notice tone="warning" className="mb-4">
          <ul aria-label="Force Rule Warnings">
            {breaches.map((breach) => (
              <li key={breach}>{breach}</li>
            ))}
          </ul>
        </Notice>
      )}
      <ul className="pt-2">
        <ForceNode
          campaign={campaign}
          force={root}
          unitLines={unitLines}
          units={units}
        />
      </ul>
      {loose.length > 0 && (
        <div className="mt-5 space-y-2">
          <h3 className="text-text-theme-primary font-semibold">No Force</h3>
          {unitLines(loose, 'Units Without A Force')}
        </div>
      )}
    </CampaignPanel>
  );
}
