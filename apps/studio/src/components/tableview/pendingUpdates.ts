import _ from 'lodash'

export interface PrimaryKeyValue {
  column: string
  value: any
}

interface PkCell {
  getField(): string
  getValue(): any
  getOldValue?(): any
}

interface PendingUpdate {
  cell: any
  column: string
  value: any
  oldValue: any
  primaryKeys: PrimaryKeyValue[]
}

/**
 * The primary key a row has in the database, before any of the user's
 * unsaved edits. A primary key cell the user has edited holds its new value,
 * so its database value is the pending update's `oldValue` (or, for the cell
 * being edited right now, Tabulator's old value).
 *
 * Every pending change for a row is keyed and filtered by this, so editing a
 * primary key (once or several times) doesn't change which row it refers to.
 */
export function originalPrimaryKeys(
  pkCells: PkCell[],
  pendingUpdates: PendingUpdate[],
  editedCell?: PkCell
): PrimaryKeyValue[] {
  return pkCells.map((pkCell) => {
    const pending = pendingUpdates.find((u) => u.cell === pkCell)
    let value: any
    if (pending) {
      value = pending.oldValue
    } else if (pkCell === editedCell && editedCell.getOldValue) {
      value = editedCell.getOldValue()
    } else {
      value = pkCell.getValue()
    }
    return { column: pkCell.getField(), value }
  })
}

/**
 * Orders pending updates so they can be applied one after another, and points
 * each one at the row as it will be when it runs.
 *
 * Pending updates all name their row by its original primary key. Updates to
 * other columns run first, while the row still has that key. Primary key
 * updates run last; each one after the first for a row (a composite key with
 * two columns changed) finds the row by the key the earlier ones gave it.
 */
export function orderPendingUpdates<T extends { column: string, value: any, primaryKeys: PrimaryKeyValue[] }>(
  updates: T[],
  isPrimaryKey: (column: string) => boolean
): T[] {
  const others = updates.filter((u) => !isPrimaryKey(u.column))
  const pkUpdates = updates.filter((u) => isPrimaryKey(u.column))

  const rowKeys: { original: PrimaryKeyValue[], current: PrimaryKeyValue[] }[] = []
  const chained = pkUpdates.map((update) => {
    let row = rowKeys.find((r) => _.isEqual(r.original, update.primaryKeys))
    if (!row) {
      row = { original: update.primaryKeys, current: update.primaryKeys }
      rowKeys.push(row)
    }
    const where = row.current
    row.current = where.map((k) => k.column === update.column ? { ...k, value: update.value } : k)
    return { ...update, primaryKeys: where }
  })

  return [...others, ...chained]
}
