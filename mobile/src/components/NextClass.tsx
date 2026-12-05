// The next class on the schedule (or the one in progress), with directions to
// its room and a button that shows the room on the map.

import { useRouter } from "expo-router";
import { View } from "react-native";
import { notify } from "../lib/device";
import { formatDuration } from "../lib/geometry";
import { courseName, roomText, whenText, type Upcoming } from "../lib/schedule";
import { useApp } from "../state/AppState";
import { Badge, Button, Card, Row, Txt } from "./ui";

export default function NextClass({ up, now }: { up: Upcoming; now: Date }) {
  const app = useApp();
  const router = useRouter();
  const { c } = app.theme;
  const e = up.entry;
  const room = e.room ? app.rooms.get(e.room) : undefined;
  const route = room && app.route?.goal_room === room.id && app.route.start === app.start?.node ? app.route : null;
  const where = room
    ? `Floor ${room.floor}, ${app.buildingName(room.building)}`
    : e.status === "empty"
      ? "No room: online or TBA"
      : e.floor !== null
        ? `Floor ${e.floor}${e.building ? `, ${app.buildingName(e.building)}` : ""} is not on the indoor map yet`
        : "Not on the indoor map yet";

  const directions = () => {
    if (!room) return;
    router.push(app.goToRoom(room.id) === "navigate" ? "/navigate" : "/locate");
  };
  const show = () => {
    if (!room) return;
    const note = app.showRoom(room.id);
    if (note) notify("In the other building", note);
    else router.navigate("/map");
  };

  return (
    <Card tone="violet">
      <Row style={{ justifyContent: "space-between" }}>
        <Badge label={up.inProgress ? "In class now" : "Next class"} tone="violet" icon="calendar" />
        <Txt size={13} weight="600" color={c.violet}>
          {whenText(up, now)}
        </Txt>
      </Row>
      <View style={{ gap: 2 }}>
        <Txt size={21} weight="800">
          {courseName(e)}
        </Txt>
        <Txt size={16} weight="600" color={c.ink2}>
          {e.status === "empty" ? "Online / TBA" : roomText(e, app.rooms)}
        </Txt>
        <Txt size={14} muted>
          {where}
        </Txt>
        {route ? <Txt size={14} color={c.violet}>{`Route ready · ${formatDuration(route.walking_seconds)}`}</Txt> : null}
      </View>
      {room ? (
        <Row>
          <Button title="Directions" icon="flag" variant="violet" small flex onPress={directions} />
          <Button title="Show on map" icon="plan" variant="secondary" small flex onPress={show} />
        </Row>
      ) : null}
    </Card>
  );
}
