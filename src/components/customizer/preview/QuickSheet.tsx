/**
 * The phone reading view. Only the explicit Paper view mounts a canvas.
 * @spec openspec/specs/record-sheet-export/spec.md
 */
import React, { useMemo } from 'react';

import type { IRecordSheetEquipment } from '@/types/printing';

import { assertPrintableArmor } from '@/services/printing/recordsheet/armorValueGuard';
import { squadCapabilityText } from '@/services/printing/svgRecordSheetRenderer/battlearmor/bindings';
import { smallUnitEquipmentName } from '@/utils/construction/smallUnitEquipmentName';
import { logger } from '@/utils/logger';

import {
  quickSheetBays,
  quickSheetIdentity,
  quickSheetItemDetail,
  quickSheetProtection,
  quickSheetSubtitle,
  quickSheetVitals,
  type IProtectionLine,
  type QuickSheetData,
  type SheetFact,
} from './quickSheetFacts';
import { RecordSheetActionError } from './RecordSheetActionError';
import { recordSheetIssue } from './recordSheetIssue';

const sectionTitle =
  'text-text-theme-secondary text-xs font-semibold tracking-wider uppercase';
const split = 'border-border-theme-subtle border-t';
const row = 'flex min-w-0 items-baseline justify-between gap-2 py-1.5';

