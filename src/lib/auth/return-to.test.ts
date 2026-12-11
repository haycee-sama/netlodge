import { describe, expect, it } from "vitest";
import { authHref, safeReturnTo } from "./return-to";

describe("safeReturnTo", () => {
  it("preserves same-origin paths and booking context", () => {
    expect(safeReturnTo("/rooms/room-1?intent=book&checkIn=2027-01-01")).toBe("/rooms/room-1?intent=book&checkIn=2027-01-01");
  });

  it("rejects external and protocol-relative destinations", () => {
    expect(safeReturnTo("https://attacker.example/path", "/student")).toBe("/student");
    expect(safeReturnTo("//attacker.example/path", "/student")).toBe("/student");
  });

  it("rejects backslash and auth-loop destinations", () => {
    expect(safeReturnTo(String.fromCharCode(92) + String.fromCharCode(92) + "attacker.example")).toBe("/");
    expect(safeReturnTo("/login?redirect=/rooms/1")).toBe("/");
    expect(safeReturnTo("/callback")).toBe("/");
  });

  it("encodes the validated return destination", () => {
    expect(authHref("/register", "/rooms/room-1?intent=book")).toBe("/register?redirect=%2Frooms%2Froom-1%3Fintent%3Dbook");
  });
});
