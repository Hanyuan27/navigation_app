// Camera/photo helpers. A file input with capture="environment" opens the
// phone camera and works over plain HTTP, unlike getUserMedia.

interface DetectedBarcode {
  rawValue: string;
}
interface BarcodeDetectorLike {
  detect(source: ImageBitmapSource): Promise<DetectedBarcode[]>;
}
type BarcodeDetectorCtor = new (options: { formats: string[] }) => BarcodeDetectorLike;

function drawScaled(bitmap: ImageBitmap, maxSide: number): HTMLCanvasElement {
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return canvas;
}

/** Downscale a photo (long side <= 1568 px, the size Claude reads best) and return base64 JPEG. */
export async function photoToJpegBase64(file: File, maxSide = 1568): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const dataUrl = drawScaled(bitmap, maxSide).toDataURL("image/jpeg", 0.85);
  bitmap.close();
  return dataUrl.slice(dataUrl.indexOf(",") + 1);
}

/** Decode a QR code from a photo: native BarcodeDetector when available, jsQR otherwise. */
export async function decodeQr(file: File): Promise<string | null> {
  const bitmap = await createImageBitmap(file);
  try {
    const Detector = (window as unknown as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector;
    if (Detector) {
      try {
        const codes = await new Detector({ formats: ["qr_code"] }).detect(bitmap);
        if (codes.length) return codes[0].rawValue;
      } catch {
        // fall through to jsQR
      }
    }
    const { default: jsQR } = await import("jsqr"); // loaded only when someone scans
    for (const side of [1024, 2048]) {
      const canvas = drawScaled(bitmap, side);
      const ctx = canvas.getContext("2d")!;
      const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const code = jsQR(image.data, image.width, image.height);
      if (code?.data) return code.data;
    }
    return null;
  } finally {
    bitmap.close();
  }
}
