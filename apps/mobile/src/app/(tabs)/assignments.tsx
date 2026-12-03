import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as DocumentPicker from 'expo-document-picker';
import * as WebBrowser from 'expo-web-browser';
import { useState } from 'react';
import { View } from 'react-native';
import {
  Badge,
  Body,
  Button,
  Card,
  Empty,
  ErrorBox,
  Field,
  Loading,
  Screen,
  Title,
} from '../../components/ui';
import { api, errorMessage, formatDateTime } from '../../lib/api';
import { WEB_URL } from '../../lib/config';

interface Assignment {
  id: string;
  title: string;
  instructions: string;
  dueAt: string;
  maxMarks: number;
  allowLate: boolean;
  status: 'PUBLISHED' | 'CLOSED';
  batch: { name: string };
  mySubmission: {
    text: string | null;
    late: boolean;
    marks: string | null;
    feedback: string | null;
    gradedAt: string | null;
    attachments?: { media: { id: string; originalName: string } }[];
  } | null;
}
interface Exam {
  id: string;
  title: string;
  mode: 'ONLINE' | 'OFFLINE';
  startsAt: string;
  endsAt: string;
  status: string;
}
type Attachment = { id: string; originalName: string };

function AssignmentCard({ a }: { a: Assignment }) {
  const qc = useQueryClient();
  const sub = a.mySubmission;
  const [open, setOpen] = useState(false);
  const [text, setText] = useState(sub?.text ?? '');
  const [files, setFiles] = useState<Attachment[]>(sub?.attachments?.map((x) => x.media) ?? []);
  const [uploading, setUploading] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [now] = useState(() => Date.now());
  const overdue = new Date(a.dueAt).getTime() < now;
  const canSubmit = a.status === 'PUBLISHED' && !sub?.gradedAt && (!overdue || a.allowLate);
  const save = useMutation({
    mutationFn: () =>
      api.put(`/assignments/${a.id}/submission`, {
        text: text.trim() || undefined,
        attachmentIds: files.map((f) => f.id),
      }),
    onSuccess: async () => {
      setOpen(false);
      await qc.invalidateQueries({ queryKey: ['my-assignments'] });
    },
  });

  async function attach() {
    setError(null);
    const pick = await DocumentPicker.getDocumentAsync({
      type: ['application/pdf', 'image/png', 'image/jpeg', 'image/webp'],
      copyToCacheDirectory: true,
    });
    if (pick.canceled || !pick.assets[0]) return;
    const f = pick.assets[0];
    const form = new FormData();
    // React Native's FormData accepts { uri, name, type } file descriptors.
    form.append('file', {
      uri: f.uri,
      name: f.name,
      type: f.mimeType ?? 'application/octet-stream',
    } as unknown as Blob);
    setUploading(0);
    try {
      const m = await api.upload<Attachment>(
        `/assignments/${a.id}/attachments`,
        form,
        setUploading,
      );
      setFiles((prev) => [...prev, { id: m.id, originalName: m.originalName }]);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setUploading(null);
    }
  }

  return (
    <Card>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
        <Title>{a.title}</Title>
        {sub?.gradedAt ? (
          <Badge label={`${Number(sub.marks)}/${a.maxMarks}`} tone="success" />
        ) : sub ? (
          <Badge label={sub.late ? 'submitted late' : 'submitted'} tone="brand" />
        ) : overdue ? (
          <Badge label="overdue" tone="danger" />
        ) : (
          <Badge label="to do" tone="warn" />
        )}
      </View>
      <Body muted>
        {a.batch.name} · {a.maxMarks} marks · due {formatDateTime(a.dueAt)}
      </Body>
      <Body>{a.instructions}</Body>
      {sub?.feedback ? <Body muted>Feedback: {sub.feedback}</Body> : null}
      {error ? <ErrorBox message={error} /> : null}
      {save.error ? <ErrorBox message={errorMessage(save.error)} /> : null}
      {open ? (
        <View style={{ gap: 8 }}>
          <Field
            label="Your answer"
            multiline
            numberOfLines={6}
            style={{ minHeight: 120, textAlignVertical: 'top' }}
            value={text}
            onChangeText={setText}
          />
          {files.map((f) => (
            <View
              key={f.id}
              style={{
                flexDirection: 'row',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}
            >
              <Body>📎 {f.originalName}</Body>
              <Button
                title="Remove"
                variant="secondary"
                onPress={() => setFiles(files.filter((x) => x.id !== f.id))}
              />
            </View>
          ))}
          {files.length < 5 ? (
            <Button
              title={
                uploading !== null
                  ? `Uploading ${Math.round(uploading * 100)}%`
                  : 'Attach PDF or photo'
              }
              variant="secondary"
              loading={uploading !== null}
              onPress={attach}
            />
          ) : null}
          <Button
            title={overdue ? 'Submit late' : 'Submit'}
            loading={save.isPending}
            disabled={!text.trim() && !files.length}
            onPress={() => save.mutate()}
          />
          <Button title="Cancel" variant="secondary" onPress={() => setOpen(false)} />
        </View>
      ) : canSubmit ? (
        <Button
          title={sub ? 'Edit submission' : 'Submit'}
          variant={sub ? 'secondary' : 'primary'}
          onPress={() => setOpen(true)}
        />
      ) : null}
    </Card>
  );
}

export default function Assignments() {
  const q = useQuery({
    queryKey: ['my-assignments'],
    queryFn: () => api.get<Assignment[]>('/assignments/me'),
  });
  const exams = useQuery({ queryKey: ['my-exams'], queryFn: () => api.get<Exam[]>('/exams/me') });
  const [now] = useState(() => Date.now());
  const upcoming = exams.data?.filter((e) => new Date(e.endsAt).getTime() > now) ?? [];
  return (
    <Screen
      refreshing={q.isRefetching}
      onRefresh={() => {
        void q.refetch();
        void exams.refetch();
      }}
    >
      <Title>Exams</Title>
      {exams.error ? (
        <ErrorBox message={errorMessage(exams.error)} />
      ) : !upcoming.length ? (
        <Empty text="No upcoming exams." />
      ) : (
        upcoming.map((e) => (
          <Card key={e.id}>
            <Title>{e.title}</Title>
            <Body muted>
              {e.mode === 'ONLINE' ? 'Online' : 'In person'} · {formatDateTime(e.startsAt)}
            </Body>
            {e.mode === 'ONLINE' ? (
              // Timed exams are taken on the web, where the full exam interface is available.
              <Button
                title="Open exam on the web"
                variant="secondary"
                onPress={() => WebBrowser.openBrowserAsync(`${WEB_URL}/my/exams/${e.id}`)}
              />
            ) : null}
          </Card>
        ))
      )}
      <Title>Assignments</Title>
      {q.isLoading ? (
        <Loading />
      ) : q.error ? (
        <ErrorBox message={errorMessage(q.error)} onRetry={() => q.refetch()} />
      ) : !q.data?.length ? (
        <Empty text="No assignments yet." />
      ) : (
        q.data.map((a) => <AssignmentCard key={a.id} a={a} />)
      )}
    </Screen>
  );
}
