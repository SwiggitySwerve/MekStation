import React from 'react';

import { AppIcon } from './AppIcon';
import { IconButton } from './IconButton';
import { Select } from './Input';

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
  /** Names its row, and stands above the pairs of a block. */
  rowHeader?: boolean;
  /** Says in a block what the heading says only beside its table. */
  blockLabel?: string;
  /** With `lines`: stands on the first of a row's two lines. */
  lead?: boolean;
  /** With `lines`: the icon or short word a phone shows before the value. */
  mark?: React.ReactNode;
  /** With `lines`: this row has no such value, so a phone leaves it out. */
  isBlank?: (row: Row) => boolean;
  /** What one cell needs of its own: a colour, a title, a test id. */
  cellProps?: (
    row: Row,
  ) => React.HTMLAttributes<HTMLTableCellElement> & DataAttributes;
}

type DataAttributes = Record<`data-${string}`, string | boolean | undefined>;

interface DataTableProps<Row, Key extends string> {
  /** Names the table for a screen reader. */
  label: string;
  columns: readonly DataColumn<Row, Key>[];
  rows: readonly Row[];
  rowKey: (row: Row) => string;
  /** A test id, or a colour for a row that stands out. */
  rowProps?: (
    row: Row,
  ) => React.HTMLAttributes<HTMLTableRowElement> & DataAttributes;
  sort?: TableSort<Key>;
  onSort?: (column: Key) => void;
  /** Shown in place of the rows when there are none. */
  empty?: string;
  /** For example a least width, below which the table scrolls sideways. */
  className?: string;
  /**
   * Where the table has less than 34rem, as on a phone, each row becomes a
   * block of label and value pairs, and nothing has to scroll sideways. Its
   * headings cannot sort there.
   */
  blocks?: boolean;
  /**
   * Where the table has less than 34rem, each row becomes two lines: the
   * `lead` columns, then the other values after one another. Its link takes
   * the whole row, and a selection above the rows sorts them.
   */
  lines?: boolean;
}

// Styled as blocks, table elements lose their meaning in some browsers.
const role = (restyled: boolean, name: string): string | undefined =>
  restyled ? name : undefined;

const ROW = 'h-7 pointer-coarse:h-11';
const BLOCK_ROW =
  '@min-[34rem]:h-7 @min-[34rem]:pointer-coarse:h-11 @max-[34rem]:grid @max-[34rem]:grid-cols-2 @max-[34rem]:gap-x-4 @max-[34rem]:gap-y-2 @max-[34rem]:px-2 @max-[34rem]:py-3';
const BLOCK_CELL =
  '@min-[34rem]:px-1 @min-[34rem]:py-0.5 @2xl:px-2 @max-[34rem]:min-w-0 @max-[34rem]:bg-transparent @max-[34rem]:text-sm @max-[34rem]:wrap-anywhere @max-[34rem]:before:block @max-[34rem]:before:text-xs @max-[34rem]:before:font-normal @max-[34rem]:before:text-text-theme-secondary @max-[34rem]:before:content-[attr(data-label)]';
const BLOCK_TITLE =
  '@min-[34rem]:px-1 @min-[34rem]:py-0.5 @2xl:px-2 @max-[34rem]:col-span-full @max-[34rem]:bg-transparent @max-[34rem]:wrap-anywhere @max-[34rem]:text-sm';
// The link reaches from the row's top edge into its second line, never past the row.
const LINES_ROW =
  "@min-[34rem]:h-7 @min-[34rem]:pointer-coarse:h-11 @max-[34rem]:relative @max-[34rem]:flex @max-[34rem]:flex-wrap @max-[34rem]:items-center @max-[34rem]:gap-x-2 @max-[34rem]:gap-y-0.5 @max-[34rem]:py-2 @max-[34rem]:before:order-1 @max-[34rem]:before:basis-full @max-[34rem]:before:content-[''] @max-[34rem]:[&_a]:-mt-2 @max-[34rem]:[&_a]:-mb-4 @max-[34rem]:[&_a]:min-h-0 @max-[34rem]:[&_a]:pt-2 @max-[34rem]:[&_a]:pb-4 @max-[34rem]:[&_a]:after:absolute @max-[34rem]:[&_a]:after:inset-0 @max-[34rem]:[&_a]:after:content-[''] @max-[34rem]:[&_a:focus-visible]:ring-0 @max-[34rem]:[&_a:focus-visible]:outline-none @max-[34rem]:[&_a:focus-visible]:after:ring-2 @max-[34rem]:[&_a:focus-visible]:after:ring-inset @max-[34rem]:[&_a:focus-visible]:after:ring-accent";
const LINES_CELL =
  '@min-[34rem]:px-2 @min-[34rem]:py-0.5 @max-[34rem]:flex @max-[34rem]:w-auto @max-[34rem]:min-w-0 @max-[34rem]:items-center @max-[34rem]:gap-1 @max-[34rem]:data-mark:before:text-text-theme-secondary @max-[34rem]:data-mark:before:content-[attr(data-mark)]';
