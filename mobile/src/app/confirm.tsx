// Is this where you are? The room number (typed, read from a photo or found by
// the assistant) gives candidates; nothing is used until the user confirms.

import { useRouter, type Href } from "expo-router";
import { useState } from "react";
import { Pressable, View } from "react-native";
import FloorPlan from "../components/FloorPlan";
import Icon from "../components/Icon";
import { Banner, Button, Card, Page, Row, Txt, type Tone } from "../components/ui";
import type { LocateStatus } from "../lib/types";
import { useApp } from "../state/AppState";

const TONE: Record<LocateStatus, Tone> = {
  exact: "success",
  ambiguous: "warn",
  floor_mismatch: "warn",
  not_found: "error",
  unmapped: "warn",
  unknown_building: "error",
  empty: "error",
};

export default function Confirm() {
  const app = useApp();
  const router = useRouter();
  const { c } = app.theme;
  const [pick, setPick] = useState(0);
  const pending = app.pending;
  if (!app.building) return null;

  if (!pending) {
    return (
      <Page>
        <Txt muted>Nothing to confirm. Type the nearest room number first.</Txt>
        <Button title="Find my location" icon="locate" onPress={() => router.replace("/locate")} />
      </Page>
    );
  }

  const result = pending.result;
  const candidates = result.candidates;
  const chosen = candidates[Math.min(pick, candidates.length - 1)];
  const node = chosen ? app.nodes.get(chosen.node) : undefined;
  const floor = node ? app.building.floors.find((f) => f.building === node.building && f.floor === node.floor) : undefined;

  const goOn = (href: Href) => {
    if (router.canDismiss()) router.dismissAll();
    router.push(href);
  };
  const confirm = () => {
    if (!chosen) return;
    app.confirmLocation(chosen, pending.source);
    goOn(app.goal ? "/navigate" : "/destination");
  };

  return (
    <Page
      footer={
        chosen ? (
          <Row>
            <Button title="Not here" variant="secondary" onPress={() => router.back()} />
            <Button title="Yes, I'm here" icon="check" flex onPress={confirm} />
          </Row>
        ) : (
          <Button title="Try again" icon="refresh" onPress={() => router.back()} />
        )
      }
    >
      {result.reading ? (
        <Txt size={14} muted>
          {`Read from the photo: "${result.reading.room_number || "no room number"}"${result.reading.other_text ? ` (${result.reading.other_text})` : ""}, ${result.reading.confidence} confidence.`}
        </Txt>
      ) : null}
      <Banner tone={TONE[result.status]}>{result.message}</Banner>

      {candidates.length > 1 ? (
        <Card style={{ gap: 4 }}>
          <Txt size={14} weight="700" color={c.ink2}>
            Which one is it?
          </Txt>
          {candidates.map((cand, i) => {
            const on = i === pick;
            return (
              <Pressable
                key={`${cand.node}-${i}`}
                onPress={() => setPick(i)}
                accessibilityRole="radio"
                accessibilityState={{ checked: on }}
                accessibilityLabel={`${cand.label}, floor ${cand.floor}. ${cand.reason}`}
                style={{ flexDirection: "row", alignItems: "center", gap: 12, minHeight: 52 }}
              >
                <View
                  style={{
                    width: 22,
                    height: 22,
                    borderRadius: 11,
                    borderWidth: 2,
                    borderColor: on ? c.brand : c.lineStrong,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  {on ? <View style={{ width: 11, height: 11, borderRadius: 6, backgroundColor: c.brand }} /> : null}
                </View>
                <View style={{ flex: 1 }}>
                  <Txt weight="600">{`${cand.label} · floor ${cand.floor}`}</Txt>
                  <Txt size={13} muted>
                    {cand.reason}
                  </Txt>
                </View>
              </Pressable>
            );
          })}
        </Card>
      ) : null}

      {chosen && floor ? (
        <Card style={{ padding: 0, overflow: "hidden" }}>
          <View style={{ padding: 14, paddingBottom: 8, gap: 2 }}>
            <Row gap={6}>
              <Icon name="pin" size={18} color={c.green} />
              <Txt weight="700">{`${chosen.label} · floor ${chosen.floor}`}</Txt>
            </Row>
            <Txt size={13} muted>
              {`${floor.building_name}. The green dot is where you would start.`}
            </Txt>
          </View>
          <FloorPlan
            key={chosen.node}
            floor={floor}
            nodes={app.nodes}
            start={chosen.node}
            classRooms={app.classRooms}
            selectedRoom={chosen.room}
            focusRoom={chosen.room}
            style={{ height: 300 }}
          />
        </Card>
      ) : null}
    </Page>
  );
}
