/** Applied damage at the current frame of the lesson.
 * @spec openspec/changes/add-guided-battle-demo/specs/tactical-map-interface/spec.md
 */
import { damageLocationShortLabel } from '@/components/gameplay/effects/damageEffectHelpers';
import { AppIcon } from '@/components/ui/AppIcon';
import { getLocationDisplayName } from '@/utils/gameplay/hitLocation';

import type { IDemoDamage, IDemoShot, IDemoStep } from './types';

import { DemoCallsign } from './DemoCallsign';
import styles from './DemoDamageTable.module.css';
import {
  demoMeleeLosses,
  DemoStepKind,
  MELEE_NAMES,
} from './demoInspectorModel';
import { StepIcon } from './DemoStepIcon';
import { damageByLocation } from './scenario.damage';

function Location({ hit }: { hit: IDemoDamage }) {
  const label = getLocationDisplayName(hit.location);
  return (
    <abbr title={label} aria-label={label} className="no-underline">
      {damageLocationShortLabel(hit.location) ?? label}
    </abbr>
  );
}

/** The shooter, target and weapon are already in the heading. */
function InternalLoss({ hit }: { hit: IDemoDamage }) {
  if (!hit.internal) return null;
  return (
    <span className="text-tactical-warning">
      {hit.armor > 0 ? '+' : ''}
      {hit.internal}{' '}
      <abbr
        title="Internal structure"
        aria-label="Internal structure"
        className="no-underline"
      >
        IS
      </abbr>
    </span>
  );
}

function ShotDamage({ hit }: { hit: IDemoDamage }) {
  return (
    <table
      aria-label="Damage by location"
      className={styles.table + ' ' + styles.shot}
    >
      <thead className="sr-only">
        <tr>
          <th scope="col">Loc</th>
          <th scope="col">Armor</th>
          <th scope="col">Internal</th>
          <th scope="col">Total</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <th scope="row">
            <Location hit={hit} />
          </th>
          <td>
            {hit.armor ? (
              <span className="inline-flex items-center gap-[4px]">
                <StepIcon kind={DemoStepKind.Hit} size="control" />
                {hit.armor}
              </span>
            ) : (
              '—'
            )}
          </td>
          <td>{hit.internal ? <InternalLoss hit={hit} /> : '—'}</td>
          <td className="text-tactical-warning">−{hit.armor + hit.internal}</td>
        </tr>
      </tbody>
    </table>
  );
}

interface IDamageRow {
  readonly id: string;
  readonly cause?: string;
  readonly hits: readonly IDemoDamage[];
}

/** Each review can inspect a weapon. At the lock, show each target once. */
function volleyRows(shots: readonly IDemoShot[]): readonly IDamageRow[] {
  const targets = new Map<string, IDemoDamage[]>();
  for (const {
    payload: { targetId },
    applied,
  } of shots) {
    if (!applied) continue;
    const previous = targets.get(targetId);
    if (previous) previous.push(applied);
    else targets.set(targetId, [applied]);
  }
  return Array.from(targets, ([id, contacts]) => ({
    id,
    hits: damageByLocation(contacts),
  }));
}

function damageRows(step: IDemoStep): readonly IDamageRow[] {
  if (step.volley) return volleyRows(step.volley);
  const { melee } = step;
  if (!melee?.attack || !melee.applied) return [];
  const { attack, applied } = melee;
  return demoMeleeLosses(step).map((loss) => ({
    id: loss.unitId,
    cause: loss.self
      ? attack === 'dfa'
        ? 'Landing'
        : 'Collision'
      : attack === 'dfa'
        ? 'Impact'
        : MELEE_NAMES[attack],
    hits: loss.self ? applied.attacker : applied.target,
  }));
}

function LocationLoss({ hit }: { hit: IDemoDamage }) {
  return (
    <span className={styles.hit + ' bg-tactical-text/5'}>
      <span className="text-tactical-text-secondary">
        <Location hit={hit} />
      </span>
      {hit.armor > 0 && <b>{hit.armor}</b>}
      <InternalLoss hit={hit} />
    </span>
  );
}

export function DemoDamageTable({
  step,
}: {
  step: IDemoStep;
}): React.ReactElement | null {
  if (step.shot?.applied) return <ShotDamage hit={step.shot.applied} />;
  const rows = damageRows(step);
  if (!rows.length) return null;
  return (
    <table aria-label="Damage by location" className={styles.table}>
      <thead className="sr-only">
        <tr>
          <th scope="col">Unit</th>
          {step.melee && <th scope="col">Cause</th>}
          <th scope="col">
            {step.melee ? 'Armor' : 'Armor and internal damage'}
          </th>
          <th scope="col">Total</th>
        </tr>
      </thead>
      <tbody className="divide-tactical-border divide-y">
        {rows.map(({ id, cause, hits }) => (
          <tr key={id}>
            <th scope="row">
              <DemoCallsign step={step} id={id} />
            </th>
            {cause && (
              <td
                className={styles.cause + ' text-tactical-text-secondary'}
                title={cause}
              >
                {cause === 'Landing' || cause === 'Collision' ? (
                  <AppIcon
                    size="control"
                    name={cause === 'Landing' ? 'arrow-down' : 'arrow-left'}
                  />
                ) : (
                  <StepIcon kind={DemoStepKind.Melee} size="control" />
                )}
                <span className="sr-only">{cause}</span>
              </td>
            )}
            <td>
              <div className={styles.locations}>
                {hits.map((hit) => (
                  <LocationLoss key={hit.location} hit={hit} />
                ))}
              </div>
            </td>
            <td className="text-tactical-warning">
              −{hits.reduce((sum, hit) => sum + hit.armor + hit.internal, 0)}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
