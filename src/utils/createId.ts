// Makes a unique-enough id for pages and phrases.
//
// Why not just crypto.randomUUID()? Browsers only offer it on "secure" pages (https or localhost).
// When you open the dev server from your phone over Wi-Fi (http://192.168.x.x:5173) it's missing,
// so we fall back to a timestamp + random characters.
export function createId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID();
  }
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
}
