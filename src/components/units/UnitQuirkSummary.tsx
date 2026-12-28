import { Card, CardSection } from '@/components/ui';
import { Button } from '@/components/ui/Button';

import { describeQuirk, describeWeaponKey } from './quirkPresentation';

interface IUnitQuirkSummaryProps {
  readonly quirks?: readonly string[];
  readonly weaponQuirks?: Readonly<Record<string, readonly string[]>>;
  /** Names a weapon key that is not a unit file's, such as a battle's mount. */
  readonly weaponLabel?: (key: string) => string | undefined;
  readonly className?: string;
  /** A battle sheet keeps these secondary facts in a disclosure. */
  readonly collapsible?: boolean;
  /** Offers a Remove button on each unit quirk. */
  readonly onRemove?: (index: number) => void;
  /** Offers a Remove button on each weapon quirk. */
  readonly onRemoveWeapon?: (key: string, index: number) => void;
  /** Controls below the lists; the card then shows even with no quirks. */
  readonly children?: React.ReactNode;
}

/** Good and bad are told apart by colour and by the word. */
const TONES = {
  good: {
    label: 'Good',
    stripe: 'border-emerald-400',
    fill: 'bg-emerald-500/15',
    chip: 'bg-emerald-400 text-black',
  },
  bad: {
    label: 'Bad',
    stripe: 'border-red-400',
    fill: 'bg-red-500/15',
    chip: 'bg-red-400 text-black',
  },
  unknown: {
    label: 'Unknown',
    stripe: 'border-slate-400',
    fill: 'bg-slate-500/15',
    chip: 'bg-slate-300 text-black',
  },
} as const;

function QuirkRows({
  ids,
  onRemove,
  owner,
  embedded,
}: {
  readonly ids: readonly string[];
  readonly onRemove?: (index: number) => void;
  /** The weapon, so two weapons' Remove buttons read apart. */
  readonly owner?: string;
  readonly embedded: boolean;
}) {
  return (
    <ul className="min-w-0 space-y-1">
      {ids.map((id, index) => {
        const { name, isPositive, effect } = describeQuirk(id);
        const tone =
          TONES[
            isPositive === undefined ? 'unknown' : isPositive ? 'good' : 'bad'
          ];
        return (
          <li
            key={index}
            data-tone={tone.label}
            className={`rounded-r-tag min-w-0 border-l-4 px-2 py-1 [overflow-wrap:anywhere] ${tone.stripe} ${embedded ? 'bg-tactical-surface-raised' : tone.fill}`}
          >
            <span className="flex flex-wrap items-center gap-2">
              <span className="text-text-theme-primary text-sm font-semibold">
                {name}
              </span>
              <span
                className={
                  embedded
                    ? 'text-text-theme-secondary ml-auto text-xs font-semibold'
                    : `rounded-tag px-2 text-xs font-semibold ${tone.chip}`
                }
              >
                {tone.label}
              </span>
            </span>
            <span className="text-text-theme-secondary block text-xs">
              {effect}
            </span>
            {onRemove && (
              <Button
                variant="secondary"
                className="mt-1"
                aria-label={`Remove ${name}${owner ? ` from ${owner}` : ''}`}
                onClick={() => onRemove(index)}
              >
                Remove
              </Button>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** Read-only quirks of a unit and of its mounted weapons, in words. */
export function UnitQuirkSummary({
  quirks,
  weaponQuirks,
  weaponLabel,
  className,
  collapsible,
  onRemove,
  onRemoveWeapon,
  children,
}: IUnitQuirkSummaryProps): React.ReactElement | null {
  const weaponRows = Object.entries(weaponQuirks ?? {}).filter(
    ([, ids]) => ids.length > 0,
  );
  const hasUnitQuirks = quirks != null && quirks.length > 0;
  if (!hasUnitQuirks && weaponRows.length === 0 && !children) return null;

  const contents = (
    <>
      {hasUnitQuirks && (
        <QuirkRows ids={quirks} onRemove={onRemove} embedded={!!collapsible} />
      )}
      {weaponRows.length > 0 && (
        <div className={hasUnitQuirks ? 'mt-4 min-w-0' : 'min-w-0'}>
          <h4 className="text-text-theme-primary mb-2 text-sm font-semibold">
            Weapon Quirks
          </h4>
          <ul aria-label="Weapon quirks" className="min-w-0 space-y-3">
            {weaponRows.map(([key, ids]) => {
              const label = weaponLabel?.(key) ?? describeWeaponKey(key);
              return (
                <li key={key} className="min-w-0">
                  <p className="text-text-theme-secondary mb-1 text-xs font-normal [overflow-wrap:anywhere]">
                    {label}
                  </p>
                  <QuirkRows
                    ids={ids}
                    owner={label}
                    embedded={!!collapsible}
                    onRemove={
                      onRemoveWeapon && ((index) => onRemoveWeapon(key, index))
                    }
                  />
                </li>
              );
            })}
          </ul>
        </div>
      )}
      {children}
    </>
  );
  return collapsible ? (
    <details className={className}>
      <summary className="text-tactical-text-strong focus-visible:outline-tactical-primary min-h-11 cursor-pointer content-center text-sm font-semibold focus-visible:outline-2 focus-visible:-outline-offset-2 md:pointer-fine:min-h-8">
        Quirks
      </summary>
      {contents}
    </details>
  ) : (
    <Card variant="dark" className={className}>
      <CardSection title="Quirks" />
      {contents}
    </Card>
  );
}
