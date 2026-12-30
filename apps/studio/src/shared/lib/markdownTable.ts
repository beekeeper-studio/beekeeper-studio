import { markdownTable } from "markdown-table";

function escapeCell(cell: string): string {
  return cell.replace(/\\+|\||\r\n?|\n/g, (token, offset: number) => {
    if (token === "|") return "\\|";
    if (token[0] !== "\\") return "<br>";

    // Keep a backslash literal before the escape or <br> we are about to add.
    const next = cell[offset + token.length];
    return next === "|" || next === "\r" || next === "\n" ? token + token : token;
  });
}

export function formatMarkdownTable(rows: Parameters<typeof markdownTable>[0]): string {
  return markdownTable(rows.map((row) =>
    row.map((cell) => typeof cell === "string" ? escapeCell(cell) : cell)
  ));
}
