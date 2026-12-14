import { useState } from 'react';
import { ScrollView, Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { a, AdminHeader, Field } from '../../components/admin';
import { Button, Card, ErrorText, Small } from '../../components/ui';
import { announce } from '../../lib/admin';
import { friendlyError } from '../../lib/api';
import { colors, fonts } from '../../theme';

export default function Announce() {
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [sent, setSent] = useState(false);

  async function send() {
    setErr('');
    setBusy(true);
    try {
      await announce(title.trim(), body.trim(), null);
      setSent(true);
      setTitle('');
      setBody('');
    } catch (e) {
      setErr(friendlyError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.ink }}>
      <AdminHeader title="Send a message" />
      <ScrollView contentContainerStyle={a.page}>
        <Small>Goes to every member as a notification and an email (unless they’ve turned emails off), and stays in their Messages.</Small>
        <Card style={{ gap: 14, marginTop: 16 }}>
          <Field label="Title" value={title} onChangeText={(v) => { setTitle(v); setSent(false); }} placeholder="e.g. Christmas timetable" maxLength={80} />
          <Field label="Message" value={body} onChangeText={(v) => { setBody(v); setSent(false); }} multiline placeholder="e.g. No classes 24–26 December. Merry Christmas!" maxLength={1000} />
          <Button title="Send to all members" disabled={!title.trim() || !body.trim()} loading={busy} onPress={send} />
        </Card>
        {sent ? <Text style={{ fontFamily: fonts.bodyBold, color: colors.green, textAlign: 'center', marginTop: 14 }}>Sent</Text> : null}
        <ErrorText>{err}</ErrorText>
        <Small style={{ marginTop: 20 }}>To message just one class, open the class from the dashboard.</Small>
      </ScrollView>
    </SafeAreaView>
  );
}
