import { IConnection } from "@/common/interfaces/IConnection";
import { TransportFavoriteQuery } from "@/common/transport";
import { TableOrView } from "@/lib/db/models";
import { ColumnSearchResult } from "@/lib/db/columnSearch";
import { escapeHtml } from "@/shared/lib/tabulator";
import uFuzzy from "@leeoniya/ufuzzy";
import { Module } from "vuex";
import { State as RootState } from '../index'

export interface IndexItem {
  title: string
  item: TransportFavoriteQuery | TableOrView | IConnection | ColumnSearchResult | string
  type: 'query' | 'table' | 'connection' | 'database' | 'column'
  id: string
}

export interface SearchResult extends IndexItem {
  highlight: string
}

const uf = new uFuzzy({
  // uFuzzy's documented unicode set: the default classes are a-z only,
  // so names like "preço" or "名前" would not match or highlight whole.
  unicode: true,
  interSplit: "[^\\p{L}\\d']+",
  intraSplit: "\\p{Ll}\\p{Lu}",
  intraBound: "\\p{L}\\d|\\d\\p{L}|\\p{Ll}\\p{Lu}",
  intraChars: "[\\p{L}\\d']",
  intraContr: "'\\p{L}{1,2}\\b",
  intraMode: 0,
  intraIns: Infinity,
});

const LETTER_OR_NUMBER = /^[\p{L}\p{N}]$/u;

function buildSearchTarget(value: string) {
  const positions: number[] = [];
  const normalized = Array.from(value).reduce((result, char, index) => {
    if (LETTER_OR_NUMBER.test(char)) {
      positions.push(index);
      return result + char.toLowerCase();
    }

    return result;
  }, "");

  return { normalized, positions };
}

function mapHighlightRanges(ranges: number[], positions: number[]) {
  const mapped: number[] = [];

  for (let i = 0; i < ranges.length; i += 2) {
    const start = ranges[i];
    const end = ranges[i + 1];

    if (start == null || end == null || start >= end) {
      continue;
    }

    const mappedStart = positions[start];
    const mappedEnd = positions[end - 1];

    if (mappedStart == null || mappedEnd == null) {
      continue;
    }

    mapped.push(mappedStart, mappedEnd + 1);
  }

  return mapped;
}

export interface PreparedEntry {
  item: IndexItem
  normalized: string
  positions: number[]
}

/** Items with their search text normalized once, so a search doesn't redo it per keystroke. */
export interface PreparedIndex {
  entries: PreparedEntry[]
  haystack: string[]
}

export function prepareIndex(items: IndexItem[]): PreparedIndex {
  const entries = items.map((item) => ({ item, ...buildSearchTarget(item.title) }));
  return { entries, haystack: entries.map((entry) => entry.normalized) };
}

/** Column items, searchable by column name only. */
export function columnIndexItems(rows: ColumnSearchResult[]): IndexItem[] {
  const seen = new Set<string>();
  const items: IndexItem[] = [];
  for (const row of rows) {
    const id = `column-${JSON.stringify([row.schemaName, row.tableName, row.columnName])}`;
    if (seen.has(id)) continue;
    seen.add(id);
    items.push({ item: row, type: 'column', title: row.columnName, id });
  }
  return items;
}

export function searchItems(
  items: IndexItem[],
  searchTerm: string,
  limit = 20
): SearchResult[] {
  return searchPrepared(prepareIndex(items), searchTerm, limit);
}

export function searchPrepared(
  index: PreparedIndex,
  searchTerm: string,
  limit = 20
): SearchResult[] {
  const searchableItems = index.entries;
  const normalizedSearchTerm = buildSearchTarget(searchTerm).normalized;

  if (!normalizedSearchTerm) {
    return [];
  }

  const [idxs, info, order] = uf.search(
    index.haystack,
    normalizedSearchTerm,
    0,
    Infinity
  );

  if (!idxs || !info || !order) {
    return [];
  }

  const results: SearchResult[] = [];

  for (let i = 0; i < order.length && results.length < limit; i++) {
    const infoIdx = order[i];
    const itemIdx = idxs[infoIdx];
    const entry = searchableItems[itemIdx];

    const highlight = uFuzzy.highlight(
      entry.item.title,
      mapHighlightRanges(info.ranges[infoIdx], entry.positions),
      (part, matched) =>
        matched ? `<strong>${escapeHtml(part) ?? ""}</strong>` : escapeHtml(part) ?? ""
    );

    results.push({
      ...entry.item,
      highlight,
    });
  }

  return results;
}

interface State {
  searching: boolean
}

export const SearchModule: Module<State, RootState> = {
  namespaced: true,
  state: {
    searching: false,
  },
  mutations: {
    searching(state, searching: boolean) {
      state.searching = searching;
    },
  },
  actions: {
    async search(context, q: string) {
      if (!q) {
        return;
      }
      context.commit('searching', true);
      try {
        await Promise.all([
          context.dispatch('data/connections/search', q, { root: true }),
          context.dispatch('data/queries/search', q, { root: true }),
        ]);
      } finally {
        context.commit('searching', false);
      }
    },
  },
  getters: {
    database(_state, _getters, root: RootState): IndexItem[] {
      const tables: IndexItem[] = root.tables.map((t) => {
        const title = t.schema ? `${t.schema}.${t.name}` : t.name
        return { item: t, type: 'table', title, id: title }
      })
      const queryFolders = root['data/queryFolders']['items']
      const favorites: IndexItem[] = root['data/queries']['items'].map((f) => {
        const folder = queryFolders.find((folder) => folder.id === f.queryFolderId)
        const title = folder ? `${folder.name} > ${f.title}` : f.title
        return { item: f, type: 'query', title: title, id: `query-${f.id}` }
      })
      const connectionFolders = root['data/connectionFolders']['items']
      const connections: IndexItem[] = root['data/connections']['items'].map((f) => {
        const folder = connectionFolders.find((folder) => folder.id === f.connectionFolderId)
        const title = folder ? `${folder.name} > ${f.name}` : f.name
        return { item: f, type: 'connection', title: `connection: ${title}`, id: `connection-${f.id}`}
      })
      const databases: IndexItem[] = root.databaseList.filter(f => f !== root.database).map((f) => {
        return { item: f, type: 'database', title: `database: ${f}`, id: `database-${f}`}
      })
      return [...tables, ...favorites, ...connections, ...databases]
    },
  },
}
