import { describe, expect, it } from "vitest";
import { assertDeliveryUrl, validateMediaDeliveryBase, validateMediaDeliveryOrigin } from "../../lib/db/publication";

const digest = "a".repeat(64);

describe("canonical media delivery bases", () => {
  it.each(["https://delivery.example.org", "https://delivery.example.org/dobrovinky/media"])(
    "accepts exact rendition URLs under %s", base => {
      expect(validateMediaDeliveryBase(base)).toBe(base);
      expect(() => assertDeliveryUrl(base, `${base}/${digest}/thumb.webp`, digest, "thumb")).not.toThrow();
      expect(() => assertDeliveryUrl(base, `${base}/${digest}/thumb.webp?x=1`, digest, "thumb")).toThrow();
      expect(() => assertDeliveryUrl(base, `${base}/${digest}/other.webp`, digest, "thumb")).toThrow();
    });
  it.each([
    "http://delivery.example.org", "https://user@delivery.example.org", "https://delivery.example.org/",
    "https://delivery.example.org/dobrovinky/media/", "https://delivery.example.org/a//b",
    "https://delivery.example.org/a/../b", "https://delivery.example.org/a/%2e%2e/b",
    "https://delivery.example.org/a%2fb", "https://delivery.example.org/a?x=1",
    "https://delivery.example.org/a#x", "https://DELIVERY.example.org/a",
    "https://delivery.example.org:443/a", "https://delivery.example.org/a\\b",
  ])("rejects noncanonical base %s", base => expect(() => validateMediaDeliveryBase(base)).toThrow());
  it("keeps hosted origin validation origin-only", () => {
    expect(() => validateMediaDeliveryOrigin("https://delivery.example.org/dobrovinky/media")).toThrow();
    expect(validateMediaDeliveryOrigin("https://delivery.example.org")).toBe("https://delivery.example.org");
  });
});
