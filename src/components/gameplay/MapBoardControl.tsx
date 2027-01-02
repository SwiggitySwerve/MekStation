import { useRef, useState } from 'react';

import type { IImportedBoard } from '@/types/encounter';

import { Button, Notice } from '@/components/ui';
import { parseMegaMekBoard } from '@/services/conversion/megaMekBoard';
import { plural } from '@/utils/formatting/plural';
import { hexesText, sizeOf } from '@/utils/gameplay/boardShape';

/** MegaMek's own boards are tens of kilobytes. */
const BOARD_FILE_LIMIT_BYTES = 2 * 1024 * 1024;

interface MapBoardControlProps {
  readonly board: IImportedBoard | null | undefined;
  readonly disabled: boolean;
  /** A stored board that cannot be read: there is no `board`, but one to remove. */
  readonly unusable?: boolean;
  /** `null` removes the board and returns to the terrain preset. */
  readonly onChange: (board: IImportedBoard | null) => void;
}

/** Loads a MegaMek board file as a battle's map, and removes it. */
export function MapBoardControl({
  board,
  disabled,
  unusable = false,
  onChange,
}: MapBoardControlProps): React.ReactElement {
  const input = useRef<HTMLInputElement>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const load = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    // So that choosing the same file again is still a change.
    event.target.value = '';
    if (!file) return;
    setProblem(null);
    try {
      if (file.size > BOARD_FILE_LIMIT_BYTES)
        throw new Error(
          'This file is larger than 2 MB, so it is not read as a board.',
        );
      onChange(parseMegaMekBoard(await file.text(), file.name));
    } catch (error) {
      setProblem(
        error instanceof Error ? error.message : 'The file could not be read.',
      );
    }
  };

  const span = board && hexesText(sizeOf(board));
  // A board of the map's own size, as a generated one is, lost nothing.
  const cut =
    !!board &&
    (board.hexesOutside > 0 || `${board.width}x${board.height}` !== span);

  return (
    <div className="space-y-2" data-testid="map-board-control">
      {board && (
        <div className="text-sm" data-testid="map-board-summary">
          <p className="text-text-theme-primary font-normal [overflow-wrap:anywhere]">
            {board.name}
          </p>
          {cut && (
            <p className="text-text-theme-muted">
              {span} from the middle of a {board.width}x{board.height} board.
              {board.hexesOutside > 0 &&
                ` ${plural(board.hexesOutside, 'hex', 'hexes')} of the board ${
                  board.hexesOutside === 1 ? 'is' : 'are'
                } outside the map.`}
            </p>
          )}
          {board.leftOut.length > 0 && (
            <p className="text-amber-300">
              Left out, because MekStation has no rule for it:{' '}
              {board.leftOut.join(', ')}.
            </p>
          )}
          {board.simplified.length > 0 && (
            <p className="text-amber-300">
              Loaded as simpler terrain: {board.simplified.join(', ')}.
            </p>
          )}
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {(board || unusable) && (
          <Button
            type="button"
            variant="secondary"
            className="whitespace-nowrap"
            disabled={disabled}
            onClick={() => onChange(null)}
          >
            Remove Board
          </Button>
        )}
        {!board && (
          <Button
            type="button"
            variant="secondary"
            className="whitespace-nowrap"
            disabled={disabled}
            onClick={() => input.current?.click()}
          >
            Load MegaMek Board
          </Button>
        )}
      </div>
      <input
        ref={input}
        type="file"
        accept=".board"
        className="hidden"
        data-testid="map-board-input"
        onChange={(event) => void load(event)}
      />
      <Notice>{problem}</Notice>
    </div>
  );
}
