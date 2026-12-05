import { Tabs } from "expo-router/js-tabs";
import Icon from "../../components/Icon";
import { useTheme } from "../../theme";

export default function TabsLayout() {
  const t = useTheme();
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: t.c.brand,
        tabBarInactiveTintColor: t.c.muted,
        tabBarLabelStyle: { fontSize: t.fs(11), fontWeight: "600" },
        tabBarStyle: { backgroundColor: t.c.surface, borderTopColor: t.c.line },
        sceneStyle: { backgroundColor: t.c.canvas },
      }}
    >
      <Tabs.Screen name="index" options={{ title: "Home", tabBarIcon: ({ color }) => <Icon name="home" size={24} color={color} /> }} />
      <Tabs.Screen name="map" options={{ title: "Map", tabBarIcon: ({ color }) => <Icon name="plan" size={24} color={color} /> }} />
      <Tabs.Screen
        name="schedule"
        options={{ title: "Classes", tabBarIcon: ({ color }) => <Icon name="calendar" size={24} color={color} /> }}
      />
      <Tabs.Screen
        name="assistant"
        options={{ title: "Assistant", tabBarIcon: ({ color }) => <Icon name="sparkles" size={24} color={color} /> }}
      />
      <Tabs.Screen name="profile" options={{ title: "Profile", tabBarIcon: ({ color }) => <Icon name="user" size={24} color={color} /> }} />
    </Tabs>
  );
}
