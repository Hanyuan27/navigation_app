// The user's professors: each one's office bound to a room on the map, and their
// office hours. Saved in this browser only (localStorage), like the class
// schedule; the server only checks offices and reads syllabi, and keeps nothing.

import type { Weekday } from "../types";
import { daysText, nextTime, timeRange, WEEKDAYS, type ClassPlace, type NextTime, type TimeSlot } from "./schedule";

const STORAGE_KEY = "indoornav.professors.v1";
export const MAX_SLOTS = 8; // office-hour ranges per professor

/** A professor, with the office checked against the map (the same room fields as a class). */
export interface ProfessorEntry extends ClassPlace {
  id: string;
  name: string; // "Dr. Ana Ruiz"; "" when the syllabus gave none
  course: string; // the course of the syllabus: "MAT 206"; may be empty
  email: string;
  hours: TimeSlot[]; // office hours: weekdays and times
  note: string; // anything else: "also by appointment", "Thursdays on Zoom"
}

/** How the professor is named: "Dr. Ana Ruiz", else "MAT 206 instructor". */
export function professorName(p: Pick<ProfessorEntry, "name" | "course">): string {
  return p.name || (p.course ? `${p.course} instructor` : "Instructor");
}

const isString = (v: unknown): v is string => typeof v === "string";

function isSlot(v: unknown): v is TimeSlot {
  if (!v || typeof v !== "object") return false;
  const s = v as Record<string, unknown>;
  return (
    Array.isArray(s.days) && s.days.every((d) => WEEKDAYS.includes(d as Weekday)) && isString(s.start) && isString(s.end)
  );
}

function isProfessor(v: unknown): v is ProfessorEntry {
  if (!v || typeof v !== "object") return false;
  const p = v as Record<string, unknown>;
  return (
    isString(p.id) &&
    isString(p.name) &&
    isString(p.course) &&
    isString(p.email) &&
    Array.isArray(p.hours) &&
    p.hours.every(isSlot) &&
    isString(p.note) &&
    isString(p.roomText) &&
    (p.room === null || isString(p.room)) &&
    (p.number === null || isString(p.number)) &&
    (p.building === null || isString(p.building)) &&
    (p.floor === null || typeof p.floor === "number") &&
    (p.status === "mapped" || p.status === "unmapped" || p.status === "empty")
  );
}

export function loadProfessors(): ProfessorEntry[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]");
    return Array.isArray(list) ? list.filter(isProfessor) : [];
  } catch {
    return [];
  }
}

export function saveProfessors(list: ProfessorEntry[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
  } catch {
    // Private browsing or full storage: the list lasts until the page closes.
  }
}

/** "Mon, Wed · 2:00 PM–3:00 PM", "Thu · time not given". */
export function slotText(slot: TimeSlot): string {
  return `${daysText(slot.days) || "No day set"} · ${timeRange(slot) || "time not given"}`;
}

/** An office-hour range that ends before it starts: a misread to correct. */
export function badSlot(slot: TimeSlot): boolean {
  return !!(slot.start && slot.end && slot.end <= slot.start);
}

export interface UpcomingHours extends NextTime {
  entry: ProfessorEntry;
}

/** The office hours on now, else the next ones within a week. */
export function upcomingOfficeHours(list: ProfessorEntry[], now = new Date()): UpcomingHours | null {
  let best: UpcomingHours | null = null;
  for (const entry of list) {
    for (const slot of entry.hours) {
      const next = nextTime(slot, now);
      if (next && (!best || next.start < best.start)) best = { entry, ...next };
    }
  }
  return best;
}

/** Room id -> the professors with an office there, for marking offices on the map. */
export function officeRoomIndex(list: ProfessorEntry[]): Map<string, string[]> {
  const index = new Map<string, string[]>();
  for (const entry of list) {
    if (!entry.room) continue;
    const names = index.get(entry.room) ?? [];
    if (!names.includes(professorName(entry))) names.push(professorName(entry));
    index.set(entry.room, names);
  }
  return index;
}

/** The same professor for the same course: a new syllabus updates them instead of adding them twice. */
export function sameProfessor(a: Pick<ProfessorEntry, "name" | "course">, b: Pick<ProfessorEntry, "name" | "course">): boolean {
  const key = (p: Pick<ProfessorEntry, "name" | "course">) =>
    `${professorName(p).trim().toLowerCase()}|${p.course.replace(/[\s-]+/g, "").toLowerCase()}`;
  return key(a) === key(b);
}
