import { LoginRequest } from '@dropvault/contracts';
import { useState, type FormEvent } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router';
import { ApiError } from '../../api/client';
import { Alert, Button, Card, Center, PasswordInput, Stack, Text, TextInput, Title } from '../../ui';
import { safeNext } from './safe-next';
import { useLogin, useSession } from './useSession';

/** Seeded demo accounts (README "Test logins"): admin, then players; a click only fills the form. */
const DEMO_ACCOUNTS = ['admin@dropvault.test', ...[1, 2, 3, 4, 5].map((n) => `player${n}@dropvault.test`)];
const DEMO_PASSWORD = 'dropvault';

export function LoginPage() {
  const [params] = useSearchParams();
  const next = safeNext(params.get('next'));
  const navigate = useNavigate();
  const { user } = useSession();
  const login = useLogin();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<{ email?: string; password?: string }>({});

  if (user && !login.isSuccess) return <Navigate to={next} replace />;

  const fillDemo = (demo: string): void => {
    setEmail(demo);
    setPassword(DEMO_PASSWORD);
    setErrors({});
  };

  const submit = (e: FormEvent): void => {
    e.preventDefault();
    const parsed = LoginRequest.safeParse({ email: email.trim(), password });
    if (!parsed.success) {
      const fields = parsed.error.flatten().fieldErrors;
      setErrors({ email: fields.email && 'Enter a valid email', password: fields.password && 'Enter your password' });
      return;
    }
    setErrors({});
    login.mutate(parsed.data, { onSuccess: () => navigate(next, { replace: true }) });
  };

  const failure = login.error instanceof ApiError && login.error.status === 401 ? 'Wrong email or password' : login.error ? 'Could not log in. Try again.' : null;

  return (
    <Center py="xl">
      <Card w={400} maw="100%">
        <form onSubmit={submit} noValidate>
          <Stack>
            <Title order={2}>Log in</Title>
            {failure && (
              <Alert color="red" role="alert">
                {failure}
              </Alert>
            )}
            <TextInput label="Email" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.currentTarget.value)} error={errors.email} required />
            <PasswordInput label="Password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.currentTarget.value)} error={errors.password} required />
            <Button type="submit" loading={login.isPending} fullWidth>
              Log in
            </Button>
            <Stack gap={4}>
              <Text size="xs" c="dimmed">
                Demo accounts (click to fill in):
              </Text>
              {DEMO_ACCOUNTS.map((demo) => (
                <Button key={demo} variant="subtle" size="compact-sm" justify="start" onClick={() => fillDemo(demo)}>
                  {demo}:{DEMO_PASSWORD}
                </Button>
              ))}
            </Stack>
          </Stack>
        </form>
      </Card>
    </Center>
  );
}
