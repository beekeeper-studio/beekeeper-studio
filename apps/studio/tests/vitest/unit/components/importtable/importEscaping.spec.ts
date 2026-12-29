import { describe, it, expect, vi, beforeEach } from "vitest";

const { TabulatorFull } = vi.hoisted(() => ({ TabulatorFull: vi.fn() }));
vi.mock("tabulator-tables", async (importOriginal) => ({
  ...(await importOriginal<any>()),
  TabulatorFull,
}));

import ImportFile from "@/components/importtable/ImportFile.vue";
import ImportMapper from "@/components/importtable/ImportMapper.vue";
import ImportPreview from "@/components/importtable/ImportPreview.vue";

const optionsOf = (component: any) => component.options ?? component;

const payload = "<img src=x onerror=alert(1)>";
const escaped = "&lt;img src=x onerror=alert(1)&gt;";

// File headers and column names come from outside the app, and Tabulator renders
// column titles, formatter results and list items as HTML.
describe("import screens escape file headers and column names", () => {
  beforeEach(() => TabulatorFull.mockReset());

  it("ImportFile escapes file headers used as column titles", async () => {
    const ctx = {
      $refs: {},
      $util: {
        send: async (name: string) =>
          name === "import/getFilePreview"
            ? { data: [], columns: [{ title: payload, field: payload }] }
            : undefined,
      },
    };
    await optionsOf(ImportFile).methods.previewFile.call(ctx);

    const { columns } = TabulatorFull.mock.calls[0][1];
    expect(columns[0].title).toBe(escaped);
    expect(columns[0].field).toBe(payload);
  });

  it("ImportPreview escapes column titles", () => {
    const [column] = optionsOf(ImportPreview).computed.importColumns.call({
      importOptions: { importMap: [{ tableColumn: payload }] },
    });

    expect(column.title).toBe(escaped);
    expect(column.field).toBe(payload);
  });

  it("ImportMapper escapes dropdown items but keeps option labels raw", () => {
    const columns = optionsOf(ImportMapper).computed.importColumns.call({
      ignoreText: "IGNORE",
      tableColumnNames: { [payload]: payload },
    });
    const { editorParams } = columns.find((c: any) => c.field === "tableColumn");

    expect(editorParams.values[payload]).toBe(payload);
    expect(editorParams.itemFormatter(payload)).toBe(escaped);
  });

  it("ImportMapper escapes the selected column name", () => {
    const html = optionsOf(ImportMapper).methods.importFormatter.call(
      { ignoreText: "IGNORE", findByColumnName: () => null, getColumnAttributes: (): string[] => [] },
      { getValue: () => payload }
    );

    expect(html).toContain(escaped);
    expect(html).not.toContain("<img");
  });
});
