import { describe, it, expect } from "vitest";
import { marked } from "marked";
import { formatMarkdownTable } from "@shared/lib/markdownTable";

describe("formatMarkdownTable", () => {
  it.each([
    ["choice", "tea|coffee", "tea|coffee"],
    ["drink|size", "small", "small"],
    ["choice", "a\\|b", "a\\|b"],
    ["choice", "C:\\work\\file", "C:\\work\\file"],
    ["choice", "`C:\\work\\file`", "<code>C:\\work\\file</code>"],
    ["choice", "a\\*b\\*", "a*b*"],
    ["choice", "plain text", "plain text"],
  ])("keeps %j and %j in their original cells", (header, value, expected) => {
    const markdown = formatMarkdownTable([
      [header, "tail"],
      [value, "KEEP"],
    ]);
    const html = marked.parse(markdown, { async: false });
    expect(html).toContain(`<th>${header}</th>`);
    expect(html).toContain("<th>tail</th>");
    expect(html).toContain(`<td>${expected}</td>`);
    expect(html).toContain("<td>KEEP</td>");
  });

  it.each(["\r\n", "\n", "\r"])("keeps %j inside a cell and preserves a preceding backslash", (newline) => {
    const markdown = formatMarkdownTable([
      ["choice", "tail"],
      [`line 1${newline}line 2`, "KEEP"],
      [`path\\${newline}next`, "KEEP"],
    ]);
    const html = marked.parse(markdown, { async: false });
    expect(html).toContain("<td>line 1<br>line 2</td>");
    expect(html).toContain("<td>path\\<br>next</td>");
    expect(html.match(/<td>KEEP<\/td>/g)).toHaveLength(2);
  });
});
