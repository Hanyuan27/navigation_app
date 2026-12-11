// The user's class schedule: classes bound to rooms on the map. It is saved in
// this browser only (localStorage); the server only checks rooms and reads
// schedule photos, and keeps nothing.

import type { Campus, Room, RoomCheck, RoomCheckStatus, Weekday } from "../types";

export const WEEKDAYS: Weekday[] = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
export const DAY_NAMES: Record<Weekday, string> = {
  Mon: "Monday",
  Tue: "Tuesday",
  Wed: "Wednesday",
  Thu: "Thursday",
  Fri: "Friday",
  Sat: "Saturday",
  Sun: "Sunday",
};
const STORAGE_KEY = "indoornav.classes.v1";
const DEFAULT_LENGTH_MIN = 60; // a class without an end time

/** Room checks a class can be saved with. Several matches or an unknown room need a pick or a fix first. */
export type SavedStatus = Extract<RoomCheckStatus, "mapped" | "unmapped" | "empty">;

/** A class on the schedule, bound to a room on the map when it has one. */
export interface ClassEntry {
  id: string;
  course: string; // "MAT 206"
  title: string; // "Precalculus", may be empty
  days: Weekday[];
  start: string; // "HH:MM", 24-hour; "" when not known
  end: string;
  roomText: string; // as typed or read from the photo
  room: string | null; // room id on the map (status mapped)
  number: string | null; // room number as the map writes it (F1304, S710)
  building: string | null;
  floor: number | null;
  status: SavedStatus;
}

export type ClassPlace = Pick<ClassEntry, "roomText" | "room" | "number" | "building" | "floor" | "status">;

export function savable(status: RoomCheckStatus): status is SavedStatus {
  return status === "mapped" || status === "unmapped" || status === "empty";
}

/** The room fields of a class from a room check, or from a room the user picked from its options. */
export function placeFrom(check: RoomCheck, picked?: Room): ClassPlace | null {
  if (picked) {
    return {
      roomText: check.text,
      room: picked.id,
      number: picked.numbered ? picked.id : null,
      building: picked.building,
      floor: picked.floor,
      status: "mapped",
    };
  }
  if (!savable(check.status)) return null;
  return {
    roomText: check.text,
    room: check.room,
    number: check.number,
    building: check.building,
    floor: check.floor,
    status: check.status,
  };
}

