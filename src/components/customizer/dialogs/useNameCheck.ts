/**
 * What the save dialog knows about the names it shows. `nextNameCheck` is the
 * only way from one state to another; "settled" is valid, canonical-conflict,
 * custom-conflict or error:
 *
 * | event     | idle       | validating | settled    |
 * | --------- | ---------- | ---------- | ---------- |
 * | asked     | validating | validating | validating |
 * | cleared   | idle       | idle       | idle       |
 * | answered  | dropped    | settled    | dropped    |
 * | suggested | dropped    | dropped    | validating |
 * | kept      | dropped    | dropped    | settled    |
 *
 * `answered` and `suggested` count only for the latest request. `asked`,
 * `cleared` and `kept` start a new one, so an overtaken answer never describes,
 * or changes, the names shown now.
 */
import { useCallback, useRef, useState } from 'react';

import {
  unitNameValidator,
  type INameValidationResult,
} from '@/services/units/UnitNameValidator';
import { logger } from '@/utils/logger';

import type { SaveDialogStatus } from './SaveUnitDialogFooter';

type OpenStatus = 'idle' | 'validating';

export type NameCheck =
  | {
      readonly status: OpenStatus;
      readonly request: number;
      readonly result: null;
    }
  | {
      readonly status: Exclude<SaveDialogStatus, OpenStatus>;
      readonly request: number;
      readonly result: INameValidationResult;
    };

export type NameCheckEvent =
  /** The names changed, or a check of them starts. */
  | { readonly type: 'asked' }
  /** A name is blank, or the dialog's session ended. */
  | { readonly type: 'cleared' }
  | {
      readonly type: 'answered';
      readonly request: number;
      readonly result: INameValidationResult;
    }
  /** Another name was found for the names `request` had settled. */
  | { readonly type: 'suggested'; readonly request: number }
  /** The user chose the settled names, so no suggestion may change them. */
  | { readonly type: 'kept' };

export const UNCHECKED: NameCheck = {
  status: 'idle',
  request: 0,
  result: null,
};

const CHECK_FAILED: INameValidationResult = {
  isValid: false,
  isCanonicalConflict: false,
  isCustomConflict: false,
  errorMessage: 'Failed to validate name',
};

const TYPING_PAUSE_MS = 300;

function settledStatus(
  result: INameValidationResult,
): Exclude<SaveDialogStatus, OpenStatus> {
  if (result.isCanonicalConflict) return 'canonical-conflict';
  if (result.isCustomConflict) return 'custom-conflict';
  return result.isValid ? 'valid' : 'error';
}

/** The check after `event`; the same object when the event is dropped. */
export function nextNameCheck(
  check: NameCheck,
  event: NameCheckEvent,
): NameCheck {
  const request = check.request + 1;
  switch (event.type) {
    case 'asked':
      return { status: 'validating', request, result: null };
    case 'cleared':
      return { status: 'idle', request, result: null };
    case 'answered':
      if (check.status !== 'validating' || event.request !== check.request)
        return check;
      return {
        status: settledStatus(event.result),
        request: check.request,
        result: event.result,
      };
    case 'suggested':
      if (check.result === null || event.request !== check.request)
        return check;
      return { status: 'validating', request, result: null };
    case 'kept':
      return check.result === null ? check : { ...check, request };
    default: {
      const unhandled: never = event;
      return unhandled;
    }
  }
}

export function useNameCheck(currentUnitId: string | undefined): {
  readonly check: NameCheck;
  /** Check these names now. */
  readonly validate: (chassis: string, variant: string) => Promise<void>;
  /** Check these names once typing pauses. */
  readonly queue: (chassis: string, variant: string) => void;
  /** Find a free name for settled names and `show` it, unless they changed. */
  readonly suggest: (
    chassis: string,
    variant: string,
    show: (variant: string) => void,
  ) => Promise<void>;
  /** Hold on to the settled names: a suggestion still on its way is dropped. */
  readonly keep: () => void;
  /** Forget the check, a queued one and any answer still on its way. */
  readonly stop: () => void;
} {
  const [check, setCheck] = useState(UNCHECKED);
  // Answers are judged against this, not against a render's earlier copy.
  const latest = useRef(check);
  const pause = useRef<NodeJS.Timeout | undefined>(undefined);

  const send = useCallback((event: NameCheckEvent): NameCheck => {
    latest.current = nextNameCheck(latest.current, event);
    setCheck(latest.current);
    return latest.current;
  }, []);

  const validate = useCallback(
    async (chassis: string, variant: string) => {
      if (!chassis.trim() || !variant.trim()) {
        send({ type: 'cleared' });
        return;
      }
      const { request } = send({ type: 'asked' });
      let result = CHECK_FAILED;
      try {
        result = await unitNameValidator.validateUnitName(
          chassis,
          variant,
          currentUnitId,
        );
      } catch (error) {
        if (request === latest.current.request)
          logger.error('Validation error:', error);
      }
      send({ type: 'answered', request, result });
    },
    [currentUnitId, send],
  );

  const queue = (chassis: string, variant: string): void => {
    send({ type: 'asked' });
    clearTimeout(pause.current);
    pause.current = setTimeout(
      () => void validate(chassis, variant),
      TYPING_PAUSE_MS,
    );
  };

  const suggest = async (
    chassis: string,
    variant: string,
    show: (variant: string) => void,
  ): Promise<void> => {
    const asked = latest.current;
    try {
      const suggested = await unitNameValidator.generateUniqueName(
        chassis,
        variant,
      );
      const before = latest.current;
      if (send({ type: 'suggested', request: asked.request }) === before)
        return;
      show(suggested.variant);
      void validate(chassis, suggested.variant);
    } catch (error) {
      logger.error('Failed to generate unique name:', error);
    }
  };

  const keep = (): void => {
    send({ type: 'kept' });
  };

  const stop = useCallback(() => {
    clearTimeout(pause.current);
    send({ type: 'cleared' });
  }, [send]);

  return { check, validate, queue, suggest, keep, stop };
}
