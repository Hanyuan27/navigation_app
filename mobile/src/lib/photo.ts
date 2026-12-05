// Photos of door signs and class schedules. They are downscaled on the phone
// and sent to the IndoorNav server, which asks OpenAI to read the text; the
// user always checks the result.

import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";

export type PhotoSource = "camera" | "library";

export interface Photo {
  uri: string;
  base64: string;
  mediaType: "image/jpeg";
}

/** Take or choose a photo; returns a JPEG whose long side is at most maxSide, or null when cancelled. */
export async function pickPhoto(source: PhotoSource, maxSide: number): Promise<Photo | null> {
  if (source === "camera") {
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) {
      throw new Error("Camera access is off. Allow it in your phone's settings, or choose a photo instead.");
    }
  }
  const options: ImagePicker.ImagePickerOptions = { mediaTypes: ["images"], quality: 1 };
  const result =
    source === "camera" ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
  if (result.canceled || !result.assets?.length) return null;

  const asset = result.assets[0];
  const context = ImageManipulator.manipulate(asset.uri);
  if (Math.max(asset.width, asset.height) > maxSide) {
    context.resize(asset.width >= asset.height ? { width: maxSide } : { height: maxSide });
  }
  const image = await context.renderAsync();
  const saved = await image.saveAsync({ base64: true, compress: 0.85, format: SaveFormat.JPEG });
  if (!saved.base64) throw new Error("Could not read the photo. Try another one.");
  return { uri: saved.uri, base64: saved.base64, mediaType: "image/jpeg" };
}
