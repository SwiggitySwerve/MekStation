/** Stands where a battle would start while nobody can tell whether it runs. */
import { Button, Notice } from '@/components/ui';

export function UncheckedBattleNotice({
  onRetry,
}: {
  readonly onRetry: () => void;
}): React.ReactElement {
  return (
    <Notice
      tone="warning"
      className="w-full"
      action={<Button onClick={onRetry}>Try Again</Button>}
    >
      MekStation could not check whether this battle is already running.
    </Notice>
  );
}
