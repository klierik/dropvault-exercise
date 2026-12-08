import type { UnitCell, UnitCellState } from '@dropvault/contracts';
import { Group, Text } from '@mantine/core';
import { type KeyboardEvent, useEffect, useRef, useState } from 'react';
import './serial-picker.css';

export interface SerialPickerProps {
  cells: UnitCell[];
  selected: number[];
  /** New selections stop here (deselecting always works). The caller passes the remaining per-player limit. */
  maxSelectable: number;
  onChange: (serials: number[]) => void;
  columns?: number;
  /** Accessible name of the grid. */
  label?: string;
}

const STATE_TEXT: Record<UnitCellState, string> = {
  free: 'free',
  reserved_by_others: 'reserved by others',
  reserved_by_me: 'reserved by you',
  sold: 'sold',
};

/** Marks drawn in the cell so states never differ by colour alone (patterns come from the CSS class). */
const STATE_MARK: Record<UnitCellState, string> = { free: '', reserved_by_others: '', reserved_by_me: '•', sold: '✕' };

const PAGE_ROWS = 5;

/**
 * Keyboard-accessible serial grid (WAI-ARIA grid pattern). One cell is in the tab order (roving tabindex);
 * Arrows move, Home/End go to the row's ends, PageUp/PageDown move five rows, Enter/Space toggle.
 * Only `free` cells can be selected; sold and reserved-by-others cells are aria-disabled.
 */
export function SerialPicker({ cells, selected, maxSelectable, onChange, columns = 10, label = 'Serials' }: SerialPickerProps) {
  const [focus, setFocus] = useState(() => initialFocus(cells, selected));
  const refs = useRef<(HTMLDivElement | null)[]>([]);
  const moved = useRef(false);

  // The grid can shrink or reorder on refetch: keep the tab stop on an existing cell.
  const active = Math.min(focus, Math.max(0, cells.length - 1));

  useEffect(() => {
    if (moved.current) {
      moved.current = false;
      refs.current[active]?.focus();
    }
  }, [active]);

  const selectedSet = new Set(selected);

  const toggle = (cell: UnitCell): void => {
    if (selectedSet.has(cell.serial)) {
      onChange(selected.filter((s) => s !== cell.serial));
      return;
    }
    if (cell.state !== 'free' || selected.length >= maxSelectable) return;
    onChange([...selected, cell.serial]);
  };

  const moveTo = (index: number): void => {
    moved.current = true;
    setFocus(index);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>, index: number): void => {
    const last = cells.length - 1;
    const row = Math.floor(index / columns);
    const rowStart = row * columns;
    const rowEnd = Math.min(rowStart + columns - 1, last);
    const lastRow = Math.floor(last / columns);
    const col = index - rowStart;
    // Same column in another row, clamped to the grid (the last row may be short).
    const toRow = (r: number): number => Math.min(Math.max(0, Math.min(r, lastRow)) * columns + col, last);

    let next: number;
    switch (e.key) {
      case 'ArrowRight':
        next = Math.min(index + 1, rowEnd);
        break;
      case 'ArrowLeft':
        next = Math.max(index - 1, rowStart);
        break;
      case 'ArrowDown':
        next = toRow(row + 1);
        break;
      case 'ArrowUp':
        next = toRow(row - 1);
        break;
      case 'Home':
        next = rowStart;
        break;
      case 'End':
        next = rowEnd;
        break;
      case 'PageDown':
        next = toRow(row + PAGE_ROWS);
        break;
      case 'PageUp':
        next = toRow(row - PAGE_ROWS);
        break;
      case 'Enter':
      case ' ':
        e.preventDefault();
        toggle(cells[index]!);
        return;
      default:
        return;
    }
    e.preventDefault();
    moveTo(next);
  };

  const rows: UnitCell[][] = [];
  for (let i = 0; i < cells.length; i += columns) rows.push(cells.slice(i, i + columns));

  return (
    <div>
      <div role="grid" aria-label={label} className="sp-grid" style={{ ['--sp-columns' as string]: columns }}>
        {rows.map((row, r) => (
          <div role="row" key={r} className="sp-row">
            {row.map((cell, c) => {
              const index = r * columns + c;
              const isSelected = selectedSet.has(cell.serial);
              const disabled = cell.state === 'sold' || cell.state === 'reserved_by_others';
              const selectable = cell.state === 'free';
              return (
                <div
                  key={cell.serial}
                  ref={(el) => {
                    refs.current[index] = el;
                  }}
                  role="gridcell"
                  tabIndex={index === active ? 0 : -1}
                  aria-label={`Serial ${cell.serial}, ${STATE_TEXT[cell.state]}${isSelected ? ', selected' : ''}`}
                  aria-selected={selectable ? isSelected : undefined}
                  aria-disabled={disabled ? true : undefined}
                  className={`sp-cell sp-${cell.state}${isSelected ? ' sp-selected' : ''}`}
                  onClick={() => {
                    setFocus(index);
                    toggle(cell);
                  }}
                  onKeyDown={(e) => onKeyDown(e, index)}
                >
                  <span aria-hidden="true">{cell.serial}</span>
                  <span aria-hidden="true" className="sp-mark">
                    {isSelected ? '✓' : STATE_MARK[cell.state]}
                  </span>
                </div>
              );
            })}
          </div>
        ))}
      </div>
      {/* Always rendered so screen readers announce the change, not a node appearing. */}
      <Text size="sm" c="dimmed" mt="xs" role="status" aria-live="polite">
        {maxSelectable > 0 && selected.length >= maxSelectable ? 'Limit reached: deselect a serial to choose another.' : ''}
      </Text>
      <Group gap="md" mt="xs" aria-hidden="true">
        {(['free', 'reserved_by_me', 'reserved_by_others', 'sold'] as const).map((s) => (
          <Group key={s} gap={6}>
            <span className={`sp-swatch sp-${s}`} />
            <Text size="xs">{STATE_TEXT[s]}</Text>
          </Group>
        ))}
        <Group gap={6}>
          <span className="sp-swatch sp-free sp-selected" />
          <Text size="xs">selected</Text>
        </Group>
      </Group>
    </div>
  );
}

function initialFocus(cells: UnitCell[], selected: number[]): number {
  const firstSelected = cells.findIndex((c) => selected.includes(c.serial));
  if (firstSelected >= 0) return firstSelected;
  const firstFree = cells.findIndex((c) => c.state === 'free');
  return firstFree >= 0 ? firstFree : 0;
}
