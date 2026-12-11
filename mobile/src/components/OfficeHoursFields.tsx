// Office hours as the user edits them: one row per weekly time (days, from,
// to). Times are typed like class times (lib/time.ts), so "2pm", "2:00 PM" and
// "14:00" all work. Used by the professor screen and the syllabus review.

import { View } from "react-native";
import { MAX_SLOTS } from "../lib/professors";
import { DAY_NAMES, formatClock, newId, WEEKDAYS, type TimeSlot } from "../lib/schedule";
import { parseClock } from "../lib/time";
import type { Weekday } from "../lib/types";
import { useTheme } from "../theme";
import { Button, Chip, IconButton, Row, TextField, Txt } from "./ui";

/** One office-hour row as typed: the days, and the times as text. */
export interface SlotDraft {
  key: string;
  days: Weekday[];
  start: string;
  end: string;
}

export const emptyDraft = (): SlotDraft => ({ key: newId(), days: [], start: "", end: "" });

/** Saved or read office hours as rows to edit; one empty row when there are none. */
export function toDrafts(hours: TimeSlot[]): SlotDraft[] {
  return hours.length
    ? hours.map((h) => ({ key: newId(), days: h.days, start: formatClock(h.start), end: formatClock(h.end) }))
    : [emptyDraft()];
}

/** The rows as office hours, or what to fix first. Empty rows are left out. */
export function fromDrafts(drafts: SlotDraft[]): { hours: TimeSlot[]; error: string | null } {
  const hours: TimeSlot[] = [];
  for (const d of drafts) {
    const startText = d.start.trim();
    const endText = d.end.trim();
    if (!d.days.length && !startText && !endText) continue;
    const start = startText ? parseClock(startText) : "";
    if (startText && !start) return { hours: [], error: `"${startText}" is not a time. Write it like 2:00 PM or 14:00.` };
    const end = endText ? parseClock(endText) : "";
    if (endText && !end) return { hours: [], error: `"${endText}" is not a time. Write it like 3:00 PM or 15:00.` };
    if (end && !start) return { hours: [], error: "Add the time the office hours start." };
    if (start && end && end <= start) return { hours: [], error: "Office hours have to end after they start." };
    hours.push({ days: WEEKDAYS.filter((w) => d.days.includes(w)), start, end });
  }
  return { hours: hours.slice(0, MAX_SLOTS), error: null };
}

export default function OfficeHoursFields({ drafts, onChange }: { drafts: SlotDraft[]; onChange: (next: SlotDraft[]) => void }) {
  const t = useTheme();
  const several = drafts.length > 1;
  const set = (key: string, patch: Partial<SlotDraft>) => onChange(drafts.map((d) => (d.key === key ? { ...d, ...patch } : d)));
  const toggle = (d: SlotDraft, day: Weekday) =>
    set(d.key, { days: WEEKDAYS.filter((w) => (w === day ? !d.days.includes(w) : d.days.includes(w))) });

  return (
    <View style={{ gap: 12 }}>
      {drafts.map((d, i) => (
        <View key={d.key} style={{ gap: 8, paddingTop: i ? 12 : 0, borderTopWidth: i ? 1 : 0, borderColor: t.c.line }}>
          <Row style={{ justifyContent: "space-between", minHeight: 36 }}>
            <Txt size={14} weight="600" color={t.c.ink2}>
              {several ? `Office hours ${i + 1}` : "Office hours"}
            </Txt>
            {several ? (
              <IconButton
                icon="trash"
                label={`Remove office hours ${i + 1}`}
                onPress={() => onChange(drafts.filter((x) => x.key !== d.key))}
                size={36}
              />
            ) : null}
          </Row>
          <Row wrap gap={6}>
            {WEEKDAYS.map((day) => (
              <Chip
                key={day}
                label={day}
                tone="teal"
                selected={d.days.includes(day)}
                onPress={() => toggle(d, day)}
                accessibilityLabel={several ? `${DAY_NAMES[day]}, office hours ${i + 1}` : DAY_NAMES[day]}
              />
            ))}
          </Row>
          <Row style={{ alignItems: "flex-start" }}>
            <TextField
              label="From"
              value={d.start}
              onChangeText={(start) => set(d.key, { start })}
              placeholder="2:00 PM"
              autoCapitalize="characters"
              autoCorrect={false}
              style={{ flex: 1 }}
            />
            <TextField
              label="To"
              value={d.end}
              onChangeText={(end) => set(d.key, { end })}
              placeholder="3:00 PM"
              autoCapitalize="characters"
              autoCorrect={false}
              style={{ flex: 1 }}
            />
          </Row>
        </View>
      ))}
      {drafts.length < MAX_SLOTS ? (
        <Button title="Add another time" icon="plus" variant="ghost" small onPress={() => onChange([...drafts, emptyDraft()])} />
      ) : null}
    </View>
  );
}
