import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ErrorState } from './ErrorState';
import { renderWithUi } from './test-utils';

describe('ErrorState', () => {
  it('shows the retry as busy while the retry runs', () => {
    renderWithUi(<ErrorState error={new Error('x')} onRetry={() => {}} retrying />);
    const retry = screen.getByRole('button', { name: /try again/i });
    expect(retry).toHaveAttribute('data-loading');
    expect(retry).toBeDisabled();
  });
});
