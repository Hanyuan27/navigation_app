import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { View } from "react-native";
import Connect from "../components/Connect";
import { AppProvider, useApp } from "../state/AppState";

export default function RootLayout() {
  return (
    <AppProvider>
      <Root />
    </AppProvider>
  );
}

function Root() {
  const app = useApp();
  const { c } = app.theme;
  return (
    <View style={{ flex: 1, backgroundColor: c.canvas }}>
      <StatusBar style="dark" />
      <Stack
        screenOptions={{
          headerTintColor: c.brand,
          headerTitleStyle: { color: c.ink, fontWeight: "700" },
          headerStyle: { backgroundColor: c.surface },
          headerShadowVisible: false,
          headerBackTitle: "Back",
          contentStyle: { backgroundColor: c.canvas },
        }}
      >
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="locate" options={{ title: "Where are you?" }} />
        <Stack.Screen name="confirm" options={{ title: "Confirm location" }} />
        <Stack.Screen name="destination" options={{ title: "Where to?" }} />
        <Stack.Screen name="navigate" options={{ title: "Directions" }} />
        <Stack.Screen name="class-edit" options={{ title: "Class" }} />
        <Stack.Screen name="schedule-import" options={{ title: "Import schedule" }} />
        <Stack.Screen name="professor-edit" options={{ title: "Professor" }} />
        <Stack.Screen name="syllabus-import" options={{ title: "Scan syllabus" }} />
      </Stack>
      {app.building ? null : <Connect />}
    </View>
  );
}
