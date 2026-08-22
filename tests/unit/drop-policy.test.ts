import { describe, expect, it } from "vitest";
import { assertDropReservable } from "../../src/modules/drops/drop-policy.js";

const now = new Date("2026-08-22T16:00:00.000Z");

describe("assertDropReservable", () => {
  it("accepts a published drop inside its sale window", () => {
    expect(() =>
      assertDropReservable(
        {
          status: "PUBLISHED",
          startsAt: new Date("2026-08-22T15:00:00.000Z"),
          endsAt: new Date("2026-08-22T17:00:00.000Z"),
        },
        now,
      ),
    ).not.toThrow();
  });

  it("rejects a drop before it starts", () => {
    expect(() =>
      assertDropReservable(
        { status: "PUBLISHED", startsAt: new Date("2026-08-22T17:00:00.000Z"), endsAt: null },
        now,
      ),
    ).toThrowError(/not started/i);
  });

  it("rejects a sold-out drop", () => {
    expect(() =>
      assertDropReservable(
        { status: "SOLD_OUT", startsAt: new Date("2026-08-22T15:00:00.000Z"), endsAt: null },
        now,
      ),
    ).toThrowError(/sold out/i);
  });
});