function FactList({
  facts,
}: {
  facts: readonly SheetFact[];
}): React.ReactElement {
  return (
    <dl className="divide-border-theme-subtle divide-y">
      {facts.map(([label, value], index) => (
        <div key={index} className={row}>
          <dt className="text-text-theme-secondary max-w-[45%] shrink-0">
            {label}
          </dt>
          <dd className="min-w-0 text-right font-medium">
            {value ?? 'Unavailable'}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function Protection({
  entries,
  type,
}: {
  entries: readonly IProtectionLine[];
  type?: string;
}): React.ReactElement | null {
  if (!entries.length) return null;
  const structure = entries.some((entry) => entry.structure !== undefined);
  const rear = entries.some((entry) => entry.rear !== undefined);
  // At enlarged text sizes put the location above its values. Keep the
  // same column headers, row headers and numeric alignment on every row.
  const protectionRow = `@max-[17rem]:grid @max-[17rem]:items-baseline @max-[17rem]:[&>:first-child]:col-span-full @max-[17rem]:[&>*]:pl-0 ${
    rear
      ? '@max-[17rem]:grid-cols-[1fr_0.8fr_1.3fr]'
      : '@max-[17rem]:grid-cols-2'
  }`;
  return (
    <section className="pt-4">
      <div className="mb-1 flex flex-wrap items-baseline justify-between gap-x-2">
        <h3 className={sectionTitle}>
          {structure ? 'Armor & Structure' : 'Armor'}
        </h3>
        {type && (
          <span className="text-text-theme-secondary text-xs">{type}</span>
        )}
      </div>
      {structure ? (
        <table className="w-full text-right @max-[17rem]:block">
          <thead className="text-text-theme-secondary text-xs @max-[17rem]:block">
            <tr className={protectionRow}>
              <th scope="col" className="py-1 text-left font-normal">
                Location
              </th>
              <th scope="col" className="pl-2 font-normal">
                Armor
              </th>
              {rear && (
                <th scope="col" className="pl-2 font-normal">
                  Rear
                </th>
              )}
              <th scope="col" className="pl-2 font-normal">
                Structure
              </th>
            </tr>
          </thead>
          <tbody className="@max-[17rem]:block">
            {entries.map((entry) => (
              <tr key={entry.label} className={`${split} ${protectionRow}`}>
                <th scope="row" className="py-1 text-left font-normal">
                  {entry.label}
                </th>
                <td className="pl-2 font-semibold">{entry.armor}</td>
                {rear && <td className="pl-2">{entry.rear ?? '—'}</td>}
                <td className="pl-2">{entry.structure ?? '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <dl className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,8.25rem),1fr))] gap-x-5">
          {entries.map((entry) => (
            <div key={entry.label} className={`${split} ${row}`}>
              <dt>{entry.label}</dt>
              <dd className="font-semibold">{entry.armor}</dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}

function Inventory({
  data,
}: {
  data: QuickSheetData;
}): React.ReactElement | null {
  if (data.unitType === 'infantry') {
    const {
      platoonComposition,
      primaryWeapon,
      secondaryWeapons,
      fieldGun,
      armorKit,
    } = data;
    return (
      <section className="pt-4">
        <h3 className={sectionTitle}>Platoon</h3>
        <FactList
          facts={[
            [
              'Squads',
              `${platoonComposition.squads} × ${platoonComposition.troopersPerSquad}`,
            ],
            ['Armor Kit', armorKit],
            ['Primary', smallUnitEquipmentName(primaryWeapon.name)],
            ...secondaryWeapons.map(
              (item): SheetFact => [
                'Secondary',
                [
                  smallUnitEquipmentName(item.name),
                  item.count === undefined
                    ? undefined
                    : item.count + ' per squad',
                ]
                  .filter(Boolean)
                  .join(' · '),
              ],
            ),
            ...(fieldGun
              ? [
                  [
                    'Field Guns',
                    `${fieldGun.count} × ${fieldGun.name}`,
                  ] as const,
                ]
              : []),
          ]}
        />
      </section>
    );
  }
  if (data.unitType === 'battlearmor') {
    const capabilities = squadCapabilityText(data);
    const arms = data.manipulators;
    const facts: SheetFact[] = [];
    if (capabilities) facts.push(['Capabilities', capabilities]);
    if (arms.left !== 'None' || arms.right !== 'None') {
      facts.push(['Left Arm', arms.left], ['Right Arm', arms.right]);
    }
    return (
      <>
        {facts.length > 0 && (
          <section className="pt-4">
            <h3 className={sectionTitle}>Squad</h3>
            <FactList facts={facts} />
          </section>
        )}
        <EquipmentTable equipment={data.equipment} />
      </>
    );
  }
  if (data.unitType === 'capital') {
    return (
      <section className="pt-4">
        <h3 className={sectionTitle}>Bays</h3>
        <FactList facts={quickSheetBays(data)} />
        {data.transport.length > 0 && (
          <>
            <h3 className={`${sectionTitle} mt-3`}>Transport</h3>
            <FactList
              facts={data.transport.map(({ label, count, detail }) => [
                label,
                detail ? (count > 1 ? `${count} × ${detail}` : detail) : count,
              ])}
            />
          </>
        )}
      </section>
    );
  }
  return <EquipmentTable equipment={data.equipment} />;
}

function EquipmentTable({
  equipment,
}: {
  equipment?: readonly IRecordSheetEquipment[];
}): React.ReactElement | null {
  if (!equipment?.length) return null;
  return (
    <section className="pt-4">
      <table className="w-full text-left">
        <thead>
          <tr
            className={`${sectionTitle} [overflow-wrap:normal] @max-[17rem]:tracking-normal @max-[17rem]:normal-case`}
          >
            <th scope="col" className="pb-1 font-semibold">
              Equipment
            </th>
            <th scope="col" className="pb-1 pl-3 text-right font-semibold">
              Location
            </th>
          </tr>
        </thead>
        <tbody>
          {equipment.map((item, index) => {
            const detail = quickSheetItemDetail(item);
            return (
              <tr className={split} key={index}>
                <th scope="row" className="py-1.5 font-normal">
                  {item.quantity > 1 ? `${item.quantity} × ` : ''}
                  {item.name}
                  {detail && (
                    <span className="text-text-theme-secondary block text-xs">
                      {detail}
                    </span>
                  )}
                </th>
                <td className="text-text-theme-secondary py-1.5 pl-3 text-right align-top">
                  {item.location || item.locationAbbr || '—'}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}

export type ReadQuickSheet = () => QuickSheetData | null;

/** Read once per live unit projection. Failed and pending data never reuse another unit's sheet. */
export function QuickSheet({
  readSheet,
}: {
  readSheet: ReadQuickSheet;
}): React.ReactElement {
  const [attempt, retry] = React.useReducer((value: number) => value + 1, 0);
  const result = useMemo(() => {
    try {
      const data = readSheet();
      if (!data) return null;
      assertPrintableArmor(data);
      return {
        data,
        identity: quickSheetIdentity(data),
        subtitle: quickSheetSubtitle(data),
        vitals: quickSheetVitals(data),
        entries: quickSheetProtection(data),
      };
    } catch (error) {
      return { issue: recordSheetIssue(error, 'quick'), error, attempt };
    }
  }, [readSheet, attempt]);
  React.useEffect(() => {
    if (result?.issue)
      logger.warn('Could not read the Quick Sheet', {
        attempt: result.attempt + 1,
        error: result.error,
      });
  }, [result]);

  if (!result)
    return (
      <p role="status" className="p-4">
        Loading record sheet…
      </p>
    );
  if (result.issue)
    return (
      <div className="min-h-0 overflow-y-auto p-3">
        <RecordSheetActionError
          issue={result.issue}
          retryLabel="Retry Quick Sheet"
          onRetry={retry}
        />
      </div>
    );
  const { data, identity, subtitle, vitals, entries } = result;
  const armorType =
    data.unitType === 'mech'
      ? `Type · ${data.armor.type}`
      : (data.unitType === 'battlearmor' || data.unitType === 'capital') &&
          data.armorType
        ? `Type · ${data.armorType}`
        : data.unitType === 'vehicle' || data.unitType === 'aerospace'
          ? data.barRating !== undefined
            ? `BAR · ${data.barRating}`
            : `Type · ${data.armorType}`
          : undefined;
  return (
    <section
      aria-label="Quick Sheet"
      data-testid="preview-quick-sheet"
      tabIndex={0}
      className="text-text-theme-primary focus-visible:outline-accent @container min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain px-[16px] pt-[16px] pb-6 text-left text-sm leading-5 [overflow-wrap:anywhere] tabular-nums focus-visible:outline-2 focus-visible:-outline-offset-2"
    >
      <header className="grid grid-cols-[minmax(0,1fr)_fit-content(36%)] items-start gap-x-[12px] gap-y-[4px] @max-[17rem]:grid-cols-1">
        <h2 className="text-lg leading-tight font-semibold">{identity.name}</h2>
        <dl className="row-span-2 text-right @max-[17rem]:row-span-1 @max-[17rem]:flex @max-[17rem]:items-baseline @max-[17rem]:gap-x-[8px] @max-[17rem]:text-left">
          <dt className={sectionTitle}>{identity.bvLabel}</dt>
          <dd
            className={`leading-6 font-semibold ${data.header.battleValue === undefined ? 'text-sm' : 'text-lg'}`}
          >
            {identity.bv}
          </dd>
        </dl>
        <p className="text-text-theme-secondary text-[0.8125rem] leading-snug">
          {subtitle}
        </p>
        {data.unitType === 'capital' && (
          <p className="text-text-theme-secondary text-xs">Read-only</p>
        )}
      </header>
      <dl className="bg-surface-raised border-border-theme-subtle mt-[12px] grid grid-cols-[repeat(auto-fit,minmax(min(50%,max(33%,5rem)),1fr))] gap-y-[12px] rounded-md border px-[8px] py-[10px]">
        {vitals.map(([label, value]) => (
          <div className="min-w-0 px-[6px]" key={label}>
            <dt className="text-text-theme-secondary text-xs">{label}</dt>
            <dd className="mt-0.5 text-base leading-5 font-semibold">
              {value ?? '—'}
            </dd>
          </div>
        ))}
      </dl>
      <Protection entries={entries} type={armorType} />
      <Inventory data={data} />
    </section>
  );
}
