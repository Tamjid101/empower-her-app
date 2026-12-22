import { useEffect, useState } from 'react';
import { Linking, Text, View } from 'react-native';
import { getSettings, myAttendedCount, reviewPromptDone } from '../lib/api';
import { useSession } from '../lib/session';
import { colors, fonts } from '../theme';
import { Button, Small } from './ui';

// After her 5th class, ask once for a Google review (Fatima's link from Settings).
// Either button closes it for good.
export function ReviewCard() {
  const { profile, refreshProfile } = useSession();
  const [url, setUrl] = useState<string | null>(null);
  const [attended, setAttended] = useState(0);
  const [closed, setClosed] = useState(false);

  useEffect(() => {
    if (!profile || profile.review_prompt_done_at) return;
    getSettings().then((s) => setUrl(s.google_review_url?.trim() || null)).catch(() => {});
    myAttendedCount().then(setAttended).catch(() => {});
  }, [profile]);

  if (!profile || profile.review_prompt_done_at || closed || !url || attended < 5) return null;

  const done = () => {
    setClosed(true);
    reviewPromptDone().then(refreshProfile, () => {});
  };

  return (
    <View style={{ backgroundColor: colors.card, borderRadius: 16, borderWidth: 1.5, borderColor: colors.pink, padding: 16, gap: 10 }}>
      <Text style={{ fontFamily: fonts.display, fontSize: 20, lineHeight: 24, color: colors.text, textTransform: 'uppercase' }}>Loving Empower Her? ⭐</Text>
      <Small>
        You’ve done {attended} classes, amazing! A quick Google review helps other women find us, and it would mean the world to Fatima.
      </Small>
      <Button
        title="Leave a Google review"
        onPress={() => {
          Linking.openURL(url).catch(() => {});
          done();
        }}
      />
      <Button kind="ghost" title="Not now" onPress={done} />
    </View>
  );
}
