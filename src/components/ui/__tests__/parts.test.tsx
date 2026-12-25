import { fireEvent, render, screen, within } from '@testing-library/react';
import React, { useState } from 'react';

import {
  Button,
  Checkbox,
  ConfirmDialog,
  DataTable,
  Disclosure,
  EmptyState,
  IconButton,
  Input,
  LoadingState,
  Notice,
  SearchField,
  TabPanel,
  Tabs,
} from '@/components/ui';

it('gives a button, an icon button and a compact field one height for touch and one for a mouse', () => {
  render(
    <>
      <Button>Save</Button>
      <IconButton icon="close" label="Close" />
      <Input variant="compact" aria-label="Tonnage" />
    </>,
  );
  const heights = (el: HTMLElement) =>
    el.className
      .split(' ')
      .filter((name) => /^(\S+:)?(min-)?h-/.test(name))
      .map((name) => name.replace('min-h-', 'h-'));
  const rule = ['h-[44px]', 'md:pointer-fine:h-8'];
  expect(heights(screen.getByRole('button', { name: 'Save' }))).toEqual(rule);
  expect(heights(screen.getByRole('button', { name: 'Close' }))).toEqual(rule);
  expect(heights(screen.getByLabelText('Tonnage'))).toEqual(rule);
});

describe('ConfirmDialog', () => {
  const ask = (props: Partial<React.ComponentProps<typeof ConfirmDialog>>) => {
    const onConfirm = jest.fn();
    const onCancel = jest.fn();
    render(
      <ConfirmDialog
        isOpen
        title="Delete Pilot?"
        confirmLabel="Delete Pilot"
        onConfirm={onConfirm}
        onCancel={onCancel}
        {...props}
      >
        This cannot be undone.
      </ConfirmDialog>,
    );
    return { onConfirm, onCancel };
  };

  it('says what happens and does it only on the named button', () => {
    const { onConfirm, onCancel } = ask({});
    expect(
      screen.getByRole('dialog', { name: 'Delete Pilot?' }),
    ).toHaveAccessibleDescription('This cannot be undone.');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Delete Pilot' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('cannot be closed or confirmed again while it runs', () => {
    const { onCancel } = ask({ busy: true });
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(onCancel).not.toHaveBeenCalled();
    for (const button of screen.getAllByRole('button'))
      expect(button).toBeDisabled();
  });

  it('shows why the action failed', () => {
    ask({ error: 'The server refused.' });
    expect(screen.getByRole('alert')).toHaveTextContent('The server refused.');
  });
});

describe('Notice', () => {
  it('announces an error at once, the rest politely, and nothing when empty', () => {
    const view = render(<Notice>Failed</Notice>);
    expect(screen.getByRole('alert')).toHaveTextContent('Failed');
    view.rerender(<Notice tone="info">Saved copy</Notice>);
    expect(screen.getByRole('status')).toHaveTextContent('Saved copy');
    view.rerender(<Notice>{null}</Notice>);
    expect(view.container).toBeEmptyDOMElement();
  });
});

describe('Tabs', () => {
  function Example(): React.ReactElement {
    const [active, setActive] = useState<'one' | 'two' | 'three'>('one');
    return (
      <>
        <Tabs
          idBase="t"
          label="Example"
          active={active}
          onChange={setActive}
          tabs={[
            { id: 'one', label: 'One' },
            { id: 'two', label: 'Two', count: 4 },
            { id: 'three', label: 'Three' },
          ]}
        />
        <TabPanel idBase="t" active={active}>
          Content {active}
        </TabPanel>
      </>
    );
  }

  it('moves selection and focus with the keys and names the panel', () => {
    render(<Example />);
    const first = screen.getByRole('tab', { name: 'One' });
    first.focus();
    fireEvent.keyDown(first, { key: 'ArrowRight' });
    const second = screen.getByRole('tab', { name: /Two/ });
    expect(second).toHaveFocus();
    expect(second).toHaveAttribute('aria-selected', 'true');
    expect(first).toHaveAttribute('tabindex', '-1');
    expect(screen.getByRole('tabpanel', { name: /Two/ })).toHaveTextContent(
      'Content two',
    );
    fireEvent.keyDown(second, { key: 'End' });
    expect(screen.getByRole('tab', { name: 'Three' })).toHaveFocus();
  });
});