// Out of sight, but still under its heading for a screen reader.
const LINES_BLANK =
  '@min-[34rem]:px-2 @min-[34rem]:py-0.5 @max-[34rem]:sr-only';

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
  blocks = false,
  lines = false,
}: DataTableProps<Row, Key>): React.ReactElement {
  const restyled = blocks || lines;
  return (
    <div className={`overflow-x-auto ${restyled ? '@container relative' : ''}`}>
      {lines && sort && onSort && (
        <SortSelect columns={columns} sort={sort} onSort={onSort} />
      )}
      <table
        role={role(restyled, 'table')}
        aria-label={label}
        className={`w-full text-left text-[13px] ${blocks ? '@max-2xl:text-xs' : ''} ${restyled ? '@max-[34rem]:block' : ''} ${className}`}
      >
        <thead
          role={role(restyled, 'rowgroup')}
          className={`${restyled ? '@max-[34rem]:sr-only' : ''} bg-surface-base text-text-theme-secondary border-border-theme border-b text-xs`}
        >
          <tr role={role(restyled, 'row')}>
            {columns.map((column) => (
              <HeaderCell
                key={column.key}
                column={column}
                sort={sort}
                onSort={onSort}
                blocks={blocks}
                lines={lines}
              />
            ))}
          </tr>
        </thead>
        <tbody
          role={role(restyled, 'rowgroup')}
          className={`divide-border-theme-subtle/50 divide-y ${restyled ? '@max-[34rem]:block' : ''}`}
        >
          {rows.length === 0 && (
            <tr
              role={role(restyled, 'row')}
              className={restyled ? '@max-[34rem]:block' : undefined}
            >
              <td
                role={role(restyled, 'cell')}
                colSpan={columns.length}
                className={`text-text-theme-secondary px-2 py-6 text-center ${restyled ? '@max-[34rem]:block' : ''}`}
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
                role={role(restyled, 'row')}
                {...rowRest}
                className={`hover:bg-surface-raised/30 transition-colors ${blocks ? BLOCK_ROW : lines ? LINES_ROW : ROW} ${rowClass}`}
              >
                {columns.map((column) => (
                  <BodyCell
                    key={column.key}
                    column={column}
                    row={row}
                    blocks={blocks}
                    lines={lines}
                  />
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function BodyCell<Row, Key extends string>({
  column,
  row,
  blocks,
  lines,
}: {
  column: DataColumn<Row, Key>;
  row: Row;
  blocks: boolean;
  lines: boolean;
}): React.ReactElement {
  const { className: ownClass = '', ...own } = column.cellProps?.(row) ?? {};
  const Cell = column.rowHeader ? 'th' : 'td';
  const space = lines
    ? column.isBlank?.(row)
      ? LINES_BLANK
      : `${LINES_CELL} ${column.lead ? '' : '@max-[34rem]:order-2'}`
    : !blocks
      ? 'px-2 py-0.5'
      : column.rowHeader
        ? BLOCK_TITLE
        : BLOCK_CELL;
  const right = blocks || lines ? '@min-[34rem]:text-right' : 'text-right';
  return (
    <Cell
      scope={column.rowHeader ? 'row' : undefined}
      role={role(blocks || lines, column.rowHeader ? 'rowheader' : 'cell')}
      data-label={
        blocks && !column.rowHeader
          ? (column.blockLabel ?? column.header)
          : undefined
      }
      data-mark={
        lines && typeof column.mark === 'string' ? column.mark : undefined
      }
      {...own}
      className={`${space} ${column.numeric ? `${right} tabular-nums` : ''} ${column.className ?? ''} ${ownClass}`}
    >
      {lines && typeof column.mark !== 'string' && column.mark && (
        <span className="text-text-theme-secondary hidden @max-[34rem]:inline-flex">
          {column.mark}
        </span>
      )}
      {column.cell(row)}
    </Cell>
  );
}

function HeaderCell<Row, Key extends string>({
  column,
  sort,
  onSort,
  blocks,
  lines,
}: {
  blocks: boolean;
  lines: boolean;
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
      role={role(blocks || lines, 'columnheader')}
      // A phone hides the button inside, which names the column.
      aria-label={lines && canSort ? column.header : undefined}
      aria-sort={
        canSort
          ? direction === 'asc'
            ? 'ascending'
            : direction === 'desc'
              ? 'descending'
              : 'none'
          : undefined
      }
      className={`${blocks ? 'px-1 @2xl:px-2' : 'px-2'} py-1 font-medium ${side} ${column.className ?? ''}`}
    >
      {canSort ? (
        <button
          type="button"
          onClick={() => onSort(column.key)}
          aria-label={`Sort by ${column.header}`}
          className={`${lines ? '@max-[34rem]:hidden' : ''} hover:text-text-theme-primary focus-visible:ring-accent flex min-h-6 w-full items-center gap-1 p-0 text-xs focus-visible:ring-2 focus-visible:outline-none pointer-coarse:min-h-11 ${side} ${direction ? 'text-accent' : ''}`}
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

/** Sorts where the headings are out of sight. */
function SortSelect<Row, Key extends string>({
  columns,
  sort,
  onSort,
}: {
  columns: readonly DataColumn<Row, Key>[];
  sort: TableSort<Key>;
  onSort: (column: Key) => void;
}): React.ReactElement {
  return (
    <div className="mb-1 flex items-center gap-2 @min-[34rem]:hidden">
      <div className="min-w-0 flex-1">
        <Select
          aria-label="Sort by"
          value={sort.column}
          onChange={(event) => onSort(event.target.value as Key)}
          options={columns
            .filter((column) => column.sortable)
            .map(({ key, header }) => ({
              value: key,
              label: `Sort by ${header}`,
            }))}
        />
      </div>
      <IconButton
        icon={sort.direction === 'asc' ? 'arrow-up' : 'arrow-down'}
        label={
          sort.direction === 'asc'
            ? 'Ascending. Show Descending'
            : 'Descending. Show Ascending'
        }
        onClick={() => onSort(sort.column)}
      />
    </div>
  );
}