export function newId(): string {
  // crypto.randomUUID needs a secure context (HTTPS or localhost); a phone on the LAN may not have one.
  return globalThis.crypto?.randomUUID?.() ?? `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

const isString = (v: unknown): v is string => typeof v === "string";

function isEntry(v: unknown): v is ClassEntry {
  if (!v || typeof v !== "object") return false;
  const e = v as Record<string, unknown>;
  return (
    isString(e.id) &&
    isString(e.course) &&
    isString(e.title) &&
    Array.isArray(e.days) &&
    e.days.every((d) => WEEKDAYS.includes(d as Weekday)) &&
    isString(e.start) &&
    isString(e.end) &&
    isString(e.roomText) &&
    (e.room === null || isString(e.room)) &&
    (e.number === null || isString(e.number)) &&
    (e.building === null || isString(e.building)) &&
    (e.floor === null || typeof e.floor === "number") &&
    (e.status === "mapped" || e.status === "unmapped" || e.status === "empty")
  );
}

export function loadClasses(): ClassEntry[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]");
    return Array.isArray(list) ? list.filter(isEntry) : [];
  } catch {
    return [];
  }
}

export function saveClasses(list: ClassEntry[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
  } catch {
    // Private browsing or full storage: the schedule lasts until the page closes.
  }
}

/** "10:05" -> 605 minutes after midnight; null when not a time. */
export function minutesOf(time: string): number | null {
  const m = /^(\d{2}):(\d{2})$/.exec(time);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

/** "14:05" -> "2:05 PM". */
export function formatClock(time: string): string {
  const m = minutesOf(time);
  if (m === null) return "";
  const h = Math.floor(m / 60);
  return `${h % 12 || 12}:${String(m % 60).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}

/** "10:00 AM–11:15 AM", "10:00 AM", or "" when the time is not known. */
export function timeRange(entry: Pick<ClassEntry, "start" | "end">): string {
  const start = formatClock(entry.start);
  const end = formatClock(entry.end);
  return start && end ? `${start}–${end}` : start;
}

/** "Mon, Wed" */
export function daysText(days: Weekday[]): string {
  return days.length === 7 ? "Every day" : days.join(", ");
}

/** The course as people say it: its code, else its title. */
export function courseName(entry: Pick<ClassEntry, "course" | "title">): string {
  return entry.course || entry.title || "Class";
}

/** How the class's room is shown: "F1304", "Writing Center", "S710" or "Online". */
export function roomText(entry: Pick<ClassEntry, "room" | "number" | "roomText">, rooms: Map<string, Room>): string {
  const room = entry.room ? rooms.get(entry.room) : undefined;
  if (room) return room.numbered ? room.id : room.name;
  if (entry.number) return entry.number;
  return entry.roomText || "No room";
}

/** Where a class room or an office is, without its number: "floor 13 · Fiterman Hall", "floor 7 · Main Building · not on the map yet". */
export function whereText(entry: ClassPlace, campus: Campus): string {
  if (entry.status === "empty") return "no room on the map";
  const building = campus.buildings.find((b) => b.id === entry.building)?.name ?? (entry.building ? `Building ${entry.building}` : "");
  const parts = [entry.floor !== null ? `floor ${entry.floor}` : "", building].filter(Boolean);
  return parts.join(" · ") + (entry.status === "unmapped" ? " · not on the map yet" : "");
}

/** "F1304 · floor 13 · Fiterman Hall", "Online · no room on the map". */
export function placeText(entry: ClassPlace, rooms: Map<string, Room>, campus: Campus): string {
  if (entry.status === "empty" && !entry.roomText) return "No room";
  return `${roomText(entry, rooms)} · ${whereText(entry, campus)}`;
}

/** Each day's classes in time order; classes without days come last under null. */
export function byDay(list: ClassEntry[]): [Weekday | null, ClassEntry[]][] {
  const byStart = (a: ClassEntry, b: ClassEntry) =>
    (minutesOf(a.start) ?? 9999) - (minutesOf(b.start) ?? 9999) || courseName(a).localeCompare(courseName(b));
  const groups: [Weekday | null, ClassEntry[]][] = WEEKDAYS.map(
    (d): [Weekday, ClassEntry[]] => [d, list.filter((e) => e.days.includes(d)).sort(byStart)],
  );
  groups.push([null, list.filter((e) => e.days.length === 0).sort(byStart)]);
  return groups.filter(([, items]) => items.length > 0);
}

/** Something that happens every week: a class meeting, or a professor's office hours. */
export interface TimeSlot {
  days: Weekday[];
  start: string; // "HH:MM", 24-hour; "" when not known
  end: string;
}

export interface NextTime {
  start: Date;
  end: Date;
  inProgress: boolean;
}

/** When a weekly slot happens next (now, if it is on), within a week; null without days or a start time. */
export function nextTime(slot: TimeSlot, now = new Date()): NextTime | null {
  const from = minutesOf(slot.start);
  if (from === null || slot.days.length === 0) return null;
  const endMin = minutesOf(slot.end);
  const to = endMin !== null && endMin > from ? endMin : from + DEFAULT_LENGTH_MIN;
  for (let d = 0; d <= 7; d++) {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + d);
    if (!slot.days.includes(WEEKDAYS[(day.getDay() + 6) % 7])) continue;
    const start = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 0, from);
    const end = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 0, to);
    if (end > now) return { start, end, inProgress: start <= now };
  }
  return null;
}

export interface Upcoming extends NextTime {
  entry: ClassEntry;
}

/** The class happening now, else the next one within a week. */
export function upcomingClass(list: ClassEntry[], now = new Date()): Upcoming | null {
  let best: Upcoming | null = null;
  for (const entry of list) {
    const next = nextTime(entry, now);
    if (next && (!best || next.start < best.start)) best = { entry, ...next };
  }
  return best;
}

/** "Now, until 11:15 AM", "Today 10:00 AM · in 25 min", "Tomorrow 9:00 AM", "Wednesday 2:00 PM". */
export function whenText(up: NextTime, now = new Date()): string {
  const clock = (d: Date) => formatClock(`${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`);
  if (up.inProgress) return `Now, until ${clock(up.end)}`;
  const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((midnight(up.start) - midnight(now)) / 86_400_000);
  const day = days === 0 ? "Today" : days === 1 ? "Tomorrow" : DAY_NAMES[WEEKDAYS[(up.start.getDay() + 6) % 7]];
  const mins = Math.round((up.start.getTime() - now.getTime()) / 60_000);
  return `${day} ${clock(up.start)}${days === 0 && mins <= 90 ? ` · in ${mins} min` : ""}`;
}

/** Room id -> the courses held there, for highlighting class rooms on the map. */
export function classRoomIndex(list: ClassEntry[]): Map<string, string[]> {
  const index = new Map<string, string[]>();
  for (const entry of list) {
    if (!entry.room) continue;
    const names = index.get(entry.room) ?? [];
    if (!names.includes(courseName(entry))) names.push(courseName(entry));
    index.set(entry.room, names);
  }
  return index;
}