describe('DataTable', () => {
  const columns = [
    {
      key: 'name',
      header: 'Name',
      cell: (row: { name: string; tons: number }) => row.name,
      sortable: true,
    },
    {
      key: 'tons',
      header: 'Tons',
      cell: (row: { name: string; tons: number }) => row.tons,
      sortable: true,
      numeric: true,
    },
    { key: 'note', header: 'Note', cell: () => '-' },
  ];

  it('marks the sorted heading and asks for another', () => {
    const onSort = jest.fn();
    render(
      <DataTable
        label="Units"
        columns={columns}
        rows={[{ name: 'Atlas', tons: 100 }]}
        rowKey={(row) => row.name}
        sort={{ column: 'name', direction: 'desc' }}
        onSort={onSort}
      />,
    );
    const [name, tons, note] = screen.getAllByRole('columnheader');
    expect(name).toHaveAttribute('aria-sort', 'descending');
    expect(tons).toHaveAttribute('aria-sort', 'none');
    expect(note).not.toHaveAttribute('aria-sort');
    fireEvent.click(screen.getByRole('button', { name: 'Sort by Tons' }));
    expect(onSort).toHaveBeenCalledWith('tons');
  });

  it('keeps the meaning of a table whose rows become blocks on a phone', () => {
    render(
      <DataTable
        label="Units"
        blocks
        columns={columns.map((column, at) => ({ ...column, rowHeader: !at }))}
        rows={[{ name: 'Atlas', tons: 100 }]}
        rowKey={(row) => row.name}
      />,
    );
    const name = screen.getByRole('rowheader', { name: 'Atlas' });
    expect(name).toHaveAttribute('role', 'rowheader');
    const tons = screen.getByRole('cell', { name: '100' });
    expect(tons).toHaveAttribute('role', 'cell');
    expect(tons).toHaveAttribute('data-label', 'Tons');
  });

  it('offers the sorting above rows that become two lines on a phone', () => {
    const onSort = jest.fn();
    render(
      <DataTable
        label="Units"
        lines
        columns={columns.map((column, at) => ({
          ...column,
          lead: !at,
          isBlank: () => column.key === 'note',
        }))}
        rows={[{ name: 'Atlas', tons: 100 }]}
        rowKey={(row) => row.name}
        sort={{ column: 'name', direction: 'desc' }}
        onSort={onSort}
      />,
    );
    const sortBy = screen.getByRole('combobox', { name: 'Sort by' });
    expect(sortBy).toHaveValue('name');
    expect(within(sortBy).getAllByRole('option')).toHaveLength(2);
    fireEvent.change(sortBy, { target: { value: 'tons' } });
    expect(onSort).toHaveBeenLastCalledWith('tons');
    fireEvent.click(screen.getByRole('button', { name: /^Descending/ }));
    expect(onSort).toHaveBeenLastCalledWith('name');

    expect(screen.getByRole('columnheader', { name: 'Tons' })).toBeVisible();
    expect(screen.getByRole('cell', { name: 'Atlas' })).not.toHaveClass(
      '@max-[34rem]:order-2',
    );
    // A cell without a value stays in the row, or the next ones would stand
    // under the wrong headings for a screen reader.
    expect(screen.getByRole('cell', { name: '-' })).toHaveClass(
      '@max-[34rem]:sr-only',
    );
  });

  it('says so when there are no rows', () => {
    render(
      <DataTable
        label="Units"
        columns={columns}
        rows={[]}
        rowKey={(row) => row.name}
        empty="No units"
      />,
    );
    expect(screen.getByRole('cell', { name: 'No units' })).toHaveAttribute(
      'colspan',
      '3',
    );
  });
});

describe('small parts', () => {
  it('IconButton is named by its label and never submits a form', () => {
    render(<IconButton icon="trash" label="Remove Unit" />);
    const button = screen.getByRole('button', { name: 'Remove Unit' });
    expect(button).toHaveAttribute('type', 'button');
    expect(button).toHaveAttribute('title', 'Remove Unit');
  });

  it('SearchField passes text and offers to clear it', () => {
    const onChange = jest.fn();
    const view = render(
      <SearchField label="Search units" value="" onChange={onChange} />,
    );
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole('textbox', { name: 'Search units' }), {
      target: { value: 'atlas' },
    });
    expect(onChange).toHaveBeenLastCalledWith('atlas');
    view.rerender(
      <SearchField label="Search units" value="atlas" onChange={onChange} />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(onChange).toHaveBeenLastCalledWith('');
  });

  it('Checkbox reports its new state and carries its hint', () => {
    const onChange = jest.fn();
    render(
      <Checkbox
        label="Fog of War"
        description="Hides unseen units."
        checked={false}
        onChange={onChange}
      />,
    );
    const box = screen.getByRole('checkbox', { name: 'Fog of War' });
    expect(box).toHaveAccessibleDescription('Hides unseen units.');
    fireEvent.click(box);
    expect(onChange).toHaveBeenCalledWith(true);
  });

  it('Disclosure keeps its content behind its title', () => {
    render(
      <Disclosure title="Raw Data">
        <p>Numbers</p>
      </Disclosure>,
    );
    expect(screen.getByText('Numbers')).not.toBeVisible();
    fireEvent.click(screen.getByText('Raw Data'));
    expect(screen.getByText('Numbers')).toBeVisible();
  });

  it('a Disclosure turns its own arrow only, not that of one inside it', () => {
    render(
      <Disclosure title="Outer">
        <Disclosure title="Inner">
          <p>Numbers</p>
        </Disclosure>
      </Disclosure>,
    );
    // The condition in the arrow's "rotate-180" class, asked of the real tree.
    const isTurned = (title: string): boolean => {
      const arrow = screen.getByText(title).querySelector('svg');
      const condition = /\[(\S+)\]:rotate-180/.exec(
        arrow?.getAttribute('class') ?? '',
      )?.[1];
      if (!arrow || !condition) throw new Error(`No turning arrow: ${title}`);
      return arrow.matches(condition.replace('&', '*'));
    };
    expect([isTurned('Outer'), isTurned('Inner')]).toEqual([false, false]);
    fireEvent.click(screen.getByText('Outer'));
    expect([isTurned('Outer'), isTurned('Inner')]).toEqual([true, false]);
    fireEvent.click(screen.getByText('Inner'));
    expect([isTurned('Outer'), isTurned('Inner')]).toEqual([true, true]);
  });

  it('LoadingState and EmptyState say what is going on', () => {
    render(
      <>
        <LoadingState message="Loading units..." />
        <EmptyState title="No units" action={<button>Add Unit</button>} />
      </>,
    );
    expect(screen.getByRole('status')).toHaveTextContent('Loading units...');
    expect(screen.getByRole('button', { name: 'Add Unit' })).toBeVisible();
  });
});
