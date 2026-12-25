import React from 'react';

import { Notice } from '@/components/ui/Notice';

import { formatValidationMessage } from '../shared/validationMessageFormatting';

interface ValidationPanelProps {
  errors: { ruleId: string; message: string }[];
}

export function ValidationPanel({
  errors,
}: ValidationPanelProps): React.ReactElement | null {
  if (errors.length === 0) return null;

  return (
    <Notice
      title="Construction Errors"
      className="mt-4"
      data-testid="aerospace-validation-errors"
    >
      <ul className="space-y-1">
        {errors.map((err) => (
          // One rule can report several times, each with its own message.
          <li
            key={`${err.ruleId}: ${err.message}`}
            className="flex items-start gap-2 text-xs"
          >
            <span className="shrink-0 font-mono text-red-400">
              [{err.ruleId}]
            </span>
            <span>{formatValidationMessage(err.message)}</span>
          </li>
        ))}
      </ul>
    </Notice>
  );
}
