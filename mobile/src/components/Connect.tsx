// Shown over the app until the campus map has loaded from the IndoorNav
// server; when it cannot be reached, the user can type the server address.

import { useState } from "react";
import { ActivityIndicator, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useApp } from "../state/AppState";
import Icon from "./Icon";
import { Button, Card, TextField, Txt } from "./ui";

export default function Connect() {
  const app = useApp();
  const { c } = app.theme;
  const insets = useSafeAreaInsets();
  const [url, setUrl] = useState(app.api.base);

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      style={[StyleSheet.absoluteFill, { backgroundColor: c.brand }]}
    >
      <ScrollView
        contentContainerStyle={{ padding: 24, paddingTop: insets.top + 56, paddingBottom: insets.bottom + 24, gap: 18 }}
        keyboardShouldPersistTaps="handled"
      >
        <View style={{ width: 64, height: 64, borderRadius: 18, backgroundColor: "rgba(255,255,255,0.14)", alignItems: "center", justifyContent: "center" }}>
          <Icon name="pin" size={36} color="#ffffff" />
        </View>
        <View style={{ gap: 6 }}>
          <Txt size={32} weight="800" color="#ffffff" accessibilityRole="header">
            CUNY IndoorNav
          </Txt>
          <Txt size={17} color="#dbe4ff">
            Step-by-step directions inside campus buildings, from the nearest room number.
          </Txt>
        </View>

        {!app.ready || !app.loadError ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 12, marginTop: 12 }} accessibilityLiveRegion="polite">
            <ActivityIndicator color="#ffffff" />
            <Txt color="#ffffff">Loading the campus map…</Txt>
          </View>
        ) : (
          <Card style={{ marginTop: 8 }}>
            <Txt size={18} weight="700">
              Can&apos;t load the map
            </Txt>
            <Txt size={14} color={c.ink2}>
              {app.loadError}
            </Txt>
            <TextField
              label="IndoorNav server"
              value={url}
              onChangeText={setUrl}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              returnKeyType="go"
              onSubmitEditing={() => app.connect(url)}
              hint="The computer that runs the backend, on the same Wi-Fi as this phone, e.g. http://192.168.1.20:8000. Start it with --host 0.0.0.0."
            />
            <Button title="Connect" icon="refresh" onPress={() => app.connect(url)} />
          </Card>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
