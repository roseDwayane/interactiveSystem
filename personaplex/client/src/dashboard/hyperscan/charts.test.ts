/* Story H2: the charts and tables of the detail pages are text, and every label is escaped. */
import { describe, expect, test } from "vitest";
import { bars, confusion, count, esc, figures, fixed, grouped, heat, legend, lines, pct, scatter, signed, table, tiny } from "./charts";

const tags = (html: string, tag: string) => html.match(new RegExp(`<${tag}[ >]`, "g"))?.length ?? 0;
const EVIL = '<img src=x onerror="alert(1)">&\'';

test("numbers are written one way everywhere", () => {
  expect([pct(0.123456), pct(0.5, 0), pct(1)]).toEqual(["12.3 %", "50 %", "100.0 %"]);
  expect([count(1234), count(30), count(5678), count(1234567), count(0)]).toEqual(["1 234", "30", "5 678", "1 234 567", "0"]);
  expect([signed(0.0213), signed(-0.5), signed(0), signed(0.68, 4)]).toEqual(["+0.02", "−0.50", "+0.00", "+0.6800"]);
  expect([fixed(0.5721), fixed(0.5721, 3)]).toEqual(["0.57", "0.572"]);
  expect([tiny(0.0000405), tiny(0.25), tiny(0), tiny(-0.0002)]).toEqual(["4.05e-5", "0.2500", "0.0000", "-2.00e-4"]);
});

test("text from the file can never become markup", () => {
  expect(esc(EVIL)).toBe("&#60;img src=x onerror=&#34;alert(1)&#34;&#62;&#38;&#39;");
  for (const html of [
    table([EVIL], [[EVIL, { text: EVIL, shade: 0.5 }]]), bars([{ label: EVIL, value: 1, text: EVIL }]), figures([{ label: EVIL, text: EVIL }]),
    confusion([[1]], [EVIL]), legend([{ name: EVIL, color: "red" }]), lines([{ name: EVIL, color: "red", x: [0, 1], y: [0, 1] }], EVIL, EVIL),
    grouped([EVIL], [{ name: EVIL, color: "red", values: [1] }], EVIL), scatter([0, 1], [0, 1], [0, 0], ["red"], EVIL, EVIL), heat([[1]], [EVIL], [EVIL]),
  ]) {
    expect(html).not.toContain("<img");
    expect(html).not.toContain('onerror="');
  }
});

describe("tables", () => {
  test("the first column is text and the others are numbers; a shade tints its cell", () => {
    const html = table(["STATE", "F1"], [["SINGLE", { text: "0.97", shade: 0.25 }], ["OTHER", { text: "0.50", shade: 7, cls: "best" }]]);
    expect(html).toContain("<th>STATE</th><th class=\"num\">F1</th>");
    expect(html).toContain('<td>SINGLE</td><td class="num shaded" style="--shade:0.250">0.97</td>');
    expect(html).toContain('<td class="num best shaded" style="--shade:1.000">0.50</td>');
  });

  test("a confusion matrix marks its diagonal and shades by the largest cell", () => {
    const html = confusion([[8, 2], [1, 4]], ["a", "b"]);
    expect(html).toContain('<td class="num diag shaded" style="--shade:1.000">8</td>');
    expect(html).toContain('<td class="num shaded" style="--shade:0.250">2</td>');
    expect(html).toContain('<td class="num diag shaded" style="--shade:0.500">4</td>');
    expect(html).toContain("<th class=\"num\">A</th><th class=\"num\">B</th>");
  });
});

test("bars are as long as their share of the largest value, or of the given one", () => {
  expect(bars([{ label: "a", value: 5, text: "5" }, { label: "b", value: 10, text: "10", color: "red" }]))
    .toBe('<div class="d-bars"><span>a</span><i style="--p:50.0%"></i><b>5</b><span>b</span><i style="--p:100.0%;--c:red"></i><b>10</b></div>');
  expect(bars([{ label: "a", value: 5, text: "5" }], 20)).toContain("--p:25.0%");
  expect(bars([{ label: "a", value: 0, text: "0" }])).toContain("--p:0.0%");
  expect(bars([{ label: "a", value: 30, text: "30" }], 20)).toContain("--p:100.0%");
});

describe("charts", () => {
  test("one line for each series, and its name in the legend", () => {
    const html = lines([{ name: "ONE", color: "red", x: [0, 1, 2], y: [0, 1, 0] }, { name: "TWO", color: "blue", x: [0, 2], y: [1, 1], dashed: true }], "X", "Y");
    expect(tags(html, "polyline")).toBe(2);
    expect(html).toContain('class="ln dash"');
    expect(html).toContain("ONE</span>");
    expect(html).toContain('text-anchor="start">0.00<');
    expect(html).toContain('text-anchor="end">2.00<');
  });

  test("one bar for each value of each series", () => {
    const html = grouped(["0–1", "1–2"], [{ name: "GAZE", color: "red", values: [3, 1] }, { name: "EEG", color: "blue", values: [0, 4000] }], "SAMPLES");
    expect(tags(html, "rect")).toBe(4);
    expect(html).toContain("<title>EEG · 1–2 · 4 000</title>");
    expect(html).toContain(">4 000</text>");
  });

  test("one dot for each sample, coloured by its group", () => {
    const html = scatter([0, 1, 2], [0, 1, 0], [0, 1, 1], ["red", "blue"], "X", "Y");
    expect(tags(html, "circle")).toBe(3);
    expect(html.match(/fill:blue/g)?.length).toBe(2);
  });

  test("one cell for each pair of channels, with its exact value", () => {
    const html = heat([[0.1, 0.2], [0.3, 0.123456]], ["A1", "A2"], ["B1", "B2"]);
    expect(tags(html, "rect")).toBe(4);
    expect(html).toContain("<title>A A2 · B B2 · 0.123456</title>");
    expect(html).toContain('data-min="0.100000" data-max="0.300000"');
  });
});
