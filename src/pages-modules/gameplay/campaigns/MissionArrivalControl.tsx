import { Select } from '@/components/ui';
import { Disclosure } from '@/components/ui/Disclosure';

const LATER = 'later';

export const arrivalChoiceWords = (later: boolean): string =>
  later ? 'Other Forces Arrive Later' : 'All Forces Start on the Map';

/** One line where the host of a co-op battle chooses who starts on the map. */
export function MissionArrivalControl({
  later,
  allowed,
  rolled,
  disabled,
  onChange,
}: {
  readonly later: boolean;
  /** The campaign's option lets reinforcements arrive later. */
  readonly allowed: boolean;
  /** Forces have rolled for this battle, so the choice stands. */
  readonly rolled: boolean;
  readonly disabled: boolean;
  readonly onChange: (later: boolean) => void;
}): React.ReactElement {
  return (
    <Disclosure
      title={`Arrival · ${arrivalChoiceWords(later)}`}
      className="border-border-theme-subtle max-w-xl rounded border"
      data-testid="coop-mission-arrival"
    >
      <Select
        id="coop-arrival"
        aria-label="Arrival"
        variant="compact"
        disabled={disabled || rolled || !allowed}
        value={later ? LATER : ''}
        onChange={(event) => onChange(event.target.value === LATER)}
        options={[
          { value: '', label: arrivalChoiceWords(false) },
          { value: LATER, label: arrivalChoiceWords(true) },
        ]}
        description={
          <span className="text-sm">
            {!allowed
              ? 'The campaign option Reinforcements Arrive Later is off.'
              : rolled
                ? 'Forces have already rolled for this battle, so the choice stands.'
                : "Only the company of the battle's force starts on the map. Each other force rolls once when you launch, and may be late, turned back or caught."}
          </span>
        }
      />
    </Disclosure>
  );
}
