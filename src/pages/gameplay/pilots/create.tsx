import { useRouter } from 'next/router';
import { useState } from 'react';

import { PilotCreationWizard } from '@/components/pilots/PilotCreationWizard';
import { PageLayout } from '@/components/ui';

/** The page under the creation wizard; leaving the wizard leaves the page. */
export default function CreatePilotPage(): React.ReactElement {
  const router = useRouter();
  const [isWizardOpen, setIsWizardOpen] = useState(true);

  // Closed first, so that nothing can be pressed while the route loads.
  const leave = (path: string) => {
    setIsWizardOpen(false);
    router.push(path);
  };

  return (
    <PageLayout
      title="Create Pilot"
      subtitle="Add a new MechWarrior to your roster"
      backLink="/gameplay/pilots"
      backLabel="Back to Roster"
    >
      <PilotCreationWizard
        isOpen={isWizardOpen}
        onClose={() => leave('/gameplay/pilots')}
        // `?creating=1` opens the detail page's abilities in creation flow, so
        // origin-only picks and flaws can still change. A statblock pilot has
        // no detail page.
        onCreated={(pilotId) =>
          leave(
            pilotId
              ? `/gameplay/pilots/${pilotId}?creating=1`
              : '/gameplay/pilots',
          )
        }
      />
    </PageLayout>
  );
}
