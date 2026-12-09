/** The database address always asks for full certificate checks, so the pg driver keeps today's protection. */
import { describe, expect, it } from "vitest";
import { withFullTlsVerification } from "../src/lib/db/client";

describe("database TLS mode", () => {
  it("turns require, prefer and verify-ca into verify-full and keeps the rest of the address", () => {
    for (const mode of ["require", "prefer", "verify-ca"]) {
      const out = new URL(withFullTlsVerification(`postgresql://u:p@db.example.test/app?sslmode=${mode}&channel_binding=require`));
      expect(out.searchParams.get("sslmode")).toBe("verify-full");
      expect(out.searchParams.get("channel_binding")).toBe("require");
      expect(`${out.username}:${out.password}@${out.host}${out.pathname}`).toBe("u:p@db.example.test/app");
    }
  });
  it("leaves other modes and addresses without one alone", () => {
    expect(withFullTlsVerification("postgresql://u:p@localhost/app?sslmode=disable")).toContain("sslmode=disable");
    expect(withFullTlsVerification("postgresql://u:p@localhost/app?sslmode=verify-full")).toContain("sslmode=verify-full");
    expect(withFullTlsVerification("postgresql://u:p@localhost/app")).not.toContain("sslmode");
  });
});
