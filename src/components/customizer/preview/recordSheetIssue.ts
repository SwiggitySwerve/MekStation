/**
 * Keep diagnostic details in the logger. The same drawing failure should
 * have the same remedy in Preview, Print and Download.
 * @spec openspec/specs/record-sheet-export/spec.md
 */
import { ServiceError } from '@/services/common/errors';
import { RecordSheetArmorValueError } from '@/services/printing/recordsheet/armorValueGuard';
import { UnsupportedUnitTypeError } from '@/types/printing';

export interface IRecordSheetIssue {
  readonly message: string;
  readonly retryable: boolean;
  /** The same source or drawing is required by Print and PDF. */
  readonly blocksExport: boolean;
  /** A listed pattern failed. Only the biped editor can opt into drawing it. */
  readonly canDrawDots?: boolean;
}

type SheetAction = 'quick' | 'paper' | 'export' | 'print';

const actionMessages: Record<SheetAction, string> = {
  quick: 'Could not read the Quick Sheet.',
  paper: 'Could not draw the record sheet.',
  export: 'Could not create the PDF.',
  print: 'Could not print the record sheet.',
};

function sharedIssue(message: string, retryable = false): IRecordSheetIssue {
  return { message, retryable, blocksExport: true };
}

export function recordSheetIssue(
  error: unknown,
  action: SheetAction,
): IRecordSheetIssue {
  if (error instanceof RecordSheetArmorValueError) {
    return sharedIssue(`Check the armor points for ${error.location}.`);
  }
  if (error instanceof UnsupportedUnitTypeError) {
    return sharedIssue('This unit type has no supported record sheet.');
  }
  if (error instanceof ServiceError) {
    const kind = error.details?.diagram;
    const diagram =
      kind === 'armor' || kind === 'structure'
        ? kind + ' diagram'
        : 'record sheet';
    switch (error.code) {
      case 'DIAGRAM_UNAVAILABLE':
        return {
          ...sharedIssue(`Could not load the ${diagram}.`, true),
          canDrawDots: true,
        };
      case 'DIAGRAM_INVALID':
        return typeof error.details?.path === 'string'
          ? {
              ...sharedIssue(`The ${diagram} is incomplete.`),
              canDrawDots: true,
            }
          : sharedIssue(
              `The ${diagram} is incomplete. Report the unit name and paper size.`,
            );
      case 'ASSET_LOAD_ERROR':
        return sharedIssue(
          'Paper template unavailable. Check your connection and retry.',
          true,
        );
      case 'SHEET_UNIT_UNAVAILABLE':
        return sharedIssue(
          'Could not load this unit. Reopen it from the library.',
          true,
        );
      case 'PRINT_WINDOW_BLOCKED':
        return {
          message: 'Could not open print window. Allow pop-ups for MekStation.',
          retryable: true,
          blocksExport: false,
        };
    }
  }
  return {
    message: actionMessages[action],
    retryable: true,
    blocksExport: false,
  };
}
