import { render, type RenderResult } from '@testing-library/react';
import type { ReactNode } from 'react';
import { UiProvider } from './UiProvider';

/** Renders inside the themed provider, as the app does. */
export function renderWithUi(ui: ReactNode): RenderResult {
  return render(ui, { wrapper: ({ children }) => <UiProvider env="test">{children}</UiProvider> });
}
