/** The generated map being fought on, named beside the sandbox panel's title. */
import React from 'react';

import { readSandboxSetup } from '@/lib/sandbox/sandboxSetup';

export function SandboxMapName(): React.ReactElement | null {
  const map = readSandboxSetup()?.map;
  return map?.kind === 'generated' ? (
    <span>{`Map ${map.recipe.seed}`}</span>
  ) : null;
}
