/** InputSanitizationService: normalises untrusted text without changing its meaning. */

// Control characters (except tab/newline), zero-width characters and bidirectional overrides.
const HIDDEN = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F​-‏‪-‮⁠-⁤⁦-⁩﻿]|[\u{E0000}-\u{E007F}]/gu;

export function sanitizeText(input: string): { text: string; removedHidden: number } {
  const normalised = input.normalize("NFC").replace(/\r\n?/g, "\n");
  let removedHidden = 0;
  const text = normalised.replace(HIDDEN, () => {
    removedHidden += 1;
    return "";
  });
  return { text, removedHidden };
}

export const clip = (value: string, max: number) => (value.length > max ? `${value.slice(0, max - 1)}…` : value);
