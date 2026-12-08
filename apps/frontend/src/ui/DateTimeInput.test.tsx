import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithUi } from './test-utils';
import { DateTimeInput } from './DateTimeInput';

/** Controlled like a form uses it: the emitted value comes back as `value`. */
function Harness({ onChange }: { onChange: (iso: string | null) => void }) {
  const [value, setValue] = useState<string | null>(null);
  return (
    <DateTimeInput
      label="Opens"
      value={value}
      onChange={(v) => {
        setValue(v);
        onChange(v);
      }}
    />
  );
}

// The frontend test project runs with TZ=America/New_York (vite.config.ts), so local ≠ UTC.
describe('DateTimeInput', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 5, 12, 0));
  });
  afterEach(() => vi.useRealTimers());

  it('emits the local time as ISO UTC', async () => {
    const onChange = vi.fn();
    const user = userEvent.setup();
    renderWithUi(<Harness onChange={onChange} />);
    await user.click(screen.getByRole('button', { name: 'Opens' }));
    await user.click(screen.getByRole('button', { name: '10 December 2026' }));
    await user.type(screen.getByLabelText('Opens hours'), '09');
    await user.type(screen.getByLabelText('Opens minutes'), '30');
    await user.click(screen.getByRole('button', { name: 'Set Opens' }));

    // 09:30 in New York is 14:30 UTC: converted, not the local digits with a Z.
    expect(onChange).toHaveBeenLastCalledWith('2026-12-10T14:30:00.000Z');
  });

  it('shows an ISO value in local time and names the zone', () => {
    renderWithUi(<DateTimeInput label="Opens" value="2026-12-10T14:30:00.000Z" onChange={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Opens' })).toHaveTextContent('10 Dec 2026, 09:30');
    expect(screen.getByText('Times in America/New_York')).toBeInTheDocument();
  });
});
