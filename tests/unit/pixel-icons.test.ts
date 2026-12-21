import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { EMOJI_ICONS, PIXEL_ICONS, PixelIcon } from "@/components/PixelIcon";
import { PILLARS } from "@/lib/shared/pillars";

describe("pixel icons", () => {
  it("every icon is a 12×12 grid whose letters all have a colour", () => {
    for (const [name, icon] of Object.entries(PIXEL_ICONS)) {
      expect(icon.rows, name).toHaveLength(12);
      for (const row of icon.rows) {
        expect(row, name).toHaveLength(12);
        for (const ch of row) if (ch !== "." && ch !== "o") expect(icon.colors, `${name} ${ch}`).toHaveProperty(ch);
      }
    }
  });

  it("covers the four pillars and every emoji it replaces", () => {
    for (const p of PILLARS) expect(PIXEL_ICONS).toHaveProperty(p);
    for (const name of Object.values(EMOJI_ICONS)) expect(PIXEL_ICONS).toHaveProperty(name);
  });

  it("renders crisp SVG, hidden from screen readers unless labelled", () => {
    const plain = renderToStaticMarkup(createElement(PixelIcon, { name: "streak" }));
    expect(plain).toContain('shape-rendering="crispEdges"');
    expect(plain).toContain('aria-hidden="true"');
    expect(plain).toContain('data-icon="streak"');
    const labelled = renderToStaticMarkup(createElement(PixelIcon, { name: "rest", label: "Rest day" }));
    expect(labelled).toContain('role="img"');
    expect(labelled).toContain('aria-label="Rest day"');
  });
});
