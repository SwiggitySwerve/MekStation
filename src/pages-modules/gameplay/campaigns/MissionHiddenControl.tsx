import { Select } from '@/components/ui';
import { Disclosure } from '@/components/ui/Disclosure';
import { HIDDEN_INFORMATION_OPTIONS } from '@/utils/gameplay/hiddenInformation';

/** One line where the host of a co-op mission can hide the enemy. */
export function MissionHiddenControl({
  hidden,
  disabled,
  onChange,
}: {
  /** A value of the Hidden Information options; empty for off. */
  readonly hidden: string;
  readonly disabled: boolean;
  readonly onChange: (hidden: string) => void;
}): React.ReactElement {
  return (
    <Disclosure
      title={`Hidden Information · ${hidden ? 'On' : 'Off'}`}
      className="border-border-theme-subtle max-w-xl rounded border"
      data-testid="coop-mission-hidden"
    >
      <Select
        id="coop-hidden-information"
        aria-label="Hidden Information"
        variant="compact"
        disabled={disabled}
        value={hidden}
        onChange={(event) => onChange(event.target.value)}
        options={[...HIDDEN_INFORMATION_OPTIONS]}
        description={
          <span className="text-sm">
            When on, the enemy stays hidden until one of your units sees it.
            While such a battle runs, it cannot be rewound. If you deploy
            nothing, you see everything and can reveal units and correct values;
            otherwise nobody can correct the battle. If the battle is fought
            again, the enemy can be the same.
          </span>
        }
      />
    </Disclosure>
  );
}
