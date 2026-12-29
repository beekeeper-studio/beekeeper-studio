import { describe, expect, it, vi } from "vitest";
import { marked } from "marked";
import ResultTable from "@/components/editor/ResultTable.vue";
import { buildCopyText } from "@/lib/menu/tableMenu";

const methods = (ResultTable as any).methods ?? (ResultTable as any).options?.methods;

function fixture(title: string, value: string) {
  const columns = [{ title, field: "c0" }, { title: "tail", field: "c1" }];
  const rows = [{ c0: value, c1: "KEEP" }];
  return { columns, rows };
}

const exporters = {
  async clipboard(title: string, value: string) {
    const { columns, rows } = fixture(title, value);
    const writeText = vi.fn();
    await methods.clipboard.call({
      tableColumns: columns,
      tabulator: { getData: () => rows },
      $native: { clipboard: { writeText } },
    }, "md");
    return writeText.mock.calls[0][0] as string;
  },
  async download(title: string, value: string) {
    const { columns, rows } = fixture(title, value);
    const data = [
      { columns: columns.map((col) => ({ value: col.title })) },
      ...rows.map((row) => ({ columns: [row.c0, row.c1].map((cell) => ({ value: cell })) })),
    ];
    const download = vi.fn();
    methods.download.call({ query: {}, tabulator: { download } }, "md");
    const [format] = download.mock.calls[0];
    const write = vi.fn();
    format(data, {}, write);
    return write.mock.calls[0][0] as string;
  },
  async selection(title: string, value: string) {
    const { rows } = fixture(title, value);
    return buildCopyText(rows, { type: "markdown" }, { c0: title, c1: "tail" });
  },
};

describe.each(Object.entries(exporters))("Markdown %s", (_, output) => {
  it.each([
    ["choice", "tea|coffee", "tea|coffee"],
    ["drink|size", "small", "small"],
    ["choice", "a\\|b", "a\\|b"],
    ["choice", "line 1\r\nline 2", "line 1<br>line 2"],
    ["choice", "path\\\r\nnext", "path\\<br>next"],
    ["choice", "C:\\work\\file", "C:\\work\\file"],
    ["choice", "a\\*b\\*", "a*b*"],
  ])("keeps %j / %j in their original cells", async (title, value, renderedValue) => {
    const html = marked.parse(await output(title, value), { async: false });
    expect(html).toContain("<th>" + title + "</th>");
    expect(html).toContain("<td>" + renderedValue + "</td>");
    expect(html).toContain("<td>KEEP</td>");
  });

  it("does not rewrite backslashes in a Markdown code span", async () => {
    const html = marked.parse(await output("choice", "`C:\\work\\file`"), { async: false });
    expect(html).toContain("<code>C:\\work\\file</code>");
  });
});
