import { IdentifyResult } from 'sql-query-identifier/lib/defines'

// Comments that sit between two statements belong to the statement that follows
// them: a server only sees the text it is sent, and SQL Server keeps that text
// verbatim in sys.sql_modules, so a routine created with a leading comment would
// lose it. sql-query-identifier starts a statement at its first keyword and
// leaves the comments out, so they are re-attached here.
//
// Dialects that treat '#' as a line comment; everywhere else a '#' in the gap is
// part of the text and must not be swallowed.
const hashCommentDialects = ['mysql', 'maria', 'tidb']

function isLineCommentStart(gap: string, at: number, hashIsComment: boolean): boolean {
  const char = gap[at]
  if (char === '-' && gap[at + 1] === '-') {
    return true
  }
  return hashIsComment && char === '#'
}

function endOfLine(gap: string, at: number): number {
  const newline = gap.indexOf('\n', at)
  return newline === -1 ? gap.length : newline + 1
}

// A gap between two statements only carries text that belongs to the statement
// after it when it holds nothing but whitespace and comments. A linear scan
// keeps the editor path (called on every keystroke) predictable on long gaps.
function isBlankBetweenStatements(gap: string, hashIsComment: boolean): boolean {
  let index = 0
  while (index < gap.length) {
    if (/\s/.test(gap[index])) {
      index += 1
    } else if (isLineCommentStart(gap, index, hashIsComment)) {
      index = endOfLine(gap, index)
    } else if (gap[index] === '/' && gap[index + 1] === '*') {
      const close = gap.indexOf('*/', index + 2)
      if (close === -1) {
        return false
      }
      index = close + 2
    } else {
      return false
    }
  }
  return true
}

// Returns the statements with the comments that precede them included in their
// text, so that executing `text` sends the same comments a user wrote. Anything
// in the gap other than whitespace and comments (a stray ";" for example) means
// the text is not a plain comment run, and guessing where it belongs would be
// worse than dropping it.
export function withLeadingComments(
  queryText: string,
  statements: IdentifyResult[],
  dialect?: string
): IdentifyResult[] {
  const hashIsComment = hashCommentDialects.some((name) => (dialect ?? '').toLowerCase().includes(name))
  return statements.map((statement, index) => {
    const gapStart = index === 0 ? 0 : statements[index - 1].end + 1
    const gap = queryText.slice(gapStart, statement.start)
    if (!gap.trim() || !isBlankBetweenStatements(gap, hashIsComment)) {
      return statement
    }
    // `start` moves with the text so that
    // text === queryText.slice(start, end + 1) keeps holding, the shape
    // sql-query-identifier promises.
    const start = gapStart + (gap.length - gap.trimStart().length)
    return { ...statement, start, text: queryText.slice(start, statement.end + 1) }
  })
}
