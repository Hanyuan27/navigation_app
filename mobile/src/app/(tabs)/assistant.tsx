// The assistant (OpenAI, through the IndoorNav server). It only decides which
// tools to call: rooms are looked up and routes computed by the server's A*,
// and every route it returns is validated again. Without OpenAI it is off.

import { useRouter } from "expo-router";
import { useRef, useState } from "react";
import { ActivityIndicator, KeyboardAvoidingView, Platform, ScrollView, TextInput, View, type ScrollViewInstance } from "react-native";
import { Banner, Button, Card, Chip, IconButton, Row, TabScreen, Txt } from "../../components/ui";
import { useApp, useHealthOnFocus, type ChatMessage } from "../../state/AppState";

const EXAMPLES = [
  "I'm next to F1302. Take me to F1304.",
  "Where is the nearest restroom?",
  "Step-free route to the Writing Center",
];

export default function Assistant() {
  const app = useApp();
  const router = useRouter();
  const { c } = app.theme;
  const [text, setText] = useState("");
  const list = useRef<ScrollViewInstance>(null);
  useHealthOnFocus();

  const send = (message?: string) => {
    const m = (message ?? text).trim();
    if (!m || app.agentBusy || !app.agentOn) return;
    setText("");
    void app.sendToAgent(m);
  };
  const lastIndex = app.chat.length - 1;

  return (
    <TabScreen
      kicker="Ask in your own words"
      title="Assistant"
      scroll={false}
      right={app.chat.length ? <Button title="Clear" small variant="ghost" onPress={app.clearChat} /> : null}
    >
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1 }}>
        <ScrollView
          ref={list}
          onContentSizeChange={() => list.current?.scrollToEnd({ animated: true })}
          contentContainerStyle={{ paddingHorizontal: 20, paddingVertical: 8, gap: 12 }}
          keyboardShouldPersistTaps="handled"
        >
          {app.health && !app.agentOn ? (
            <Banner tone="warn" title="The assistant is off">
              {`${app.health.agent.reason ?? "The server has no OpenAI key."} Typed room numbers, routes and the maps still work.`}
            </Banner>
          ) : null}
          {app.chat.length === 0 ? (
            <Card>
              <Txt weight="700">Tell me where you are and where you want to go.</Txt>
              <Txt size={14} color={c.ink2}>
                I look up rooms and ask the IndoorNav planner for the route; I never make routes up. You confirm your
                location before it is used.
              </Txt>
              <Row wrap gap={8}>
                {EXAMPLES.map((e) => (
                  <Chip key={e} label={e} onPress={() => send(e)} />
                ))}
              </Row>
            </Card>
          ) : (
            app.chat.map((m, i) => (
              <Bubble
                key={i}
                message={m}
                onDirections={m.route ? () => router.push("/navigate") : undefined}
                onConfirm={i === lastIndex && !m.route && app.pending ? () => router.push("/confirm") : undefined}
              />
            ))
          )}
          {app.agentBusy ? (
            <Row>
              <ActivityIndicator color={c.brand} />
              <Txt muted>Thinking…</Txt>
            </Row>
          ) : null}
        </ScrollView>
        <View
          style={{
            flexDirection: "row",
            alignItems: "flex-end",
            gap: 8,
            paddingHorizontal: 12,
            paddingVertical: 10,
            borderTopWidth: 1,
            borderColor: c.line,
            backgroundColor: c.surface,
          }}
        >
          <TextInput
            value={text}
            onChangeText={setText}
            placeholder={app.agentOn ? "Ask for directions…" : "The assistant is off"}
            placeholderTextColor={c.muted}
            editable={app.agentOn}
            multiline
            accessibilityLabel="Message to the assistant"
            onSubmitEditing={() => send()}
            style={{
              flex: 1,
              minHeight: 46,
              maxHeight: 120,
              borderWidth: 1,
              borderColor: c.lineStrong,
              borderRadius: 14,
              paddingHorizontal: 14,
              paddingVertical: 10,
              fontSize: app.theme.fs(16),
              color: c.ink,
              backgroundColor: c.surface,
            }}
          />
          <IconButton icon="send" label="Send" onPress={() => send()} active={!!text.trim() && app.agentOn} size={46} />
        </View>
      </KeyboardAvoidingView>
    </TabScreen>
  );
}

function Bubble({ message, onDirections, onConfirm }: { message: ChatMessage; onDirections?: () => void; onConfirm?: () => void }) {
  const app = useApp();
  const { c } = app.theme;
  const mine = message.role === "user";
  const tools = [...new Set((message.trace ?? []).map((t) => t.tool))];
  return (
    <View style={{ alignItems: mine ? "flex-end" : "flex-start", gap: 6 }}>
      <View
        style={{
          maxWidth: "88%",
          padding: 12,
          borderRadius: 16,
          borderBottomRightRadius: mine ? 4 : 16,
          borderBottomLeftRadius: mine ? 16 : 4,
          backgroundColor: mine ? c.brand : message.error ? c.redSoft : c.surface,
          borderWidth: mine ? 0 : 1,
          borderColor: message.error ? c.redLine : c.line,
          gap: 6,
        }}
      >
        <Txt size={15} color={mine ? "#ffffff" : message.error ? c.redInk : c.ink}>
          {message.text}
        </Txt>
        {message.notice ? (
          <Txt size={13} color={c.amber}>
            {message.notice}
          </Txt>
        ) : null}
        {tools.length ? (
          <Txt size={12} muted>
            {`Used: ${tools.join(", ")}`}
          </Txt>
        ) : null}
      </View>
      {onDirections ? <Button title="Open directions" icon="flag" small onPress={onDirections} /> : null}
      {onConfirm ? <Button title="Confirm my location" icon="locate" small variant="secondary" onPress={onConfirm} /> : null}
    </View>
  );
}
