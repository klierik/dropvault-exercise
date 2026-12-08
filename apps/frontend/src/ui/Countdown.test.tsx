import { act, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { serverClock } from '../api/server-clock';
import { Countdown } from './Countdown';
import { renderWithUi } from './test-utils';

// The browser clock is deliberately far from server time: the countdown must follow the server.
const LOCAL = new Date('2030-06-01T12:00:00Z');
const syncServer = (iso: string): void => serverClock.sync(iso, Date.now());

describe('<Countdown>', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] });
    vi.setSystemTime(LOCAL);
    syncServer('2026-01-01T00:07:00Z');
  });
  afterEach(() => vi.useRealTimers());

  it('shows the time left on the server clock as mm:ss', () => {
    renderWithUi(<Countdown to="2026-01-01T00:08:30Z" />);
    expect(screen.getByRole('timer')).toHaveTextContent('01:30');
    act(() => vi.advanceTimersByTime(1_000));
    expect(screen.getByRole('timer')).toHaveTextContent('01:29');
  });

  it('shows hh:mm:ss from one hour', () => {
    renderWithUi(<Countdown to="2026-01-01T01:07:05Z" />);
    expect(screen.getByRole('timer')).toHaveTextContent('01:00:05');
  });

  it('renders 00:00 and calls onDone exactly once when the target is already past', () => {
    const onDone = vi.fn();
    renderWithUi(<Countdown to="2026-01-01T00:06:00Z" onDone={onDone} />);
    expect(screen.getByRole('timer')).toHaveTextContent('00:00');
    act(() => vi.advanceTimersByTime(3_000));
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it('expires on the next response when the server clock jumps past the target', () => {
    const onDone = vi.fn();
    renderWithUi(<Countdown to="2026-01-01T00:08:30Z" onDone={onDone} />);
    expect(onDone).not.toHaveBeenCalled();
    act(() => syncServer('2026-01-01T00:14:00Z')); // e.g. /__test/clock/advance 7 min, then any API response
    expect(screen.getByRole('timer')).toHaveTextContent('00:00');
    expect(onDone).toHaveBeenCalledTimes(1);
  });
});
