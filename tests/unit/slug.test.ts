import { describe, expect, it } from "vitest";
import { slugify } from "../../src/shared/slug.js";

describe("slugify", () => {
  it("creates a stable URL-safe slug", () => {
    expect(slugify("  Founder Sneaker — Limited Edition! ")).toBe("founder-sneaker-limited-edition");
  });
});
