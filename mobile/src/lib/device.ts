// Small wrappers around phone features: storage, speech, dialogs and the location fix.

import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Location from "expo-location";
import * as Speech from "expo-speech";
import { Alert, Platform } from "react-native";
import type { Fix } from "./campus";

export async function loadJson(key: string): Promise<unknown> {
  try {
    const raw = await AsyncStorage.getItem(key);
    return raw ? (JSON.parse(raw) as unknown) : null;
  } catch {
    return null;
  }
}

export async function saveJson(key: string, value: unknown): Promise<void> {
  try {
    await AsyncStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage full or unavailable: the data lasts until the app closes.
  }
}

export function speak(text: string, onDone?: () => void): void {
  void Speech.stop();
  Speech.speak(text, { language: "en-US", onDone, onStopped: onDone, onError: onDone });
}

export function stopSpeaking(): void {
  void Speech.stop();
}

/** The phone's position, only to suggest the building. It never leaves the phone. */
export async function currentFix(): Promise<Fix> {
  const permission = await Location.requestForegroundPermissionsAsync();
  if (!permission.granted) {
    throw new Error("Location access is off. Allow it in your phone's settings, or tap your building.");
  }
  const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
  return {
    lat: position.coords.latitude,
    lng: position.coords.longitude,
    accuracy: position.coords.accuracy ?? 100,
  };
}

/** A message with an OK button (Alert does nothing on the web, so use the browser's). */
export function notify(title: string, message: string): void {
  if (Platform.OS === "web") window.alert(`${title}

${message}`);
  else Alert.alert(title, message);
}

/** Ask before doing something; onConfirm runs only after a yes. */
export function confirmAction(title: string, message: string, action: string, onConfirm: () => void, destructive = false): void {
  if (Platform.OS === "web") {
    if (window.confirm(`${title}

${message}`)) onConfirm();
    return;
  }
  Alert.alert(title, message, [
    { text: "Cancel", style: "cancel" },
    { text: action, style: destructive ? "destructive" : "default", onPress: onConfirm },
  ]);
}
