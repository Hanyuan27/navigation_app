// Where to? Search a room number or a place; your classes and the building's
// named places are one tap away. The route itself comes from the server's A*.

import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, View } from "react-native";
import { Banner, Card, Chip, Divider, ListRow, Page, Row, SectionTitle, SwitchRow, TextField, Txt } from "../components/ui";
import { errorText } from "../lib/api";
import { roomTitle } from "../lib/geometry";
import { professorName } from "../lib/professors";
import { courseName } from "../lib/schedule";
import type { RoomMatch } from "../lib/types";
import { useApp } from "../state/AppState";

export default function Destination() {
  const params = useLocalSearchParams<{ q?: string }>();
  const app = useApp();
  const router = useRouter();
  const { c } = app.theme;
  const [query, setQuery] = useState(typeof params.q === "string" ? params.q : "");
  const [results, setResults] = useState<RoomMatch[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const buildingId = app.shownBuilding;
  const floorHint = app.start && app.start.building === buildingId ? app.start.floor : null;
  const api = app.api;

  useEffect(() => {
    const text = query.trim();
    if (!text) {
      setResults(null);
      setError(null);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      setBusy(true);
      api
        .searchRooms(text, buildingId, floorHint)
        .then((found) => {
          if (cancelled) return;
          setResults(found);
          setError(null);
        })
        .catch((err: unknown) => {
          if (!cancelled) setError(errorText(err));
        })
        .finally(() => {
          if (!cancelled) setBusy(false);
        });
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, buildingId, floorHint, api]);

  if (!app.building) return null;

  const choose = (roomId: string) => {
    router.replace(app.goToRoom(roomId) === "navigate" ? "/navigate" : "/locate");
  };

  // Your classes with a room on the map, each room once.
  const classPicks: { room: string; label: string }[] = [];
  for (const e of app.classes) {
    if (e.status !== "mapped" || !e.room || classPicks.some((p) => p.room === e.room)) continue;
    classPicks.push({ room: e.room, label: `${e.course || courseName(e)} · ${e.number ?? e.room}` });
  }
  // Your professors' offices on the map, each room once.
  const officePicks: { room: string; label: string }[] = [];
  for (const p of app.professors) {
    if (p.status !== "mapped" || !p.room || officePicks.some((o) => o.room === p.room)) continue;
    officePicks.push({ room: p.room, label: `${professorName(p)} · ${p.number ?? p.room}` });
  }
  const quickPicks = [
    ...new Set(
      app.building.floors
        .filter((f) => f.building === buildingId)
        .flatMap((f) => f.rooms)
        .filter((r) => r.type !== "classroom" && r.type !== "room" && r.name && r.name !== r.id)
        .map((r) => r.label ?? r.name),
    ),
  ].slice(0, 8);
  const example = app.campus?.buildings.find((b) => b.id === buildingId)?.example_room ?? "F1304";

  return (
    <Page>
      <TextField
        value={query}
        onChangeText={setQuery}
        placeholder={`Room number or place, e.g. ${example}`}
        autoFocus={!params.q}
        autoCapitalize="characters"
        autoCorrect={false}
        returnKeyType="search"
        accessibilityLabel="Search a room number or a place"
      />

      {!query.trim() ? (
        <>
          {classPicks.length ? (
            <View style={{ gap: 10 }}>
              <SectionTitle>Your classes</SectionTitle>
              <Row wrap gap={8}>
                {classPicks.map((p) => (
                  <Chip key={p.room} label={p.label} icon="calendar" tone="violet" selected={app.goal === p.room} onPress={() => choose(p.room)} />
                ))}
              </Row>
            </View>
          ) : null}
          {officePicks.length ? (
            <View style={{ gap: 10 }}>
              <SectionTitle>Your professors' offices</SectionTitle>
              <Row wrap gap={8}>
                {officePicks.map((p) => (
                  <Chip key={p.room} label={p.label} icon="user" tone="teal" selected={app.goal === p.room} onPress={() => choose(p.room)} />
                ))}
              </Row>
            </View>
          ) : null}
          {quickPicks.length ? (
            <View style={{ gap: 10 }}>
              <SectionTitle>{`Places in ${app.buildingName(buildingId)}`}</SectionTitle>
              <Row wrap gap={8}>
                {quickPicks.map((name) => (
                  <Chip key={name} label={name} onPress={() => setQuery(name)} />
                ))}
              </Row>
            </View>
          ) : null}
        </>
      ) : (
        <Card style={{ paddingVertical: 6, gap: 0 }}>
          {busy && !results ? (
            <Row style={{ paddingVertical: 14 }}>
              <ActivityIndicator color={c.brand} />
              <Txt muted>Searching…</Txt>
            </Row>
          ) : results && results.length === 0 ? (
            <Txt muted style={{ paddingVertical: 14 }}>
              {`Nothing matches "${query.trim()}". Try the number on the door (like ${example}) or a place like "restroom".`}
            </Txt>
          ) : (
            (results ?? []).slice(0, 12).map((m, i) => {
              const courses = app.classRooms.get(m.room.id);
              const profs = app.officeRooms.get(m.room.id);
              const otherBuilding = m.room.building !== buildingId;
              return (
                <View key={m.room.id}>
                  {i > 0 ? <Divider /> : null}
                  <ListRow
                    icon={courses ? "calendar" : profs ? "user" : m.room.type === "restroom" ? "info" : "door"}
                    tone={courses ? "violet" : profs ? "teal" : "brand"}
                    title={roomTitle(m.room)}
                    subtitle={[
                      `Floor ${m.room.floor}`,
                      otherBuilding ? app.buildingName(m.room.building) : null,
                      courses ? `Your class: ${courses.join(", ")}` : null,
                      profs ? `Office of ${profs.join(", ")}` : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                    onPress={() => choose(m.room.id)}
                  />
                </View>
              );
            })
          )}
        </Card>
      )}

      {error ? <Banner tone="error">{error}</Banner> : null}

      <Card>
        <SwitchRow
          icon="accessible"
          label="Step-free route"
          description="Elevators only: never stairs or escalators."
          value={app.accessible}
          onValueChange={app.setStepFree}
        />
      </Card>
      {!app.start ? (
        <Txt size={13} muted>
          After you pick a destination, tell IndoorNav where you are: the nearest room number is enough.
        </Txt>
      ) : null}
    </Page>
  );
}
