// ASE runs a batch of statements separated by whitespace. It rejects `;` as
// a separator (error 102), and `go` is an isql command, not SQL. People write
// both in a query editor, so split the text into batches on `go` lines and
// turn every `;` outside strings, quoted names and comments into a newline.

const GO_LINE = /^\s*go(?:\s+\d+)?\s*$/i;

/** Splits editor text into the batches to send to ASE, one per `go`. */
export function splitBatches(text: string): string[] {
  const batches: string[] = [];
  let current: string[] = [];
  let state: 'code' | 'block-comment' = 'code';
  let quote: string | null = null;

  for (const line of text.split(/\r?\n/)) {
    if (state === 'code' && quote === null && GO_LINE.test(line)) {
      batches.push(current.join('\n'));
      current = [];
      continue;
    }

    let out = '';
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      const next = line[i + 1];

      if (state === 'block-comment') {
        out += ch;
        if (ch === '*' && next === '/') {
          out += next;
          i++;
          state = 'code';
        }
        continue;
      }

      if (quote !== null) {
        out += ch;
        if (ch === quote) {
          // a doubled quote is an escaped quote
          if (next === quote) {
            out += next;
            i++;
          } else {
            quote = null;
          }
        }
        continue;
      }

      if (ch === '-' && next === '-') {
        out += line.slice(i);
        break;
      }
      if (ch === '/' && next === '*') {
        out += '/*';
        i++;
        state = 'block-comment';
        continue;
      }
      if (ch === "'" || ch === '"') {
        quote = ch;
        out += ch;
        continue;
      }
      if (ch === '[') {
        quote = ']';
        out += ch;
        continue;
      }
      out += ch === ';' ? '\n' : ch;
    }
    current.push(out);
  }
  batches.push(current.join('\n'));

  return batches.filter((b) => b.trim().length > 0);
}
