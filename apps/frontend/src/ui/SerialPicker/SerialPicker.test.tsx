import type { UnitCell } from '@dropvault/contracts';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { renderWithUi } from '../test-utils';
import { SerialPicker } from './SerialPicker';

// 30 serials in 3 rows of 10: 3 sold, 4 held by someone else, 6 held by the viewer, the rest free.
const CELLS: UnitCell[] = Array.from({ length: 30 }, (_, i) => {
  const serial = i + 1;
  const state = serial === 3 ? 'sold' : serial === 4 ? 'reserved_by_others' : serial === 6 ? 'reserved_by_me' : 'free';
  return { serial, state };
});

function setup(props: { selected?: number[]; maxSelectable?: number } = {}) {
  const onChange = vi.fn();
  const user = userEvent.setup();
  renderWithUi(
    <SerialPicker cells={CELLS} selected={props.selected ?? []} maxSelectable={props.maxSelectable ?? 5} onChange={onChange} columns={10} />,
  );
  return { user, onChange };
}

const cell = (serial: number) => screen.getByRole('gridcell', { name: new RegExp(`^Serial ${serial},`) });
const focusedLabel = () => document.activeElement?.getAttribute('aria-label') ?? '';

describe('SerialPicker', () => {
  it('renders a grid of rows and labelled cells', () => {
    setup();
    expect(screen.getByRole('grid')).toBeInTheDocument();
    expect(screen.getAllByRole('row')).toHaveLength(3);
    expect(screen.getAllByRole('gridcell')).toHaveLength(30);
  });

  it('ArrowRight moves focus to the next cell', async () => {
    const { user } = setup();
    await user.tab();
    expect(focusedLabel()).toMatch(/^Serial 1,/);
    await user.keyboard('{ArrowRight}');
    expect(focusedLabel()).toMatch(/^Serial 2,/);
  });

  it('Space on a free cell selects it', async () => {
    const { user, onChange } = setup();
    await user.tab();
    await user.keyboard(' ');
    expect(onChange).toHaveBeenCalledWith([1]);
  });

  it('Enter toggles a selected cell off', async () => {
    const { user, onChange } = setup({ selected: [1] });
    await user.tab();
    await user.keyboard('{Enter}');
    expect(onChange).toHaveBeenCalledWith([]);
  });

  it('Space on a sold cell does nothing', async () => {
    const { user, onChange } = setup();
    await user.tab();
    await user.keyboard('{ArrowRight}{ArrowRight}');
    expect(focusedLabel()).toMatch(/^Serial 3,/);
    await user.keyboard(' ');
    expect(onChange).not.toHaveBeenCalled();
    expect(cell(3)).toHaveAttribute('aria-disabled', 'true');
    expect(cell(4)).toHaveAttribute('aria-disabled', 'true');
    expect(cell(1)).not.toHaveAttribute('aria-disabled');
  });

  it('does not select a cell already reserved by the viewer', async () => {
    const { user, onChange } = setup();
    await user.click(cell(6));
    expect(onChange).not.toHaveBeenCalled();
  });

  it('refuses a selection beyond maxSelectable, but still allows deselecting', async () => {
    const { user, onChange } = setup({ selected: [1, 2], maxSelectable: 2 });
    await user.click(cell(5));
    expect(onChange).not.toHaveBeenCalled();
    await user.click(cell(1));
    expect(onChange).toHaveBeenCalledWith([2]);
  });

  it('keeps exactly one cell in the tab order', async () => {
    const { user } = setup();
    const inTabOrder = () => screen.getAllByRole('gridcell').filter((c) => c.tabIndex === 0);
    expect(inTabOrder()).toHaveLength(1);
    await user.tab();
    await user.keyboard('{ArrowRight}{ArrowRight}');
    expect(inTabOrder()).toHaveLength(1);
    expect(inTabOrder()[0]).toBe(cell(3));
  });

  it('starts the tab stop on the first selected cell', () => {
    setup({ selected: [12] });
    expect(cell(12).tabIndex).toBe(0);
  });

  it('ArrowDown, End, Home, PageDown and PageUp move by row, row end, row start and five rows', async () => {
    const { user } = setup();
    await user.tab();
    await user.keyboard('{ArrowDown}');
    expect(focusedLabel()).toMatch(/^Serial 11,/);
    await user.keyboard('{End}');
    expect(focusedLabel()).toMatch(/^Serial 20,/);
    await user.keyboard('{Home}');
    expect(focusedLabel()).toMatch(/^Serial 11,/);
    await user.keyboard('{PageDown}');
    expect(focusedLabel()).toMatch(/^Serial 21,/);
    await user.keyboard('{PageUp}');
    expect(focusedLabel()).toMatch(/^Serial 1,/);
  });

  it('stops at the grid edges instead of wrapping', async () => {
    const { user } = setup();
    await user.tab();
    await user.keyboard('{ArrowLeft}{ArrowUp}');
    expect(focusedLabel()).toMatch(/^Serial 1,/);
    await user.keyboard('{End}{ArrowRight}');
    expect(focusedLabel()).toMatch(/^Serial 10,/);
  });

  it('labels state for screen readers', () => {
    setup({ selected: [2] });
    expect(screen.getByRole('gridcell', { name: 'Serial 4, reserved by others' })).toBeInTheDocument();
    expect(screen.getByRole('gridcell', { name: 'Serial 3, sold' })).toBeInTheDocument();
    expect(screen.getByRole('gridcell', { name: 'Serial 6, reserved by you' })).toBeInTheDocument();
    expect(screen.getByRole('gridcell', { name: 'Serial 2, free, selected' })).toHaveAttribute('aria-selected', 'true');
    expect(cell(1)).toHaveAttribute('aria-selected', 'false');
  });

  it('announces when the selection limit is reached', () => {
    setup({ selected: [1, 2], maxSelectable: 2 });
    expect(screen.getByRole('status')).toHaveTextContent('Limit reached: deselect a serial to choose another.');
  });

  it('stays quiet below the limit', () => {
    setup({ selected: [1], maxSelectable: 2 });
    expect(screen.getByRole('status')).toHaveTextContent('');
  });
});
