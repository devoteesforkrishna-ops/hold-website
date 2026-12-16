// Resize and re-encode a chosen photo as a JPEG small enough for the `submit` function.
// Same rules as the original portal (supabase/functions/_shared/model.ts).
import { maxPhotoBytes, maxPhotoDimension } from '../../../supabase/functions/_shared/model';

export async function preparePhoto(file: File): Promise<string> {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 12 * 1024 * 1024) {
    throw new Error('Choose a JPEG, PNG, or WebP photo under 12 MB.');
  }
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error('This photo could not be opened. Choose another image.');
  });
  try {
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, maxPhotoDimension / Math.max(bitmap.width, bitmap.height));
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('This browser could not prepare the photo.');
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.88, 0.76, 0.64, 0.5]) {
      const data = canvas.toDataURL('image/jpeg', quality);
      const encoded = data.slice('data:image/jpeg;base64,'.length);
      if (data.startsWith('data:image/jpeg;base64,') && encoded.length <= Math.ceil(maxPhotoBytes / 3) * 4) return encoded;
    }
    throw new Error('This photo is too large after compression. Choose another photo or continue without one.');
  } finally {
    bitmap.close();
  }
}
