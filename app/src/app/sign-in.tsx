import { useState } from 'react';
import { Image, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Body, Button, ErrorText, H1, Small } from '../components/ui';
import { friendlyError } from '../lib/api';
import { isConfigured, supabase } from '../lib/supabase';
import { colors, fonts } from '../theme';

// Sign in with a 6-digit code sent by email: no passwords to forget.
export default function SignIn() {
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  async function sendCode() {
    setErr('');
    const e = email.trim().toLowerCase();
    if (!/^\S+@\S+\.\S+$/.test(e)) return setErr('Please enter a valid email address.');
    setBusy(true);
    const { error } = await supabase.auth.signInWithOtp({
      email: e,
      options: { shouldCreateUser: true, data: name.trim() ? { full_name: name.trim() } : undefined },
    });
    setBusy(false);
    if (error) return setErr(friendlyError(error));
    setStep('code');
  }

  async function verify() {
    setErr('');
    setBusy(true);
    const { error } = await supabase.auth.verifyOtp({ email: email.trim().toLowerCase(), token: code.trim(), type: 'email' });
    setBusy(false);
    if (error) setErr("That code didn't work. Check it, or send a new one.");
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.ink }}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={st.wrap} keyboardShouldPersistTaps="handled">
          <Image source={require('../../assets/brand/logo.png')} style={st.logo} resizeMode="contain" accessibilityLabel="Empower Her" />
          <H1 style={{ textAlign: 'center', marginTop: 24 }}>Book your next class</H1>
          <Body muted style={{ textAlign: 'center', marginTop: 8, marginBottom: 28 }}>
            Women only · Judgment free · Small groups of 7
          </Body>

          {!isConfigured && (
            <ErrorText>App not connected yet: add the Supabase URL and key to app/.env.</ErrorText>
          )}

          {step === 'email' ? (
            <View style={{ gap: 12 }}>
              <TextInput
                style={st.input}
                placeholder="Your name (new members)"
                placeholderTextColor={colors.text3}
                value={name}
                onChangeText={setName}
                autoComplete="name"
                textContentType="name"
              />
              <TextInput
                style={st.input}
                placeholder="Email address"
                placeholderTextColor={colors.text3}
                value={email}
                onChangeText={setEmail}
                autoCapitalize="none"
                autoComplete="email"
                keyboardType="email-address"
                textContentType="emailAddress"
                onSubmitEditing={sendCode}
              />
              <ErrorText>{err}</ErrorText>
              <Button title="Email me a sign-in code" onPress={sendCode} loading={busy} />
              <Small style={{ textAlign: 'center' }}>No password needed. We’ll email you a 6-digit code.</Small>
            </View>
          ) : (
            <View style={{ gap: 12 }}>
              <Body muted style={{ textAlign: 'center' }}>
                We sent a code to <Text style={{ color: colors.text, fontFamily: fonts.bodyBold }}>{email.trim()}</Text>
              </Body>
              <TextInput
                style={[st.input, st.code]}
                placeholder="000000"
                placeholderTextColor={colors.text3}
                value={code}
                onChangeText={(t) => setCode(t.replace(/\D/g, '').slice(0, 6))}
                keyboardType="number-pad"
                autoComplete="one-time-code"
                textContentType="oneTimeCode"
                maxLength={6}
                onSubmitEditing={verify}
              />
              <ErrorText>{err}</ErrorText>
              <Button title="Sign in" onPress={verify} loading={busy} disabled={code.length !== 6} />
              <Button title="Use a different email" kind="ghost" onPress={() => { setStep('email'); setCode(''); setErr(''); }} />
            </View>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const st = StyleSheet.create({
  wrap: { flexGrow: 1, justifyContent: 'center', padding: 24, maxWidth: 440, width: '100%', alignSelf: 'center' },
  logo: { width: 130, height: 145, alignSelf: 'center' },
  input: {
    height: 52,
    borderRadius: 16,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.line,
    color: colors.text,
    paddingHorizontal: 16,
    fontFamily: fonts.body,
    fontSize: 16,
  },
  code: { textAlign: 'center', fontFamily: fonts.display, fontSize: 28, letterSpacing: 8, height: 64 },
});
