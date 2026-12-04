// Camera/photo helpers. A file input with capture="environment" opens the
// phone camera and works over plain HTTP, unlike getUserMedia.

function drawScaled(bitmap: ImageBitmap, maxSide: number): HTMLCanvasElement {
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return canvas;
}

/** Downscale a photo (long side <= 1568 px) and return base64 JPEG. */
export async function photoToJpegBase64(file: File, maxSide = 1568): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const dataUrl = drawScaled(bitmap, maxSide).toDataURL("image/jpeg", 0.85);
  bitmap.close();
  return dataUrl.slice(dataUrl.indexOf(",") + 1);
}
