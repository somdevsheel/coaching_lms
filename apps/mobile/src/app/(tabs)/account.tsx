import { ROLE_LABELS, type SystemRole } from '@cip/shared-types';
import * as WebBrowser from 'expo-web-browser';
import { useState } from 'react';
import { Body, Button, Card, Screen, Title } from '../../components/ui';
import { useAuth } from '../../lib/auth';
import { WEB_URL } from '../../lib/config';

export default function Account() {
  const { user, logout } = useAuth();
  const [busy, setBusy] = useState(false);
  if (!user) return null;
  return (
    <Screen>
      <Card>
        <Title>
          {user.firstName} {user.lastName}
        </Title>
        <Body muted>{user.roles.map((r) => ROLE_LABELS[r as SystemRole] ?? r).join(', ')}</Body>
        {user.email ? <Body>{user.email}</Body> : null}
      </Card>
      <Button
        title="Security settings (website)"
        variant="secondary"
        onPress={() => WebBrowser.openBrowserAsync(`${WEB_URL}/account`)}
      />
      <Button
        title="Sign out"
        variant="danger"
        loading={busy}
        onPress={async () => {
          setBusy(true);
          try {
            await logout();
          } finally {
            setBusy(false);
          }
        }}
      />
    </Screen>
  );
}
