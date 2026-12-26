import { useState } from 'react';

import type {
  IKeyMoment,
  KeyMomentType,
} from '@/types/simulation-viewer/IKeyMoment';

import { humanLocation } from '@/components/gameplay/damageFeedback';
import { Card } from '@/components/ui';
import { type AppIconName } from '@/components/ui/AppIcon';
import { LogRow, LogSign } from '@/components/ui/Log';
import { KindSign } from '@/components/ui/LogKind';
import { GameSide } from '@/types/gameplay';

/** A unit a moment can name. */
export interface IMomentUnit {
  readonly name: string;
  readonly side: 'Player' | 'Opponent';
}

type MomentUnits = ReadonlyMap<string, IMomentUnit>;

const NO_UNITS: MomentUnits = new Map();

/** The icon of each moment, the word it stands for and its colour. */
const MOMENT_SIGNS: Readonly<
  Record<KeyMomentType, readonly [AppIconName, string, string]>
> = {
  'first-blood': ['first', 'First blood', 'text-red-400'],
  'bv-swing-major': ['chart', 'Major BV swing', 'text-cyan-400'],
  comeback: ['comeback', 'Comeback', 'text-emerald-400'],
  wipe: ['defeat', 'Team eliminated', 'text-red-400'],
  'last-stand': ['last-stand', 'Last stand', 'text-amber-400'],
  'ace-kill': ['award', 'Ace status', 'text-amber-400'],
  'head-shot': ['impact', 'Head hit', 'text-red-400'],
  'ammo-explosion': ['ammo-explosion', 'Ammo explosion', 'text-red-400'],
  'pilot-kill': ['destroyed', 'Pilot killed', 'text-red-400'],
  'critical-engine': ['criticals', 'Engine critical hit', 'text-amber-400'],
  'critical-gyro': ['criticals', 'Gyro critical hit', 'text-amber-400'],
  'alpha-strike': ['weapon', 'Alpha strike', 'text-amber-400'],
  'focus-fire': ['focus-fire', 'Focus fire', 'text-amber-400'],
  'heat-crisis': ['power', 'Heat shutdown', 'text-amber-400'],
  'mobility-kill': ['immobilized', 'Mobility kill', 'text-red-400'],
  'weapons-kill': ['weapon', 'All weapons destroyed', 'text-red-400'],
  'rear-arc-hit': ['firing-arc', 'Rear arc hit', 'text-amber-400'],
  overkill: ['overkill', 'Overkill', 'text-red-400'],
};

const sign = (icon: AppIconName, word: string): React.ReactElement => (
  <LogSign icon={icon} word={word} title={word} />
);

/**
 * The names, numbers and places of a moment, from its data. Nothing when a
 * piece is missing; the row then shows the description.
 */
function momentFacts(
  { type, relatedUnitIds: ids, metadata }: IKeyMoment,
  units: MomentUnits,
): React.ReactNode | undefined {
  const data = (metadata ?? {}) as Record<string, number | string | undefined>;
  const first = units.get(ids[0]);
  const last = units.get(ids[ids.length - 1])?.name;
  // With two or more units the first one did it to the last one.
  const by =
    ids.length < 2 ? null : first === undefined ? undefined : `${first.name} →`;
  const place =
    data.location === undefined
      ? undefined
      : humanLocation(String(data.location));
  const signed = (value: number | string | undefined) =>
    value === undefined
      ? undefined
      : `${Number(value) > 0 ? '+' : ''}${value}%`;

  const facts: Record<KeyMomentType, () => readonly React.ReactNode[]> = {
    'first-blood': () => [
      ids.length < 2 ? null : first?.name,
      sign('destroyed', 'destroyed'),
      last,
    ],
    'bv-swing-major': () => [
      data.swingPercent === undefined ? undefined : `${data.swingPercent}% BV:`,
      signed(data.bvBefore),
      '→',
      signed(data.bvAfter),
    ],
    comeback: () => [
      data.side === undefined
        ? undefined
        : data.side === GameSide.Player
          ? 'Player'
          : 'Opponent',
      data.minRatio === undefined
        ? undefined
        : `· ${Math.round(Number(data.minRatio) * 100)}% BV`,
    ],
    wipe: () => [first?.side, 'wiped out'],
    'last-stand': () => [first?.name, 'vs', ids.length - 1],
    'ace-kill': () => [first?.name, data.kills, sign('destroyed', 'kills')],
    'head-shot': () => [by, last, '· Head', data.damage],
    'ammo-explosion': () => [last, '·', place],
    'pilot-kill': () => [last, '·', data.wounds, sign('wound', 'wounds')],
    'critical-engine': () => [last, sign('engine', 'Engine')],
    'critical-gyro': () => [last, sign('orbit', 'Gyro')],
    'alpha-strike': () => [
      first?.name,
      data.weaponCount === undefined ? undefined : `×${data.weaponCount}`,
    ],
    'focus-fire': () => [data.attackerCount, '→', last],
    'heat-crisis': () => [last, '·', data.heat, sign('flame', 'heat')],
    'mobility-kill': () => [
      last,
      '·',
      data.component === undefined
        ? undefined
        : String(data.component).replace(/_/g, ' '),
    ],
    'weapons-kill': () => [last, sign('destroyed', 'destroyed')],
    'rear-arc-hit': () => [by, last, '· Rear'],
    overkill: () => [
      by,
      last,
      '·',
      place,
      data.damage,
      data.excessMultiplier === undefined
        ? undefined
        : `(${data.excessMultiplier}×)`,
    ],
  };
  const parts = facts[type]();
  if (parts.includes(undefined)) return undefined;
  return parts.map((part, index) => <span key={index}>{part} </span>);
}

