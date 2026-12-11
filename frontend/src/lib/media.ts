/** A file's bytes as base64, unchanged (a syllabus PDF). */
export async function fileToBase64(file: File, maxBytes: number): Promise<string> {
  if (!file.size) throw new Error("The file is empty. Choose another one.");
  if (file.size > maxBytes) {
    throw new Error(
      `This file is larger than ${Math.round(maxBytes / 1_000_000)} MB. Take a screenshot of the page with your professor's office hours instead.`,
    );
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

// Decode with the browser's image element so camera orientation and supported
// phone formats work even in browsers without createImageBitmap.
export async function photoToJpegBase64(file: File, maxSide = 1568): Promise<string> {
  if (!file.size) throw new Error("The photo is empty. Choose another image.");
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    try {
      await image.decode();
    } catch {
      throw new Error("Cannot open this photo. Try a JPEG, PNG or screenshot.");
    }
    const scale = Math.min(1, maxSide / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Cannot prepare this photo. Try a smaller screenshot.");
    // Transparent screenshots need a light background when converted to JPEG.
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    const data = canvas.toDataURL("image/jpeg", 0.92);
    if (!data.startsWith("data:image/jpeg;base64,")) throw new Error("Could not convert this photo to JPEG.");
    return data.slice(data.indexOf(",") + 1);
  } finally {
    URL.revokeObjectURL(url);
  }
}
