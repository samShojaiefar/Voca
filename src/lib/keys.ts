// Shared key-label helpers (used by the setup steps and anywhere else a
// trigger key is shown). uiohook-style key codes -> readable labels.

export const KEY_LABELS: Record<string, string> = {
  "29": "Ctrl",
  "3613": "Right Ctrl",
  "42": "Shift",
  "54": "Right Shift",
  "56": "Alt",
  "3640": "Right Alt",
  "3675": "Win",
  "3676": "Right Win",
  "57": "Space",
  "58": "Caps Lock",
};

export function formatKey(raw: string): string {
  const match = /^KEYCODE:(\d+)$/i.exec(raw);
  if (!match) return raw;
  return KEY_LABELS[match[1]] ?? raw;
}