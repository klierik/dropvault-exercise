import { Button, type ButtonProps } from '@mantine/core';
import { Link } from 'react-router';

/** A route link that looks like the themed button (navigation stays a link: middle-click, copy URL). */
export function ButtonLink({ to, ...props }: ButtonProps & { to: string }) {
  return <Button component={Link} to={to} {...props} />;
}
