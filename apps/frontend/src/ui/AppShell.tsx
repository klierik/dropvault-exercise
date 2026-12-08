import { Anchor, AppShell as MAppShell, Button, Container, Group, Text } from '@mantine/core';
import type { ReactNode } from 'react';
import { Link, NavLink } from 'react-router';

export interface NavItem {
  label: string;
  to: string;
}

/** Page frame: brand, nav (built by the caller from the session's role), user and logout. */
export function AppShell({
  nav,
  user,
  onLogout,
  children,
}: {
  nav: NavItem[];
  user?: { email: string } | null;
  onLogout?: () => void;
  children: ReactNode;
}) {
  return (
    <MAppShell header={{ height: 64 }} padding="md">
      <MAppShell.Header>
        <Container size="xl" h="100%">
          <Group h="100%" justify="space-between" wrap="nowrap">
            <Group gap="lg" wrap="nowrap">
              <Anchor component={Link} to="/" fw={800} fz="lg" underline="never">
                DropVault
              </Anchor>
              <Group gap="xs" component="nav" aria-label="Main">
                {nav.map((item) => (
                  <Button key={item.to} component={NavLink} to={item.to} end={item.to === '/'} variant="subtle" size="sm">
                    {item.label}
                  </Button>
                ))}
              </Group>
            </Group>
            <Group gap="sm" wrap="nowrap">
              {user ? (
                <>
                  <Text size="sm" c="dimmed" visibleFrom="sm">
                    {user.email}
                  </Text>
                  <Button variant="default" size="sm" onClick={onLogout}>
                    Log out
                  </Button>
                </>
              ) : (
                <Button component={Link} to="/login" size="sm">
                  Log in
                </Button>
              )}
            </Group>
          </Group>
        </Container>
      </MAppShell.Header>
      <MAppShell.Main>
        <Container size="xl">{children}</Container>
      </MAppShell.Main>
    </MAppShell>
  );
}
