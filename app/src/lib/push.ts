import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { supabase } from './supabase';

// show notifications even while the app is open (phones only; the web dashboard has no push)
if (Platform.OS !== 'web') {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}

// Ask for permission once signed in and save this phone's push token to the member's profile.
export async function registerForPush(userId: string) {
  if (Platform.OS === 'web' || !Device.isDevice) return null;

  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('default', {
      name: 'Class updates',
      // eslint-disable-next-line import/namespace -- exported via a re-export the lint resolver can't follow (tsc checks it)
      importance: Notifications.AndroidImportance.HIGH,
      lightColor: '#E41F90',
    });
  }

  let { status } = await Notifications.getPermissionsAsync();
  if (status !== 'granted') status = (await Notifications.requestPermissionsAsync()).status;
  if (status !== 'granted') return null;

  const projectId = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
  if (!projectId) return null; // set after `eas init`
  const token = (await Notifications.getExpoPushTokenAsync({ projectId })).data;
  // also takes this phone's token off anyone else who used it before (a shared phone)
  await supabase.rpc('save_expo_push_token', { p_token: token });
  return token;
}
