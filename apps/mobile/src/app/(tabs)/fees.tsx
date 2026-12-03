import { useQuery } from '@tanstack/react-query';
import * as WebBrowser from 'expo-web-browser';
import { View } from 'react-native';
import {
  Badge,
  Body,
  Button,
  Card,
  Empty,
  ErrorBox,
  Loading,
  Screen,
  Title,
} from '../../components/ui';
import { api, errorMessage, formatDate, formatInr } from '../../lib/api';
import { WEB_URL } from '../../lib/config';

interface Mine {
  onlinePayments: boolean;
  totals: { billedPaise: number; paidPaise: number; duePaise: number; overduePaise: number };
  invoices: {
    id: string;
    invoiceNo: string;
    title: string;
    dueDate: string;
    totalPaise: number;
    balancePaise: number;
    overdue: boolean;
    status: string;
  }[];
}

export default function Fees() {
  const q = useQuery({ queryKey: ['my-fees'], queryFn: () => api.get<Mine>('/fees/me') });
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorBox message={errorMessage(q.error)} onRetry={() => q.refetch()} />;
  const d = q.data!;
  return (
    <Screen refreshing={q.isRefetching} onRefresh={() => q.refetch()}>
      <Card>
        <Body muted>Balance due</Body>
        <Title>{formatInr(d.totals.duePaise)}</Title>
        {d.totals.overduePaise > 0 ? (
          <Body style={{ color: '#dc2626' }}>{formatInr(d.totals.overduePaise)} overdue</Body>
        ) : null}
        <Body muted>
          Paid {formatInr(d.totals.paidPaise)} of {formatInr(d.totals.billedPaise)}
        </Body>
        {d.totals.duePaise > 0 && d.onlinePayments ? (
          // Payment happens in Razorpay Checkout on the website (no card data touches the app).
          <Button
            title="Pay online"
            onPress={() => WebBrowser.openBrowserAsync(`${WEB_URL}/my/fees`)}
          />
        ) : null}
      </Card>
      {!d.invoices.length ? (
        <Empty text="No invoices." />
      ) : (
        d.invoices.map((inv) => (
          <Card key={inv.id}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
              <Title>{inv.title}</Title>
              <Badge
                label={inv.overdue ? 'overdue' : inv.status.replace('_', ' ').toLowerCase()}
                tone={
                  inv.overdue
                    ? 'danger'
                    : inv.status === 'PAID'
                      ? 'success'
                      : inv.status === 'CANCELLED'
                        ? 'muted'
                        : 'warn'
                }
              />
            </View>
            <Body muted>
              {inv.invoiceNo} · due {formatDate(inv.dueDate)}
            </Body>
            <Body>
              {formatInr(inv.totalPaise)}
              {inv.balancePaise > 0 && inv.status !== 'CANCELLED'
                ? ` · ${formatInr(inv.balancePaise)} due`
                : ''}
            </Body>
          </Card>
        ))
      )}
    </Screen>
  );
}
