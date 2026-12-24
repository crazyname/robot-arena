/** Runtime loads the exact original SVG files. Vite resolves URLs for production/base paths. */
const files = import.meta.glob('../assets/toy-kart-v01/svg/**/*.svg', {
  eager: true, query: '?url', import: 'default',
}) as Record<string, string>;
const PREFIX = '../assets/toy-kart-v01/svg/';
const urls = new Map(Object.entries(files).map(([path, url]) => [path.slice(PREFIX.length, -4), url]));
const images = new Map<string, Promise<HTMLImageElement>>();

export function assetUrl(key: string): string | undefined { return urls.get(key); }
export function loadArt(key: string): Promise<HTMLImageElement> {
  const old = images.get(key);
  if (old) return old;
  const url = assetUrl(key);
  if (!url) return Promise.reject(new Error('Missing art key ' + key));
  const pending = new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Could not decode art ' + key));
    image.src = url;
  });
  images.set(key, pending);
  return pending;
}

export type ArtSet = Readonly<{
  images: ReadonlyMap<string, HTMLImageElement>;
  missing: readonly string[];
}>;
/** Preload once per page; concurrent renderers share decoding. Never fetch art each tick. */
export async function loadArenaArt(): Promise<ArtSet> {
  const keys = ['cart/shadow', 'cart/steering_overlay', 'cart/wheel_road', 'cart/wheel_slick', 'cart/wheel_grip',
    'arena/floor_tile', 'arena/barrier_straight', 'arena/barrier_corner'];
  for (const team of ['blue', 'amber']) {
    for (const k of ['balanced', 'agile', 'sturdy']) keys.push('cart/chassis_' + k + '_' + team);
    for (const k of ['rounded', 'compact', 'wide']) keys.push('cart/bumper_' + k + '_' + team);
    for (const k of ['standard', 'speed', 'endurance']) keys.push('cart/power_' + k + '_' + team);
  }
  for (const driver of ['hammy', 'rusty']) for (const expression of ['idle', 'boost', 'hit']) {
    keys.push('drivers/' + driver + '_seated_' + expression);
  }
  const entries = await Promise.all(keys.map(async key => {
    try { return [key, await loadArt(key)] as const; }
    catch { return [key, null] as const; }
  }));
  const result = new Map<string, HTMLImageElement>();
  const missing: string[] = [];
  for (const [key, image] of entries) {
    if (image) result.set(key, image);
    else missing.push(key);
  }
  return { images: result, missing };
}
