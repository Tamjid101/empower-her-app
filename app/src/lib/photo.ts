// Picks a photo (camera or library) and shrinks it on the phone before it's sent, so uploads are
// quick on 4G and the AI reads a sharp but small image (longest side 2000px, JPEG).
import { Platform } from 'react-native';

const LONG_EDGE = 2000;

export function pickPhoto(): Promise<{ base64: string; mediaType: string; previewUri: string } | null> {
  if (Platform.OS !== 'web' || typeof document === 'undefined') return Promise.reject(new Error('scan_web_only'));
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.setAttribute('capture', 'environment'); // phones open the back camera; "choose photo" is still offered
    input.style.display = 'none';
    let settled = false;
    const done = (v: Awaited<ReturnType<typeof pickPhoto>> | Error) => {
      if (settled) return;
      settled = true;
      input.remove();
      if (v instanceof Error) reject(v);
      else resolve(v);
    };
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return done(null);
      if (!file.type.startsWith('image/')) return done(new Error('photo_type'));
      try {
        done(await shrink(file));
      } catch {
        done(new Error('photo_type'));
      }
    };
    // closing the picker without choosing: browsers fire "cancel" (newer) or nothing
    input.addEventListener('cancel', () => done(null));
    document.body.appendChild(input);
    input.click();
  });
}

async function shrink(file: File) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((ok, bad) => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = bad;
      i.src = url;
    });
    const scale = Math.min(1, LONG_EDGE / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.naturalWidth * scale);
    canvas.height = Math.round(img.naturalHeight * scale);
    canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
    return { base64: dataUrl.slice(dataUrl.indexOf(',') + 1), mediaType: 'image/jpeg', previewUri: dataUrl };
  } finally {
    URL.revokeObjectURL(url);
  }
}
