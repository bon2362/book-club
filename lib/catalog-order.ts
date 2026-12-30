interface CatalogEntry {
  id: string
  isNew: boolean
  sortOrder: number
  publishedAt: Date | string | null
  createdAt: Date | string
}

export function byPublication(a: CatalogEntry, b: CatalogEntry) {
  return new Date(b.publishedAt ?? b.createdAt).getTime() - new Date(a.publishedAt ?? a.createdAt).getTime()
    || a.id.localeCompare(b.id, 'en')
}

export function byCatalogOrder(a: CatalogEntry, b: CatalogEntry) {
  if (a.isNew !== b.isNew) return a.isNew ? -1 : 1
  if (!a.isNew && a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder
  return byPublication(a, b)
}

// Fisher–Yates, excluding the previous leader on the first draw.
export function shuffleIds(ids: string[], random = Math.random) {
  const next = [...ids]
  for (let i = 0; i < next.length - 1; i++) {
    const start = i === 0 ? 1 : i
    const j = start + Math.floor(random() * (next.length - start))
    ;[next[i], next[j]] = [next[j], next[i]]
  }
  return next
}

// Search ranks by relevance. Recover publication order for matching new books only.
export function pinMatchingNew<T extends { id: string; isNew: boolean }>(catalog: T[], matches: T[]) {
  const ids = new Set(matches.map(book => book.id))
  return [...catalog.filter(book => book.isNew && ids.has(book.id)), ...matches.filter(book => !book.isNew)]
}
