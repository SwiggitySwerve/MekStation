import {
  SkeletonText,
  SkeletonFormSection,
} from '@/components/common/SkeletonLoader';
import { PageLayout } from '@/components/ui';

export function PilotDetailSkeleton(): React.ReactElement {
  return (
    <PageLayout
      title="Loading..."
      backLink="/gameplay/pilots"
      backLabel="Back to Roster"
    >
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <SkeletonFormSection title="Combat Skills">
            <div className="space-y-4">
              <SkeletonText width="w-full" />
              <SkeletonText width="w-3/4" />
            </div>
          </SkeletonFormSection>
        </div>
        <SkeletonFormSection title="Career Statistics">
          <div className="space-y-3">
            {[1, 2, 3, 4, 5, 6].map((i) => (
              <div key={i} className="flex justify-between">
                <SkeletonText width="w-20" />
                <SkeletonText width="w-12" />
              </div>
            ))}
          </div>
        </SkeletonFormSection>
      </div>
    </PageLayout>
  );
}
