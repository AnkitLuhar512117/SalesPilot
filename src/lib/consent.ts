/** The visitor's cookie choice, read in the browser. Kept apart from the banner so that file exports only a component. */
export const CONSENT_COOKIE = "sp_consent";

/** "accepted", "declined", or null while the visitor hasn't chosen. */
export function consent(): "accepted" | "declined" | null {
  if (typeof document === "undefined") return null;
  const value = document.cookie.split("; ").find((c) => c.startsWith(`${CONSENT_COOKIE}=`))?.split("=")[1];
  return value === "accepted" || value === "declined" ? value : null;
}

/** Optional things (that a guest has seen the welcome tour) are remembered only after the visitor accepts. */
export const mayRemember = () => consent() === "accepted";
