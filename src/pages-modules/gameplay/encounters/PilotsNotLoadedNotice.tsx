import type { IForce } from '@/types/force';

import { Button, Notice } from '@/components/ui';
import {
  PILOTS_NOT_LOADED,
  pilotsLoaded,
} from '@/lib/battle-session/assignedPilot';
import { usePilotSelector } from '@/stores/usePilotStore';

/** Whether a pilot of these forces is missing, so their battle cannot start. */
export function usePilotsMissing(
  ...forces: readonly (IForce | undefined)[]
): boolean {
  const pilots = usePilotSelector((state) => state.pilots);
  return forces.some(
    (force) =>
      !pilotsLoaded(force, (id) => pilots.find((pilot) => pilot.id === id)),
  );
}

/** Says why no battle can start, with a button that loads the pilots again. */
export function PilotsNotLoadedNotice({
  className,
}: {
  readonly className?: string;
}): React.ReactElement {
  const loading = usePilotSelector((state) => state.isLoading);
  const loadPilots = usePilotSelector((state) => state.loadPilots);
  return (
    <Notice
      className={className}
      data-testid="pilots-not-loaded"
      action={
        <Button isLoading={loading} onClick={() => void loadPilots()}>
          Try Again
        </Button>
      }
    >
      {PILOTS_NOT_LOADED}
    </Notice>
  );
}
