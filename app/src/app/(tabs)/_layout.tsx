import { Tabs } from 'expo-router';
import { View } from 'react-native';
import { AppTour } from '../../components/AppTour';
import { CalendarIcon, HomeIcon, PersonIcon, TicketIcon } from '../../components/icons';
import { useSession } from '../../lib/session';
import { colors, fonts } from '../../theme';

export default function TabsLayout() {
  const { unread } = useSession();
  return (
    <View style={{ flex: 1 }}>
      <Tabs
        screenOptions={{
          headerShown: false,
          sceneStyle: { backgroundColor: colors.ink },
          tabBarActiveTintColor: colors.hot,
          tabBarInactiveTintColor: colors.text2,
          tabBarStyle: {
            backgroundColor: colors.ink,
            borderTopColor: 'rgba(244,239,234,0.12)',
            height: 84,
            paddingTop: 8,
          },
          tabBarLabelPosition: 'below-icon',
        tabBarLabelStyle: { fontFamily: fonts.bodySemi, fontSize: 11 },
        }}
      >
        <Tabs.Screen
          name="index"
          options={{
            title: 'Home',
            tabBarIcon: ({ color }) => <HomeIcon color={color} />,
          }}
        />
        <Tabs.Screen
          name="classes"
          options={{
            title: 'Classes',
            tabBarIcon: ({ color }) => <CalendarIcon color={color} />,
          }}
        />
        <Tabs.Screen
          name="bookings"
          options={{
            title: 'Bookings',
            tabBarIcon: ({ color }) => <TicketIcon color={color} />,
          }}
        />
        <Tabs.Screen
          name="profile"
          options={{
            title: 'Profile',
            tabBarIcon: ({ color }) => <PersonIcon color={color} />,
            // unread messages live under Profile → Messages
            tabBarBadge: unread > 0 ? (unread > 99 ? '99+' : unread) : undefined,
            tabBarBadgeStyle: {
              backgroundColor: colors.pink,
              color: '#fff',
              fontFamily: fonts.bodyBold,
              fontSize: 11,
            },
          }}
        />
      </Tabs>
      <AppTour />
    </View>
  );
}
