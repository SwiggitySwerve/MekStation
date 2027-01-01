/** Finds one of thousands of named things by typing part of the name. */
import React, {
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import type { AppIconName } from '@/components/ui/AppIcon';

import { type IListPlace, Input, placeOfList } from '@/components/ui';

const MAX_MATCHES = 12;
/** The list at its highest, with the line under it. */
const LIST_HEIGHT = 352;

export interface INamedItem {
  readonly id: string;
  readonly name: string;
  /** Names that find the item too; `name` is what is shown. */
  readonly otherNames?: readonly string[];
  /** Shown at the end of the row. */
  readonly detail?: string;
  /** A dot before the name. */
  readonly color?: string;
  /** The higher comes first among names that match equally well. */
  readonly weight?: number;
}

interface NameSearchProps {
  readonly label: string;
  readonly items: readonly INamedItem[];
  readonly selected?: INamedItem;
  readonly onSelect: (id: string) => void;
  /** Typing drops the earlier choice, so that no button acts on it unseen. */
  readonly onClear?: () => void;
  readonly placeholder: string;
  readonly icon?: AppIconName;
  /** What to say when no name holds the text. */
  readonly noMatch: string;
  readonly testId: string;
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
 * The items one of whose names holds `query`: names that begin with it first,
 * then names with a word that does, and the heaviest first among equals.
 */
function matchesOf(
  names: readonly {
    readonly item: INamedItem;
    readonly names: readonly string[];
  }[],
  query: string,
): readonly INamedItem[] {
  const wanted = plain(query);
  const groups: [INamedItem[], INamedItem[], INamedItem[]] = [[], [], []];
  for (const { item, names: own } of names) {
    if (own.some((name) => name.startsWith(wanted))) groups[0].push(item);
    else if (own.some((name) => name.includes(` ${wanted}`)))
      groups[1].push(item);
    else if (own.some((name) => name.includes(wanted))) groups[2].push(item);
  }
  return groups.flatMap((group) =>
    group.sort((a, b) => (b.weight ?? 0) - (a.weight ?? 0)),
  );
}

export function NameSearch({
  label,
  items,
  selected,
  onSelect,
  onClear,
  placeholder,
  icon,
  noMatch,
  testId,
}: NameSearchProps): React.ReactElement {
  const id = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  /** What is typed, or null while the list is closed. */
  const [query, setQuery] = useState<string | null>(null);
  const [active, setActive] = useState(0);
  const names = useMemo(
    () =>
      items.map((item) => ({
        item,
        names: [item.name, ...(item.otherNames ?? [])].map(plain),
      })),
    [items],
  );
  const matches = useMemo(
    () => (query === null ? [] : matchesOf(names, query)),
    [names, query],
  );
  const shown = matches.slice(0, MAX_MATCHES);
  /** The name, and the other one typed where the name itself was not. */
  const listed = ({ name, otherNames = [] }: INamedItem): string => {
    const wanted = plain(query ?? '');
    if (plain(name).includes(wanted)) return name;
    const other = otherNames.find((one) => plain(one).includes(wanted));
    return other ? `${name} (Also ${other})` : name;
  };
  const isOpen = query !== null;
  const fieldRef = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<IListPlace>();
  useLayoutEffect(() => {
    if (!isOpen || !fieldRef.current) return;
    const { offsetWidth: width } = fieldRef.current;
    setPlace(placeOfList(fieldRef.current, { width, height: LIST_HEIGHT }));
  }, [isOpen]);

  const choose = (item: INamedItem | undefined): void => {
    if (!item) return;
    onSelect(item.id);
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
    <div ref={fieldRef} className="relative text-sm">
      <Input
        ref={inputRef}
        id={`${id}-input`}
        label={label}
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
        placeholder={placeholder}
        icon={icon}
        value={query ?? selected?.name ?? ''}
        onFocus={() => inputRef.current?.select()}
        onChange={(event) => {
          type(event.target.value);
          onClear?.();
        }}
        onKeyDown={handleKeyDown}
        onBlur={() => setQuery(null)}
        className="text-sm"
        data-testid={testId}
      />
      {isOpen ? (
        <div
          style={{ maxHeight: place?.height }}
          className={`border-edge-box bg-surface-raised rounded-control absolute right-0 left-0 z-20 flex flex-col border shadow-lg ${place?.above ? 'bottom-full mb-1' : 'top-full mt-1'}`}
        >
          <ul
            id={`${id}-list`}
            role="listbox"
            aria-label={label}
            className="max-h-80 min-h-0 overflow-y-auto py-1"
          >
            {shown.map((item, index) => (
              // The input keeps the focus and takes the keys.
              // eslint-disable-next-line jsx-a11y/click-events-have-key-events
              <li
                key={item.id}
                id={`${id}-${item.id}`}
                role="option"
                aria-selected={index === active}
                onMouseDown={(event) => event.preventDefault()}
                onMouseEnter={() => setActive(index)}
                onClick={() => choose(item)}
                className={`flex min-h-11 cursor-pointer items-center gap-2 px-3 py-1 ${index === active ? 'bg-surface-base' : ''}`}
              >
                {item.color ? (
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: item.color }}
                    aria-hidden="true"
                  />
                ) : null}
                <span className="text-text-theme-primary">{listed(item)}</span>
                <span className="text-text-theme-secondary ml-auto text-right text-xs">
                  {item.detail}
                </span>
              </li>
            ))}
          </ul>
          <p
            className="text-text-theme-secondary px-3 pb-2 text-xs"
            role="status"
          >
            {matches.length === 0
              ? noMatch
              : matches.length > shown.length
                ? `${matches.length - shown.length} more. Type more of the name.`
                : `${matches.length} found.`}
          </p>
        </div>
      ) : null}
    </div>
  );
}
