/** 縮圖規格：長邊 480px、webp、品質 0.75，單張約 20–60KB */
export const THUMB_MAX = 480;
export const THUMB_QUALITY = 0.75;

export async function makeThumbnail(file: Blob): Promise<{ thumb: Blob; width: number; height: number }> {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const scale = Math.min(1, THUMB_MAX / Math.max(bitmap.width, bitmap.height));
  const w = Math.round(bitmap.width * scale);
  const h = Math.round(bitmap.height * scale);

  const canvas = new OffscreenCanvas(w, h);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D not supported');
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();

  const thumb = await canvas.convertToBlob({ type: 'image/webp', quality: THUMB_QUALITY });
  return { thumb, width: w, height: h };
}
