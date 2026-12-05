import { describe, expect, it } from "vitest";
import { snapClickOutOfLink } from "./livePreview";

describe("clicks next to rendered links", () => {
  const he = "העיר האבודה - [[שכבה 0 – העיר האבודה]]";
  it("a click at the end of a link's label at the end of a line goes past the ]]", () => {
    expect(snapClickOutOfLink(he, he.length - 2)).toBe(he.length);
  });
  it("works for aliased links too", () => {
    const t = "go to [[Level 1#2-17C|the shrine]]";
    expect(snapClickOutOfLink(t, t.indexOf("]]"))).toBe(t.length);
    expect(snapClickOutOfLink(t, t.indexOf("the shrine"))).toBe(t.indexOf("[["));
  });
  it("works for markdown links", () => {
    const t = "see [the map](https://x.y) now";
    expect(snapClickOutOfLink(t, t.indexOf("]("))).toBe(t.indexOf(" now"));
    expect(snapClickOutOfLink(t, t.indexOf("the map"))).toBe(t.indexOf("[the"));
  });
  it("leaves other positions alone", () => {
    expect(snapClickOutOfLink(he, 3)).toBe(3);
    expect(snapClickOutOfLink(he, he.indexOf("[[") + 5)).toBe(he.indexOf("[[") + 5);
    const img = "![[map.png]]";
    expect(snapClickOutOfLink(img, img.length - 2)).toBe(img.length - 2);
  });
});
