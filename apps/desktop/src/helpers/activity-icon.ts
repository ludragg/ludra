const cache = new WeakMap<Uint8Array, string>();

export function activityIconUrl(icon: Uint8Array | undefined): string {
  if (!icon || icon.length < 8) {
    return "";
  }
  if (icon[0] !== 0x89 || icon[1] !== 0x50 || icon[2] !== 0x4e || icon[3] !== 0x47) {
    return "";
  }
  const cached = cache.get(icon);
  if (cached !== undefined) {
    return cached;
  }
  let binary = "";
  for (let i = 0; i < icon.length; i++) {
    binary += String.fromCharCode(icon[i]);
  }
  const url = `data:image/png;base64,${btoa(binary)}`;
  cache.set(icon, url);
  return url;
}

export function decodeBase64(encoded: string | null | undefined): Uint8Array {
  if (!encoded) {
    return new Uint8Array();
  }
  try {
    const binary = atob(encoded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return new Uint8Array();
  }
}
