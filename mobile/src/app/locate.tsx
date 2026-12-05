// Where are you? 1) the building: from the phone's location or a tap;
// 2) the floor and position: from the nearest room number, typed or read from
// a door-sign photo. GPS never places you indoors, and you always confirm.

import { useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, View } from "react-native";
import Icon from "../components/Icon";
import { Banner, Button, Card, IconBubble, Page, Row, TextField, Txt } from "../components/ui";
import { errorText } from "../lib/api";
import { formatDistance, guessBuilding, type BuildingGuess } from "../lib/campus";
import { currentFix } from "../lib/device";
import { formatFloors } from "../lib/geometry";
import { pickPhoto, type PhotoSource } from "../lib/photo";
import { useApp, useHealthOnFocus } from "../state/AppState";

export default function Locate() {
  const app = useApp();
  const router = useRouter();
  const { c } = app.theme;
  const [text, setText] = useState("");
  const [busy, setBusy] = useState<null | "gps" | "text" | "photo">(null);
  const [error, setError] = useState<string | null>(null);
  const [guess, setGuess] = useState<BuildingGuess | null>(null);
  useHealthOnFocus();
  if (!app.campus) return null;

  const buildings = app.campus.buildings;
  const chosen = buildings.find((b) => b.id === app.campusId) ?? null;
  const example = chosen?.example_room ?? buildings.find((b) => b.mapped_floors.length)?.example_room ?? "F1304";

  async function useLocation() {
    setBusy("gps");
    setError(null);
    try {
      const g = guessBuilding(buildings, await currentFix());
      setGuess(g);
      if (g && (g.kind === "inside" || g.kind === "near")) app.chooseCampus(g.building.id, "location");
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
  }

  async function find() {
    const q = text.trim();
    if (!q) return setError(`Type the number on the nearest door, e.g. ${example}.`);
    setBusy("text");
    setError(null);
    try {
      const result = await app.api.locate(q, app.campusId);
      app.showPending({ result, source: "sign" });
      router.push("/confirm");
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
  }

  async function photo(source: PhotoSource) {
    setError(null);
    try {
      const picked = await pickPhoto(source, 1568);
      if (!picked) return;
      setBusy("photo");
      const result = await app.api.locateImage(picked.base64, picked.mediaType, app.campusId);
      app.showPending({ result, source: "photo" });
      router.push("/confirm");
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
  }

  const guessText = (() => {
    if (!guess) return null;
    const name = guess.building.name;
    switch (guess.kind) {
      case "inside":
        return `You seem to be in ${name}.`;
      case "near":
        return `You seem to be at ${name} (about ${formatDistance(guess.distance)} away).`;
      case "unsure":
        return `You are between ${name} and ${guess.other?.name ?? "another building"}. Tap your building.`;
      default:
        return `You don't seem to be on campus: ${name} is about ${formatDistance(guess.distance)} away. Tap your building.`;
    }
  })();

  return (
    <Page>
      <Card>
        <Row>
          <StepNumber n={1} />
          <Txt size={18} weight="700" accessibilityRole="header">
            Which building?
          </Txt>
        </Row>
        <Button title="Use my location" icon="locate" variant="secondary" busy={busy === "gps"} onPress={() => void useLocation()} />
        <Txt size={13} muted>
          Location only picks the building. It never leaves your phone; your floor comes from a room number.
        </Txt>
        {guessText ? <Banner tone={guess?.kind === "inside" || guess?.kind === "near" ? "success" : "warn"}>{guessText}</Banner> : null}
        <View style={{ gap: 8 }}>
          {buildings.map((b) => {
            const on = b.id === app.campusId;
            const mapped = b.mapped_floors.length > 0;
            return (
              <Pressable
                key={b.id}
                onPress={() => app.chooseCampus(b.id, "manual")}
                accessibilityRole="radio"
                accessibilityState={{ checked: on }}
                accessibilityLabel={`${b.name}, ${b.address}. ${mapped ? `Floors ${formatFloors(b.mapped_floors)} on the map` : "Not on the indoor map yet"}`}
                style={({ pressed }) => ({
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 12,
                  padding: 12,
                  borderRadius: 12,
                  borderWidth: on ? 2 : 1,
                  borderColor: on ? c.brand : c.line,
                  backgroundColor: on ? c.brandSoft : c.surface,
                  opacity: pressed ? 0.8 : 1,
                })}
              >
                <IconBubble name="building" />
                <View style={{ flex: 1 }}>
                  <Txt weight="700">{b.name}</Txt>
                  <Txt size={13} muted>
                    {b.address}
                  </Txt>
                  <Txt size={13} color={mapped ? c.greenInk : c.amber}>
                    {mapped ? `Floors ${formatFloors(b.mapped_floors)} on the map · e.g. ${b.example_room}` : "Not on the indoor map yet"}
                  </Txt>
                </View>
                {on ? <Icon name="check" size={22} color={c.brand} /> : null}
              </Pressable>
            );
          })}
        </View>
      </Card>

      <Card>
        <Row>
          <StepNumber n={2} />
          <Txt size={18} weight="700" accessibilityRole="header">
            Nearest room number
          </Txt>
        </Row>
        <TextField
          value={text}
          onChangeText={setText}
          placeholder={`e.g. ${example}`}
          autoCapitalize="characters"
          autoCorrect={false}
          returnKeyType="search"
          onSubmitEditing={() => void find()}
          accessibilityLabel="Nearest room number"
          hint="The letter gives the building, the digits the floor: F1304 is Fiterman Hall, floor 13."
        />
        <Button title="Find me" icon="search" busy={busy === "text"} onPress={() => void find()} />
        <View style={{ height: 4 }} />
        <Txt size={14} weight="600" color={c.ink2}>
          Or photograph the door sign
        </Txt>
        <Row>
          <Button title="Camera" icon="camera" variant="secondary" small flex disabled={!app.agentOn} busy={busy === "photo"} onPress={() => void photo("camera")} />
          <Button title="Photo library" icon="image" variant="secondary" small flex disabled={!app.agentOn || busy === "photo"} onPress={() => void photo("library")} />
        </Row>
        {!app.agentOn ? (
          <Txt size={13} muted>
            {`Reading door signs needs OpenAI on the server${app.health?.agent.reason ? ` (${app.health.agent.reason})` : ""}. Typing the number always works.`}
          </Txt>
        ) : null}
      </Card>

      {error ? <Banner tone="error">{error}</Banner> : null}
    </Page>
  );
}

function StepNumber({ n }: { n: number }) {
  const app = useApp();
  return (
    <View style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: app.theme.c.brand, alignItems: "center", justifyContent: "center" }}>
      <Txt size={14} weight="800" color="#ffffff">
        {String(n)}
      </Txt>
    </View>
  );
}
