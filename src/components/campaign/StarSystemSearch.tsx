/** Finds one of thousands of star systems by typing part of its name. */
import React, { useId, useMemo, useRef, useState } from 'react';

import type { IStarSystem } from '@/types/starmap/StarSystem';

const MAX_MATCHES = 12;

interface StarSystemSearchProps {
  readonly label: string;
  readonly systems: readonly IStarSystem[];
  readonly selected?: IStarSystem;
  readonly onSelect: (id: string) => void;
}

/** Lower case, without accents and punctuation: "st ives" finds St. Ives. */
function plain(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f'’.]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, ' ')
    .trim()
    .toLowerCase();
}

/**
 * The systems whose name holds `query`: names that begin with it first, then
 * names with a word that does, and the most populous first among equals.
 */
function matchesOf(
  names: readonly { readonly system: IStarSystem; readonly name: string }[],
  query: string,
): readonly IStarSystem[] {
  const wanted = plain(query);
  const groups: [IStarSystem[], IStarSystem[], IStarSystem[]] = [[], [], []];
  for (const { system, name } of names) {
    if (name.startsWith(wanted)) groups[0].push(system);
    else if (name.includes(` ${wanted}`)) groups[1].push(system);
    else if (name.includes(wanted)) groups[2].push(system);
  }
  return groups.flatMap((group) =>
    group.sort((a, b) => (b.population ?? 0) - (a.population ?? 0)),
  );
}

export function StarSystemSearch({
  label,
  systems,
  selected,
  onSelect,
}: StarSystemSearchProps): React.ReactElement {
  const id = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  /** What is typed, or null while the list is closed. */
  const [query, setQuery] = useState<string | null>(null);
  const [active, setActive] = useState(0);
  const names = useMemo(
    () => systems.map((system) => ({ system, name: plain(system.name) })),
    [systems],
  );
  const matches = useMemo(
    () => (query === null ? [] : matchesOf(names, query)),
    [names, query],
  );
  const shown = matches.slice(0, MAX_MATCHES);
  const isOpen = query !== null;

  const choose = (system: IStarSystem | undefined): void => {
    if (!system) return;
    onSelect(system.id);
    setQuery(null);
  };
  const type = (text: string): void => {
    setQuery(text);
    setActive(0);
  };

  const handleKeyDown = (event: React.KeyboardEvent): void => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!isOpen) return type('');
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setActive((at) =>
        shown.length ? (at + step + shown.length) % shown.length : 0,
      );
    } else if (event.key === 'Enter' && isOpen) {
      event.preventDefault();
      choose(shown[active]);
    } else if (event.key === 'Escape' && isOpen) {
      event.preventDefault();
      setQuery(null);
    }
  };

  return (
    <div className="relative text-sm">
      <label
        htmlFor={`${id}-input`}
        className="text-text-theme-secondary block text-xs font-semibold tracking-wider uppercase"
      >
        {label}
      </label>
      <input
        ref={inputRef}
        id={`${id}-input`}
        type="text"
        role="combobox"
        autoComplete="off"
        spellCheck={false}
        aria-expanded={isOpen}
        aria-controls={`${id}-list`}
        aria-autocomplete="list"
        aria-activedescendant={
          isOpen && shown[active] ? `${id}-${shown[active].id}` : undefined
        }
        placeholder="Type a system's name"
        value={query ?? selected?.name ?? ''}
        onFocus={() => inputRef.current?.select()}
        onChange={(event) => type(event.target.value)}
        onKeyDown={handleKeyDown}
        onBlur={() => setQuery(null)}
        className="border-border-theme bg-background-theme text-text-theme-primary placeholder-text-theme-secondary mt-1 min-h-11 w-full rounded border px-3 py-2 font-mono text-sm"
        data-testid="starmap-destination-search"
      />
      {isOpen ? (
        <div className="border-border-theme bg-surface-raised absolute top-full right-0 left-0 z-20 mt-1 rounded border shadow-lg">
          <ul
            id={`${id}-list`}
            role="listbox"
            aria-label={label}
            className="max-h-80 overflow-y-auto py-1"
          >
            {shown.map((system, index) => (
              // The input keeps the focus and takes the keys.
              // eslint-disable-next-line jsx-a11y/click-events-have-key-events
              <li
                key={system.id}
                id={`${id}-${system.id}`}
                role="option"
                aria-selected={index === active}
                onMouseDown={(event) => event.preventDefault()}
                onMouseEnter={() => setActive(index)}
                onClick={() => choose(system)}
                className={`flex min-h-11 cursor-pointer items-center gap-2 px-3 py-1 ${index === active ? 'bg-surface-base' : ''}`}
              >
                <span
                  className="h-2.5 w-2.5 shrink-0 rounded-full"
                  style={{ backgroundColor: system.color }}
                  aria-hidden="true"
                />
                <span className="text-text-theme-primary">{system.name}</span>
                <span className="text-text-theme-secondary ml-auto text-right text-xs">
                  {system.faction}
                </span>
              </li>
            ))}
          </ul>
          <p
            className="text-text-theme-secondary px-3 pb-2 text-xs"
            role="status"
          >
            {matches.length === 0
              ? 'No system has that name.'
              : matches.length > shown.length
                ? `${matches.length - shown.length} more. Type more of the name.`
                : `${matches.length} found.`}
          </p>
        </div>
      ) : null}
    </div>
  );
}
