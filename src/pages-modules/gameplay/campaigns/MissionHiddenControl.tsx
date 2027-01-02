import type { FogDetail } from '@/types/gameplay/FogView';

import { Select } from '@/components/ui';
import { Disclosure } from '@/components/ui/Disclosure';
import {
  HIDDEN_INFORMATION_OPTIONS,
  hiddenInformationOf,
} from '@/utils/gameplay/hiddenInformation';

const SIGHT: Record<FogDetail, string> = {
  contact:
    'Each side sees the positions of enemies it spots. Unit details stay hidden.',
  identified:
    'After a phase in sight, you learn an enemy’s design and approximate armor.',
  exact:
    'Each side sees the enemies it spots. Each phase in sight reveals more, up to the full record sheet.',
};

/** The same for a guest, who cannot change it; nothing while all is open. */
export function MissionHiddenWords({
  hidden,
}: {
  readonly hidden: string;
}): React.ReactElement | null {
  const { fogDetail } = hiddenInformationOf(hidden);
  return fogDetail ? (
    <p
      data-testid="coop-guest-hidden"
      className="border-edge-box text-text-theme-secondary rounded-control border px-3 py-2 text-sm"
    >
      Hidden Information · {SIGHT[fogDetail]}
    </p>
  ) : null;
}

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
  const { fogDetail } = hiddenInformationOf(hidden);
  return (
    <Disclosure
      title={
        <span>
          Hidden Information
          <span className="group-open:hidden">
            {' '}
            · {fogDetail ? 'On' : 'Off'}
          </span>
        </span>
      }
      frame="box"
      className="group"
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
          fogDetail && (
            <span className="block space-y-1 text-sm">
              <span className="block">
                <strong>Sight</strong> · {SIGHT[fogDetail]}
              </span>
              <span className="block">
                <strong>Game Master</strong> · Only the host in Command HQ can
                reveal units, correct mistakes and rewind the battle.
              </span>
              <span className="block">
                <strong>Rematch</strong> · You may face the same enemy again.
              </span>
            </span>
          )
        }
      />
    </Disclosure>
  );
}
