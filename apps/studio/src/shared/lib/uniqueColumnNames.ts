/**
 * Give every column a distinct name, for output keyed by name (JSON objects,
 * SQL inserts). A result can have several columns with one name
 * (`SELECT 1 num, 2 num`), and keying by the bare name keeps only the last.
 *
 * The first column keeps its name, later ones get `_2`, `_3`, ... A suffix
 * never repeats a name a real column already has, so `num, num, num_2`
 * becomes `num, num_3, num_2`. Names that are null or undefined are kept as
 * they are.
 */
export function uniqueColumnNames(names: string[]): string[]
export function uniqueColumnNames(names: (string | null | undefined)[]): (string | null | undefined)[]
export function uniqueColumnNames(names: (string | null | undefined)[]): (string | null | undefined)[] {
  const taken = new Set<string>(names.filter((n): n is string => n != null))
  const used = new Set<string>()
  // next suffix to try per name, so n duplicates don't each rescan from _2
  const nextSuffix = new Map<string, number>()

  return names.map((name) => {
    if (name == null) return name
    let unique: string = name
    if (used.has(unique)) {
      let i = nextSuffix.get(name) ?? 2
      while (used.has(`${name}_${i}`) || taken.has(`${name}_${i}`)) i++
      unique = `${name}_${i}`
      nextSuffix.set(name, i + 1)
    }
    used.add(unique)
    return unique
  })
}
