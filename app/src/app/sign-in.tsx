import { router, useLocalSearchParams } from 'expo-router';
import { hasReferral, rememberReferral } from '../lib/referral';
import { LaunchCountdown } from '../components/LaunchCountdown';
import { useEffect, useState } from 'react';
import { Image, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { InstallHint } from '../components/InstallHint';
import { Body, Button, ErrorText, Field, Small } from '../components/ui';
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
  // invited by a friend (?ref=CODE): keep the code until she's signed up, then it's claimed
  const { ref } = useLocalSearchParams<{ ref?: string }>();
  const [invited, setInvited] = useState(false);
  useEffect(() => {
    rememberReferral(ref);
    setInvited(hasReferral());
  }, [ref]);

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
          <Image source={require('../../assets/brand/mark.png')} style={st.mark} resizeMode="contain" accessibilityLabel="Empower Her Club" />
          <Text accessibilityRole="header" style={st.title}>
            {step === 'email' ? 'Book your\nnext class.' : 'Check your\nemail.'}
          </Text>
          <View style={st.tags}>
            {['Women only', 'Judgment free', 'Small groups'].map((t) => (
              <Text key={t} style={st.tag}>
                {t}
              </Text>
            ))}
          </View>

          {!isConfigured && <ErrorText>App not connected yet: add the Supabase URL and key to app/.env.</ErrorText>}

          {step === 'email' ? (
            <View style={{ gap: 16 }}>
              <LaunchCountdown compact />
              {invited ? (
                <View style={{ backgroundColor: 'rgba(228,31,144,0.14)', borderColor: colors.pink, borderWidth: 1, borderRadius: 12, padding: 12 }}>
                  <Text style={{ fontFamily: fonts.bodyBold, color: colors.text, fontSize: 15 }}>A friend invited you 💕</Text>
                  <Small>Join with your email below and your first class is free.</Small>
                </View>
              ) : null}
              <Small>Members and new joiners both start here: enter your email and we’ll send you a code.</Small>
              <Field
                label="Email address"
                value={email}
                onChangeText={setEmail}
                autoCapitalize="none"
                autoComplete="email"
                keyboardType="email-address"
                textContentType="emailAddress"
                returnKeyType="send"
                onSubmitEditing={sendCode}
              />
              <Field label="Your name (only if you’re new)" value={name} onChangeText={setName} autoComplete="name" textContentType="name" returnKeyType="next" />
              <ErrorText>{err}</ErrorText>
              <Button title="Email me a sign-in code" onPress={sendCode} loading={busy} />
              <Small style={{ textAlign: 'center' }}>No password. We’ll email you a 6-digit code.</Small>
              <Small style={{ textAlign: 'center' }}>
                By signing in you agree to our{' '}
                <Text accessibilityRole="link" onPress={() => router.push('/privacy')} style={{ color: colors.hot, fontFamily: fonts.bodySemi, textDecorationLine: 'underline' }}>
                  privacy policy
                </Text>
                .
              </Small>
              <View style={{ marginTop: 12 }}>
                <InstallHint dismissible={false} />
              </View>
            </View>
          ) : (
            <View style={{ gap: 16 }}>
              <Body muted>
                We sent a 6-digit code to <Text style={{ color: colors.text, fontFamily: fonts.bodyBold }}>{email.trim()}</Text>. It can take a minute to arrive.
              </Body>
              <Field
                label="Sign-in code"
                style={st.code}
                placeholder="000000"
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
  mark: { width: 54, height: 72 },
  title: { fontFamily: fonts.display, fontSize: 44, lineHeight: 46, color: colors.text, textTransform: 'uppercase', marginTop: 22 },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 16, marginBottom: 30 },
  tag: { fontFamily: fonts.bodyBold, fontSize: 13, color: colors.hot, borderWidth: 1.5, borderColor: colors.pink, borderRadius: 13, paddingHorizontal: 10, paddingVertical: 4, overflow: 'hidden' },
  code: { textAlign: 'center', fontFamily: fonts.display, fontSize: 30, letterSpacing: 10, height: 66 },
});