export function KeyMomentsCard({
  keyMoments,
  emptyStateDetail,
  units = NO_UNITS,
}: {
  readonly keyMoments: readonly IKeyMoment[];
  readonly emptyStateDetail?: string;
  readonly units?: MomentUnits;
}): React.ReactElement {
  const [showLowerTiers, setShowLowerTiers] = useState(false);
  const tier1Moments = keyMoments.filter((moment) => moment.tier === 1);
  const tier2Moments = keyMoments.filter((moment) => moment.tier === 2);
  const tier3Moments = keyMoments.filter((moment) => moment.tier === 3);
  const initialMoments =
    tier1Moments.length > 0 ? tier1Moments : keyMoments.slice(0, 2);
  const initialMomentIds = new Set(initialMoments.map((moment) => moment.id));
  const hiddenMoments = [...tier2Moments, ...tier3Moments].filter(
    (moment) => !initialMomentIds.has(moment.id),
  );

  return (
    <Card>
      <div className="border-border-theme border-b p-4">
        <h3 className="text-text-theme-primary font-medium">Key Moments</h3>
      </div>
      <div className="space-y-2 p-4">
        {keyMoments.length === 0 ? (
          <div className="space-y-2">
            <p className="text-text-theme-muted text-sm">
              No key moments recorded.
            </p>
            {emptyStateDetail ? (
              <div className="border-border-theme/50 bg-surface-base/30 rounded-lg border p-3">
                <div className="flex items-center gap-2">
                  <span className="bg-surface-raised text-text-theme-secondary rounded px-1.5 py-0.5 text-xs font-bold">
                    End
                  </span>
                  <span className="text-text-theme-muted text-xs">
                    Outcome Event
                  </span>
                </div>
                <p className="text-text-theme-secondary mt-1 text-sm">
                  {emptyStateDetail}
                </p>
              </div>
            ) : null}
          </div>
        ) : (
          <>
            {initialMoments.map((moment) => (
              <KeyMomentRow key={moment.id} moment={moment} units={units} />
            ))}
            {hiddenMoments.length > 0 && (
              <>
                {showLowerTiers ? (
                  hiddenMoments.map((moment) => (
                    <KeyMomentRow
                      key={moment.id}
                      moment={moment}
                      units={units}
                    />
                  ))
                ) : (
                  <button
                    onClick={() => setShowLowerTiers(true)}
                    className="text-text-theme-muted hover:text-text-theme-secondary text-xs underline"
                  >
                    Show {hiddenMoments.length} more moments
                  </button>
                )}
              </>
            )}
          </>
        )}
      </div>
    </Card>
  );
}

function KeyMomentRow({
  moment,
  units,
}: {
  readonly moment: IKeyMoment;
  readonly units: MomentUnits;
}): React.ReactElement {
  const tierStyles = {
    1: {
      container: 'border-amber-700/40 bg-amber-900/20',
      badge: 'bg-amber-600 text-on-accent font-bold',
      text: 'text-text-theme-primary',
    },
    2: {
      container: 'border-border-theme/50 bg-surface-base/30',
      badge: 'bg-surface-raised text-text-theme-primary font-bold',
      text: 'text-text-theme-secondary',
    },
    3: {
      container: 'border-border-theme/30 bg-surface-base/20',
      badge: 'bg-surface-raised text-text-theme-secondary',
      text: 'text-text-theme-muted',
    },
  }[moment.tier];
  const [icon, word, iconClassName] = MOMENT_SIGNS[moment.type];
  const facts = momentFacts(moment, units);

  return (
    <div className={`rounded-lg border p-1 ${tierStyles.container}`}>
      <LogRow
        icon={icon}
        iconClassName={iconClassName}
        iconTitle={word}
        title={moment.description}
        text={
          <span className={`relative ${tierStyles.text}`}>
            {facts === undefined ? (
              moment.description
            ) : (
              // The sentence is read out; the eye gets its short form.
              <>
                <span className="sr-only">{moment.description}</span>
                <span aria-hidden="true">{facts}</span>
              </>
            )}
          </span>
        }
        result={
          <span className="text-text-theme-muted flex items-center gap-1.5 text-xs">
            <span>
              <KindSign kind="turns" word="Turn" /> {moment.turn}
            </span>
            <span
              title={`Tier ${moment.tier}`}
              className={`relative rounded px-1.5 ${tierStyles.badge}`}
            >
              <span className="sr-only">Tier </span>
              {moment.tier}
            </span>
          </span>
        }
      />
    </div>
  );
}
