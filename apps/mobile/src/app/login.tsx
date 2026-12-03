import { useState } from 'react';
import { KeyboardAvoidingView, Platform, View } from 'react-native';
import { Body, Button, ErrorBox, Field, Screen, Title, useTheme } from '../components/ui';
import { errorMessage } from '../lib/api';
import { useAuth } from '../lib/auth';

export default function Login() {
  const { login, loginMfa } = useAuth();
  const t = useTheme();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [mfaToken, setMfaToken] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [useRecovery, setUseRecovery] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: t.bg }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <Screen>
        <View style={{ height: 60 }} />
        <Title>{mfaToken ? 'Two-factor authentication' : 'Sign in'}</Title>
        {error ? <ErrorBox message={error} /> : null}
        {!mfaToken ? (
          <>
            <Field
              label="Email or phone"
              autoCapitalize="none"
              autoComplete="username"
              keyboardType="email-address"
              value={identifier}
              onChangeText={setIdentifier}
            />
            <Field
              label="Password"
              secureTextEntry
              autoComplete="password"
              value={password}
              onChangeText={setPassword}
            />
            <Button
              title="Sign in"
              loading={busy}
              disabled={!identifier || !password}
              onPress={() =>
                run(async () => {
                  const res = await login(identifier.trim(), password);
                  if (res.mfaToken) setMfaToken(res.mfaToken);
                })
              }
            />
            <Body muted>Forgot your password? Reset it from the website.</Body>
          </>
        ) : (
          <>
            <Body muted>
              {useRecovery
                ? 'Enter one of your recovery codes.'
                : 'Enter the 6-digit code from your authenticator app.'}
            </Body>
            <Field
              label={useRecovery ? 'Recovery code' : 'Authentication code'}
              autoCapitalize="none"
              keyboardType={useRecovery ? 'default' : 'number-pad'}
              autoComplete="one-time-code"
              value={code}
              onChangeText={setCode}
            />
            <Button
              title="Verify"
              loading={busy}
              disabled={!code}
              onPress={() =>
                run(() =>
                  loginMfa(
                    mfaToken,
                    useRecovery ? { recoveryCode: code.trim() } : { code: code.trim() },
                  ),
                )
              }
            />
            <Button
              title={useRecovery ? 'Use authenticator code' : 'Use a recovery code'}
              variant="secondary"
              onPress={() => {
                setUseRecovery(!useRecovery);
                setCode('');
              }}
            />
            <Button
              title="Start over"
              variant="secondary"
              onPress={() => {
                setMfaToken(null);
                setCode('');
                setPassword('');
              }}
            />
          </>
        )}
      </Screen>
    </KeyboardAvoidingView>
  );
}
