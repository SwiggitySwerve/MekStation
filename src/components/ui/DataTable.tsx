import React from 'react';

import { AppIcon } from './AppIcon';

export interface TableSort<Key extends string = string> {
  column: Key;
  direction: 'asc' | 'desc';
}

export interface DataColumn<Row, Key extends string = string> {
  key: Key;
  header: string;
  /** Only for a screen reader: the cells say what they are, like buttons. */
  hideHeader?: boolean;
  cell: (row: Row) => React.ReactNode;
  /** Numbers stand right, in even-width digits. */
  numeric?: boolean;
  sortable?: boolean;
  /** Width and visibility, for the heading and the cells. */
  className?: string;
}

interface DataTableProps<Row, Key extends string> {
  /** Names the table for a screen reader. */
  label: string;
  columns: readonly DataColumn<Row, Key>[];
  rows: readonly Row[];
  rowKey: (row: Row) => string;
  /** A test id, or a colour for a row that stands out. */
  rowProps?: (
    row: Row,
  ) => React.HTMLAttributes<HTMLTableRowElement> &
    Record<`data-${string}`, string | boolean | undefined>;
  sort?: TableSort<Key>;
  onSort?: (column: Key) => void;
  /** Shown in place of the rows when there are none. */
  empty?: string;
  /** For example a least width, below which the table scrolls sideways. */
  className?: string;
}

/** Rows and columns that read across; the headings can sort. */
export function DataTable<Row, Key extends string>({
  label,
  columns,
  rows,
  rowKey,
  rowProps,
  sort,
  onSort,
  empty = 'Nothing to show',
  className = '',
}: DataTableProps<Row, Key>): React.ReactElement {
  return (
    <div className="overflow-x-auto">
      <table
        aria-label={label}
        className={`w-full text-left text-[13px] ${className}`}
      >
        <thead className="bg-surface-base text-text-theme-secondary border-border-theme border-b text-xs">
          <tr>
            {columns.map((column) => (
              <HeaderCell
                key={column.key}
                column={column}
                sort={sort}
                onSort={onSort}
              />
            ))}
          </tr>
        </thead>
        <tbody className="divide-border-theme-subtle/50 divide-y">
          {rows.length === 0 && (
            <tr>
              <td
                colSpan={columns.length}
                className="text-text-theme-secondary px-2 py-6 text-center"
              >
                {empty}
              </td>
            </tr>
          )}
          {rows.map((row) => {
            const { className: rowClass = '', ...rowRest } =
              rowProps?.(row) ?? {};
            return (
              <tr
                key={rowKey(row)}
                {...rowRest}
                className={`hover:bg-surface-raised/30 h-7 transition-colors pointer-coarse:h-11 ${rowClass}`}
              >
                {columns.map((column) => (
                  <td
                    key={column.key}
                    className={`px-2 py-0.5 ${column.numeric ? 'text-right tabular-nums' : ''} ${column.className ?? ''}`}
                  >
                    {column.cell(row)}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function HeaderCell<Row, Key extends string>({
  column,
  sort,
  onSort,
}: {
  column: DataColumn<Row, Key>;
  sort?: TableSort<Key>;
  onSort?: (column: Key) => void;
}): React.ReactElement {
  const direction = sort?.column === column.key ? sort.direction : undefined;
  const side = column.numeric ? 'justify-end text-right' : '';
  const canSort = column.sortable && onSort;
  return (
    <th
      scope="col"
      aria-sort={
        canSort
          ? direction === 'asc'
            ? 'ascending'
            : direction === 'desc'
              ? 'descending'
              : 'none'
          : undefined
      }
      className={`px-2 py-1 font-medium ${side} ${column.className ?? ''}`}
    >
      {canSort ? (
        <button
          type="button"
          onClick={() => onSort(column.key)}
          aria-label={`Sort by ${column.header}`}
          className={`hover:text-text-theme-primary focus-visible:ring-accent flex min-h-6 w-full items-center gap-1 !p-0 !text-xs focus-visible:ring-2 focus-visible:outline-none pointer-coarse:min-h-11 ${side} ${direction ? 'text-accent' : ''}`}
        >
          {column.header}
          {direction && (
            <AppIcon
              name={direction === 'asc' ? 'arrow-up' : 'arrow-down'}
              size="inline"
            />
          )}
        </button>
      ) : column.hideHeader ? (
        <span className="sr-only">{column.header}</span>
      ) : (
        column.header
      )}
    </th>
  );
}
