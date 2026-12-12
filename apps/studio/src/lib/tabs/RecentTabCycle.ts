interface CycleTab {
  id?: number
  lastActive?: Date | null
}

export interface LastActiveEntry<T> {
  tab: T
  lastActive: Date | null
}

const usedAt = (tab: CycleTab) => tab.lastActive ? new Date(tab.lastActive).getTime() : 0

/**
 * One walk through the tabs, most recently used first, lasting as long as the
 * modifier key is held. The order is fixed when the walk starts: activating a
 * tab updates its `lastActive`, which would otherwise reorder the list under
 * the user.
 */
export class RecentTabCycle<T extends CycleTab> {
  private readonly order: T[]
  private readonly original: Map<T, Date | null>
  private readonly visited = new Set<T>()
  private position = 0

  constructor(tabs: T[], active: T) {
    const others = tabs.filter((tab) => tab.id !== active.id)
    this.order = [active, ...others.sort((a, b) => usedAt(b) - usedAt(a))]
    this.original = new Map(this.order.map((tab) => [tab, tab.lastActive ?? null]))
  }

  /** False once tabs were opened or closed since the walk started */
  covers(tabs: T[]): boolean {
    return tabs.length === this.order.length &&
      this.order.every((tab) => tabs.some((other) => other.id === tab.id))
  }

  /** 1 moves to a less recently used tab, -1 goes back. Both wrap around. */
  step(direction: 1 | -1): T {
    const length = this.order.length
    this.position = (this.position + direction + length) % length
    const tab = this.order[this.position]
    this.visited.add(tab)
    return tab
  }

  /** Tabs only passed through on the way to `selected`, with their earlier timestamps */
  passedThrough(selected?: T): LastActiveEntry<T>[] {
    return Array.from(this.visited)
      .filter((tab) => tab.id !== selected?.id)
      .map((tab) => ({ tab, lastActive: this.original.get(tab) }))
  }
}
