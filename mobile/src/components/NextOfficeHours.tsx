// The office hours on now, else your professors' next ones, with directions to
// the office and a button that shows it on the map.

import { useRouter } from "expo-router";
import { View } from "react-native";
import { notify } from "../lib/device";
import { professorName, type UpcomingHours } from "../lib/professors";
import { placeText, roomText, whenText } from "../lib/schedule";
import { useApp } from "../state/AppState";
import { Badge, Button, Card, Row, Txt } from "./ui";

export default function NextOfficeHours({ up, now }: { up: UpcomingHours; now: Date }) {
  const app = useApp();
  const router = useRouter();
  const { c } = app.theme;
  const p = up.entry;
  const room = p.room ? app.rooms.get(p.room) : undefined;
  const place =
    p.status === "empty" && !p.roomText
      ? "No office given"
      : app.campus
        ? placeText(p, app.rooms, app.campus)
        : roomText(p, app.rooms);

  const directions = () => {
    if (room) router.push(app.goToRoom(room.id) === "navigate" ? "/navigate" : "/locate");
  };
  const show = () => {
    if (!room) return;
    const note = app.showRoom(room.id);
    if (note) notify("In the other building", note);
    else router.navigate("/map");
  };

  return (
    <Card tone="teal">
      <Row style={{ justifyContent: "space-between" }}>
        <Badge label={up.inProgress ? "Office hours now" : "Next office hours"} tone="teal" icon="clock" />
        <Txt size={13} weight="600" color={c.tealInk}>
          {whenText(up, now)}
        </Txt>
      </Row>
      <View style={{ gap: 2 }}>
        <Txt size={21} weight="800">
          {professorName(p)}
        </Txt>
        {p.course && p.name ? (
          <Txt size={14} muted>
            {p.course}
          </Txt>
        ) : null}
        <Txt size={16} weight="600" color={c.ink2}>
          {place}
        </Txt>
        {p.note ? (
          <Txt size={14} muted>
            {p.note}
          </Txt>
        ) : null}
      </View>
      {room ? (
        <Row>
          <Button title="Directions" icon="flag" variant="teal" small flex onPress={directions} />
          <Button title="Show on map" icon="plan" variant="secondary" small flex onPress={show} />
        </Row>
      ) : null}
    </Card>
  );
}
