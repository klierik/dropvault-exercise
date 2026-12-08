import { Anchor, AppShell as MAppShell, Button, Container, Group, Text } from '@mantine/core';
import type { ReactNode } from 'react';
import { Link, NavLink, useMatch, useResolvedPath } from 'react-router';

export interface NavItem {
  label: string;
  to: string;
}

/**
 * A nav entry styled as current while its section is open (`/admin` stays current on `/admin/drops`;
 * `/` only on itself). NavLink adds `aria-current="page"`; the variant makes it visible.
 */
function NavButton({ item }: { item: NavItem }) {
  const end = item.to === '/';
  const current = useMatch({ path: useResolvedPath(item.to).pathname, end }) !== null;
  return (
    <Button component={NavLink} to={item.to} end={end} variant={current ? 'light' : 'subtle'} size="sm">
      {item.label}
    </Button>
  );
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
                  <NavButton key={item.to} item={item} />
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
