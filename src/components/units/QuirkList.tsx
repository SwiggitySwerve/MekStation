import { describeQuirk, describeWeaponKey } from './quirkPresentation';

export interface IUnitQuirkSummaryProps {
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
  },
  bad: {
    label: 'Bad',
    stripe: 'border-red-400',
  },
  unknown: {
    label: 'Unknown',
    stripe: 'border-edge-press',
  },
} as const;

type RemoveControl = (label: string, remove: () => void) => React.ReactNode;

function QuirkRows({
  renderRemove,
  ids,
  onRemove,
  owner,
  embedded,
}: {
  readonly ids: readonly string[];
  readonly renderRemove?: RemoveControl;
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
            className={`rounded-r-tag min-w-0 border-l-4 px-2 py-1 [overflow-wrap:anywhere] ${tone.stripe} `}
          >
            <span className="flex flex-wrap items-center gap-2">
              <span className="text-text-theme-primary text-sm font-semibold">
                {name}
              </span>
              <span
                data-quirk-kind=""
                className={
                  embedded
                    ? 'text-text-theme-secondary ml-auto text-xs font-semibold'
                    : 'rounded-tag px-2 text-xs font-semibold'
                }
              >
                {tone.label}
              </span>
            </span>
            <span className="text-text-theme-secondary block text-xs">
              {effect}
            </span>
            {onRemove &&
              renderRemove?.(
                `Remove ${name}${owner ? ` from ${owner}` : ''}`,
                () => onRemove(index),
              )}
          </li>
        );
      })}
    </ul>
  );
}

/** Read-only quirks of a unit and of its mounted weapons, in words. */
export function QuirkList({
  quirks,
  weaponQuirks,
  weaponLabel,
  className,
  collapsible = true,
  wrap,
  renderRemove,
  onRemove,
  onRemoveWeapon,
  children,
}: IUnitQuirkSummaryProps & {
  readonly renderRemove?: RemoveControl;
  readonly wrap?: (content: React.ReactNode) => React.ReactElement;
}): React.ReactElement | null {
  const weaponRows = Object.entries(weaponQuirks ?? {}).filter(
    ([, ids]) => ids.length > 0,
  );
  const hasUnitQuirks = quirks != null && quirks.length > 0;
  if (!hasUnitQuirks && weaponRows.length === 0 && !children) return null;

  const contents = (
    <>
      {hasUnitQuirks && (
        <QuirkRows
          renderRemove={renderRemove}
          ids={quirks}
          onRemove={onRemove}
          embedded={!!collapsible}
        />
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
                    renderRemove={renderRemove}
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
  if (wrap && !collapsible) return wrap(contents);
  return (
    <details className={className}>
      <summary className="text-tactical-text-strong focus-visible:outline-tactical-primary min-h-11 cursor-pointer content-center text-sm font-semibold focus-visible:outline-2 focus-visible:-outline-offset-2 md:pointer-fine:min-h-8">
        Quirks
      </summary>
      {contents}
    </details>
  );
}
