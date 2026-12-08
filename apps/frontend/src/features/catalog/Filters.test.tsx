import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { stubApi } from '../../app/test-app';
import { UiProvider } from '../../ui';
import { Filters } from './Filters';
import { EMPTY_FILTERS, type CatalogFilters } from './query-params';

afterEach(() => vi.unstubAllGlobals());

function setup() {
  stubApi({ 'GET /games': { status: 200, body: [] } });
  const onChange = vi.fn();
  const client = new QueryClient();
  const ui = (value: CatalogFilters) => (
    <QueryClientProvider client={client}>
      <UiProvider env="test">
        <Filters value={value} onChange={onChange} />
      </UiProvider>
    </QueryClientProvider>
  );
  const view = render(ui(EMPTY_FILTERS));
  return { onChange, rerender: (v: CatalogFilters) => view.rerender(ui(v)) };
}

describe('catalog filters: search box', () => {
  it('keeps typing that happened before its own search came back through the URL', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { onChange, rerender } = setup();
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const search = screen.getByRole('textbox', { name: 'Search' });
    await user.type(search, 'dragon');
    await act(() => vi.advanceTimersByTimeAsync(400));
    expect(onChange).toHaveBeenLastCalledWith({ q: 'dragon' }, { replace: true });
    await user.type(search, ' s');
    // The URL catches up only now, with the q pushed before " s" was typed.
    rerender({ ...EMPTY_FILTERS, q: 'dragon' });
    expect(search).toHaveValue('dragon s');
    vi.useRealTimers();
  });

  it('takes a q it did not send (Back, Clear filters)', () => {
    const { rerender } = setup();
    rerender({ ...EMPTY_FILTERS, q: 'phoenix' });
    expect(screen.getByRole('textbox', { name: 'Search' })).toHaveValue('phoenix');
  });
});

describe('catalog filters: price', () => {
  it('shows 0 and 100 as the price placeholders', () => {
    setup();
    expect(screen.getByRole('textbox', { name: 'Price from' })).toHaveAttribute('placeholder', '0');
    expect(screen.getByRole('textbox', { name: 'to' })).toHaveAttribute('placeholder', '100');
  });
});
