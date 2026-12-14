/**
 * Routed tabs share the workbench's current design. A component rendered on
 * its own still has a unit store, so only that case needs a local calculation.
 *
 * @spec openspec/specs/unit-info-banner/spec.md
 */
import React, { createContext, useContext } from 'react';

import {
  useOverviewBuildSummary,
  type OverviewBuildSummaryData,
} from '../tabs/overview/useOverviewBuildSummary';

export const MechBuildContext = createContext<OverviewBuildSummaryData | null>(
  null,
);

interface IBuildReaderProps {
  children: (build: OverviewBuildSummaryData) => React.ReactElement;
}

function StandaloneBuild({ children }: IBuildReaderProps) {
  const build = useOverviewBuildSummary();
  return children(build);
}

export function WithMechBuild({
  children,
}: IBuildReaderProps): React.ReactElement {
  const build = useContext(MechBuildContext);
  return build ? (
    children(build)
  ) : (
    <StandaloneBuild>{children}</StandaloneBuild>
  );
}
