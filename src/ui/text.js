// Plain-language text shared by the pages.
export const autoTitle = (name, date = new Date()) =>
  `Help from ${name}, ${date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`;

export function deviceName(ua = globalThis.navigator?.userAgent || '') {
  if (/iPhone/.test(ua)) return 'iPhone';
  if (/iPad/.test(ua)) return 'iPad';
  if (/Android/.test(ua)) return /Mobile/.test(ua) ? 'Android phone' : 'Android tablet';
  return 'computer';
}
