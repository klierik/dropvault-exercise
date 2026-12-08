import { notifications } from '@mantine/notifications';

/** Short-lived messages after an action. Errors from the API: pass ApiError.message. */
export const toast = {
  success: (message: string): void => {
    notifications.show({ color: 'vault', message });
  },
  error: (message: string): void => {
    notifications.show({ color: 'red', title: 'Something went wrong', message });
  },
};
