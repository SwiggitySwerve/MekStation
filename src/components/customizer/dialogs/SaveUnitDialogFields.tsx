import type { ChangeEvent, ReactElement } from 'react';

import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';

export function SaveDialogFields({
  chassis,
  isSaving,
  handleAutoSuggest,
  handleChassisChange,
  handleVariantChange,
  hasConflict,
  inputConflictClass,
  variant,
}: {
  chassis: string;
  isSaving: boolean;
  handleAutoSuggest: () => void;
  handleChassisChange: (event: ChangeEvent<HTMLInputElement>) => void;
  handleVariantChange: (event: ChangeEvent<HTMLInputElement>) => void;
  hasConflict: boolean;
  inputConflictClass: string;
  variant: string;
}): ReactElement {
  return (
    <>
      <Input
        variant="compact"
        label="Chassis Name"
        id="chassis"
        type="text"
        value={chassis}
        disabled={isSaving}
        onChange={handleChassisChange}
        placeholder="e.g., Atlas, Timber Wolf"
        className={inputConflictClass}
      />

      <div className="flex items-end gap-2">
        <Input
          variant="compact"
          label="Variant Designation"
          id="variant"
          type="text"
          value={variant}
          disabled={isSaving}
          onChange={handleVariantChange}
          placeholder="e.g., AS7-D, Prime"
          className={inputConflictClass}
        />
        {hasConflict && (
          <Button
            type="button"
            size="compact"
            onClick={handleAutoSuggest}
            disabled={isSaving}
            title="Suggest unique name"
          >
            Suggest
          </Button>
        )}
      </div>
    </>
  );
}
