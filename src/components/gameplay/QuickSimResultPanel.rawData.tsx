import React, { useCallback, useState } from 'react';

import type { IBatchResult } from '@/types/simulation/QuickResolveResultTypes';

import { Disclosure } from '@/components/ui/Disclosure';

interface RawDataSectionProps {
  result: IBatchResult;
}

function RawDataSection({ result }: RawDataSectionProps): React.ReactElement {
  const [copied, setCopied] = useState(false);

  const handleCopy = useCallback(() => {
    const seed = String(result.baseSeed);
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(seed).then(() => {
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      });
    }
  }, [result.baseSeed]);

  return (
    <Disclosure title="Raw Data" data-testid="raw-data-section">
      <div className="text-text-theme-secondary grid grid-cols-1 gap-3 text-xs sm:grid-cols-3">
        <div>
          <div className="text-text-theme-muted">Total runs</div>
          <div className="text-text-theme-primary text-card">
            {result.totalRuns}
          </div>
        </div>
        <div>
          <div className="text-text-theme-muted">Errored runs</div>
          <div className="text-text-theme-primary text-card">
            {result.erroredRuns}
          </div>
        </div>
        <div className="flex flex-col gap-1">
          <span className="text-text-theme-muted">Base seed</span>
          <div className="flex items-center gap-2">
            <code className="bg-surface-base text-text-theme-primary rounded-tag px-2 py-0.5 font-mono text-sm">
              {result.baseSeed}
            </code>
            <button
              type="button"
              onClick={handleCopy}
              className="border-edge-press text-text-theme-primary hover:bg-surface-raised rounded-control border px-2 py-0.5 text-xs"
              data-testid="copy-seed-btn"
            >
              {copied ? 'Copied' : 'Copy seed'}
            </button>
          </div>
        </div>
      </div>
    </Disclosure>
  );
}

export { RawDataSection };
