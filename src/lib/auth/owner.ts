/**
 * Platform owners are listed in ADMIN_EMAILS. The status only counts for a verified identity
 * (the emailed confirmation link, a password reset link or Google sign-in), so registering someone else's address
 * grants nothing.
 */
import { config } from "../config";

export const isOwnerEmail = (email: string) =>
  config()
    .ADMIN_EMAILS.split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean)
    .includes(email.trim().toLowerCase());
