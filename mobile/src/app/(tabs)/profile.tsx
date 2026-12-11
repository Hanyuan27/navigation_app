// Profile: accessibility settings, the home building, the server address,
// privacy notes and your saved data.

import { useState } from "react";
import { View } from "react-native";
import { Banner, Button, Card, Chip, Divider, ListRow, Row, SectionTitle, SwitchRow, TabScreen, TextField, Txt } from "../../components/ui";
import { createApi, errorText } from "../../lib/api";
import { confirmAction } from "../../lib/device";
import { formatFloors } from "../../lib/geometry";
import { useApp } from "../../state/AppState";

export default function Profile() {
  const app = useApp();
  const { c } = app.theme;
  const [url, setUrl] = useState(app.api.base);
  const [testing, setTesting] = useState(false);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  if (!app.campus) return null;

  const s = app.settings;
  const mapped = app.campus.buildings.filter((b) => b.mapped_floors.length > 0);

  async function test() {
    setTesting(true);
    setStatus(null);
    try {
      const h = await createApi(url).health();
      setStatus({
        ok: true,
        text: `Connected: ${h.rooms} rooms on the map. Assistant ${h.agent.available ? `on (${h.agent.model ?? "OpenAI"})` : "off"}.`,
      });
    } catch (err) {
      setStatus({ ok: false, text: errorText(err) });
    } finally {
      setTesting(false);
    }
  }

  const removeAll = () =>
    confirmAction(
      "Remove all classes?",
      `All ${app.classes.length} classes are removed from this phone. This cannot be undone.`,
      "Remove all",
      () => app.setClasses([]),
      true,
    );
  const removeProfessors = () =>
    confirmAction(
      "Remove all professors?",
      `All ${app.professors.length} professors and their office hours are removed from this phone. This cannot be undone.`,
      "Remove all",
      () => app.setProfessors([]),
      true,
    );

  return (
    <TabScreen kicker="Settings" title="Profile">
      <Card style={{ gap: 4 }}>
        <SectionTitle>Accessibility</SectionTitle>
        <SwitchRow
          icon="accessible"
          label="Step-free routes"
          description="Elevators only: never stairs or escalators."
          value={s.stepFree}
          onValueChange={(v) => app.updateSettings({ stepFree: v })}
        />
        <Divider />
        <SwitchRow
          icon="volume"
          label="Read directions aloud"
          description="Speaks each step while you navigate."
          value={s.readAloud}
          onValueChange={(v) => app.updateSettings({ readAloud: v })}
        />
        <Divider />
        <SwitchRow icon="text" label="Larger text" description="On top of your phone's text size." value={s.largeText} onValueChange={(v) => app.updateSettings({ largeText: v })} />
        <Divider />
        <SwitchRow icon="eye" label="High contrast" description="Darker text and lines." value={s.highContrast} onValueChange={(v) => app.updateSettings({ highContrast: v })} />
      </Card>

      <Card>
        <SectionTitle>Building</SectionTitle>
        <Row wrap gap={8}>
          {app.campus.buildings.map((b) => (
            <Chip key={b.id} label={b.name} icon="building" selected={b.id === app.shownBuilding} onPress={() => app.chooseCampus(b.id, "manual")} />
          ))}
        </Row>
        <Txt size={13} muted>
          {`Each building is its own map. Indoor maps: ${mapped.map((b) => `${b.name} floors ${formatFloors(b.mapped_floors)}`).join(", ")}.`}
        </Txt>
      </Card>

      <Card>
        <SectionTitle>Server</SectionTitle>
        <TextField
          label="IndoorNav server"
          value={url}
          onChangeText={setUrl}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          hint="In Expo Go: your computer's address on the same Wi-Fi, port 8000. Run the backend with --host 0.0.0.0."
        />
        <Row>
          <Button title="Test" icon="server" variant="secondary" small flex busy={testing} onPress={() => void test()} />
          <Button title="Use this server" icon="refresh" small flex onPress={() => app.connect(url)} />
        </Row>
        {status ? <Banner tone={status.ok ? "success" : "error"}>{status.text}</Banner> : null}
        <Txt size={13} muted>
          {app.health
            ? `Now: ${app.api.base} · ${app.health.rooms} rooms · assistant ${app.agentOn ? "on" : "off"}`
            : `Now: ${app.api.base}`}
        </Txt>
      </Card>

      <Card style={{ gap: 2 }}>
        <SectionTitle>Privacy</SectionTitle>
        <ListRow icon="shield" title="Your schedule stays on this phone" subtitle="Classes and professors are saved here. The server only checks room numbers and stores nothing." />
        <ListRow icon="locate" title="Location only picks the building" subtitle="Coordinates never leave the phone. Your floor comes from a room number you confirm." />
        <ListRow icon="camera" title="Photos are read by OpenAI" subtitle="Door-sign, schedule and syllabus photos go to the IndoorNav server, which asks OpenAI to read them. You check every result." />
      </Card>

      <Card>
        <SectionTitle>Your data</SectionTitle>
        <Txt size={14} color={c.ink2}>{`${app.classes.length} class${app.classes.length === 1 ? "" : "es"} saved on this phone.`}</Txt>
        <Button title="Remove all classes" icon="trash" variant="danger" disabled={!app.classes.length} onPress={removeAll} />
        <Txt size={14} color={c.ink2}>{`${app.professors.length} professor${app.professors.length === 1 ? "" : "s"} saved on this phone.`}</Txt>
        <Button title="Remove all professors" icon="trash" variant="danger" disabled={!app.professors.length} onPress={removeProfessors} />
      </Card>

      <View style={{ gap: 4 }}>
        <Txt size={13} muted center>
          CUNY IndoorNav · CUNY AI Innovation Challenge
        </Txt>
        <Txt size={12} muted center>
          Maps traced from floor plans: shapes and distances are approximate until checked on site.
        </Txt>
      </View>
    </TabScreen>
  );
}
