import { Alert, Button, Stack, Text } from '@mantine/core';
import { ApiError } from '../api/client';

/** Shown when a query fails. Uses the server's message for ApiError, a generic line otherwise. */
export function ErrorState({ error, onRetry, retrying = false }: { error: unknown; onRetry?: () => void; retrying?: boolean }) {
  const message = error instanceof ApiError ? error.message : 'Could not reach the server.';
  return (
    <Alert color="red" title="Could not load this" role="alert">
      <Stack gap="sm" align="start">
        <Text size="sm">{message}</Text>
        {onRetry && (
          <Button size="xs" variant="light" color="red" onClick={onRetry} loading={retrying}>
            Try again
          </Button>
        )}
      </Stack>
    </Alert>
  );
}
