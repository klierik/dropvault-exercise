import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithUi } from '../test-utils';
import { DateTimeRangePicker, type DateTimeRange } from './DateTimeRangePicker';

const EMPTY: DateTimeRange = { from: null, to: null };

function setup(value: DateTimeRange = EMPTY) {
  const onChange = vi.fn();
  const user = userEvent.setup();
  renderWithUi(<DateTimeRangePicker value={value} onChange={onChange} />);
  return { user, onChange };
}

async function setTime(user: ReturnType<typeof userEvent.setup>, label: string, value: string) {
  const input = screen.getByLabelText(label);
  await user.clear(input);
  await user.type(input, value);
}

// The frontend test project runs with TZ=America/New_York (vite.config.ts), so local ≠ UTC.
describe('DateTimeRangePicker', () => {
  beforeEach(() => {
    // Only Date is faked: the calendar opens on December 2026; timers stay real for user-event.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 5, 12, 0));
  });
  afterEach(() => vi.useRealTimers());

  it('emits the local wall times as ISO UTC', async () => {
    const { user, onChange } = setup();
    await user.click(screen.getByRole('button', { name: /any time/i }));
    await user.click(screen.getByRole('button', { name: '10 December 2026' }));
    await user.click(screen.getByRole('button', { name: '12 December 2026' }));
    await setTime(user, 'From time', '09:30');
    await setTime(user, 'To time', '18:00');
    await user.click(screen.getByRole('button', { name: 'Apply' }));

    expect(onChange).toHaveBeenCalledTimes(1);
    const emitted = onChange.mock.calls[0]![0] as DateTimeRange;
    expect(emitted).toEqual({
      from: new Date(2026, 11, 10, 9, 30).toISOString(),
      // The end covers its whole minute: the API's opensTo is inclusive, so 18:00:30 still counts.
      to: new Date(2026, 11, 12, 18, 0, 59, 999).toISOString(),
    });
    // 09:30 in New York is 14:30 UTC: the value is converted, not the local digits with a Z.
    expect(emitted.from).toBe('2026-12-10T14:30:00.000Z');
  });

  it('opens on Enter and closes on Escape without emitting', async () => {
    const { user, onChange } = setup();
    screen.getByRole('button', { name: /any time/i }).focus();
    await user.keyboard('{Enter}');
    expect(await screen.findByRole('button', { name: 'Apply' })).toBeVisible();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('button', { name: 'Apply' })).not.toBeInTheDocument();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('disables Apply when the start is after the end', async () => {
    const { user } = setup();
    await user.click(screen.getByRole('button', { name: /any time/i }));
    await user.click(screen.getByRole('button', { name: '10 December 2026' }));
    await user.click(screen.getByRole('button', { name: '10 December 2026' }));
    await setTime(user, 'From time', '18:00');
    await setTime(user, 'To time', '09:30');

    const apply = screen.getByRole('button', { name: 'Apply' });
    expect(apply).toBeDisabled();
    expect(apply).toHaveAccessibleDescription('Start must be before end');
  });

  it('shows the current value in local time when reopened, and Clear empties it', async () => {
    const { user, onChange } = setup({ from: '2026-12-10T14:30:00.000Z', to: '2026-12-12T23:00:00.000Z' });
    const trigger = screen.getByRole('button', { name: /10 Dec 2026, 09:30 – 12 Dec 2026, 18:00/ });
    await user.click(trigger);
    expect(screen.getByLabelText('From time')).toHaveValue('09:30');
    expect(screen.getByLabelText('To time')).toHaveValue('18:00');
    await user.click(screen.getByRole('button', { name: 'Clear' }));
    expect(onChange).toHaveBeenCalledWith({ from: null, to: null });
  });

  it('names the browser time zone', async () => {
    const { user } = setup();
    await user.click(screen.getByRole('button', { name: /any time/i }));
    expect(screen.getByText(/America\/New_York/)).toBeInTheDocument();
  });

  it('one picked day with no end means open-ended: from that moment on', async () => {
    const { user, onChange } = setup();
    await user.click(screen.getByRole('button', { name: /any time/i }));
    await user.click(screen.getByRole('button', { name: '10 December 2026' }));
    await setTime(user, 'From time', '09:30');
    await user.click(screen.getByRole('button', { name: 'Apply' }));
    expect(onChange).toHaveBeenCalledWith({ from: '2026-12-10T14:30:00.000Z', to: null });
  });

  it('reapplying a from-only range keeps it open-ended', async () => {
    const { user, onChange } = setup({ from: '2026-12-10T14:30:00.000Z', to: null });
    await user.click(screen.getByRole('button', { name: /From 10 Dec 2026, 09:30/ }));
    await user.click(screen.getByRole('button', { name: 'Apply' }));
    expect(onChange).toHaveBeenCalledWith({ from: '2026-12-10T14:30:00.000Z', to: null });
  });

  it('the default end time 23:59 covers the whole last minute of the day', async () => {
    const { user, onChange } = setup();
    await user.click(screen.getByRole('button', { name: /any time/i }));
    await user.click(screen.getByRole('button', { name: '10 December 2026' }));
    await user.click(screen.getByRole('button', { name: '12 December 2026' }));
    await user.click(screen.getByRole('button', { name: 'Apply' }));
    expect(onChange).toHaveBeenCalledWith({
      from: new Date(2026, 11, 10, 0, 0).toISOString(),
      to: new Date(2026, 11, 12, 23, 59, 59, 999).toISOString(),
    });
  });
});
