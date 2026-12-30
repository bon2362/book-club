import { byCatalogOrder, byPublication, pinMatchingNew, shuffleIds } from './catalog-order'

const old = { id: 'a', isNew: false, sortOrder: 1, publishedAt: '2025-01-01', createdAt: '2024-01-01' }
const recent = { ...old, id: 'b', sortOrder: 2, publishedAt: '2026-01-01', readingStatus: 'reading' }

it('pins new books by date regardless of saved positions and keeps the rest in manual order', () => {
  const olderNew = { ...old, id: 'c', isNew: true }
  const latestNew = { ...recent, id: 'd', isNew: true }
  expect([recent, olderNew, old, latestNew].sort(byCatalogOrder)).toEqual([latestNew, olderNew, old, recent])
})

it('restores publication order, using creation time then id for legacy rows', () => {
  const legacy = { ...old, publishedAt: null, createdAt: recent.publishedAt }
  expect([recent, old, legacy].sort(byPublication)).toEqual([legacy, recent, old])
})

it('changes the leader without dropping or duplicating books', () => {
  expect(shuffleIds([])).toEqual([])
  expect(shuffleIds(['a'])).toEqual(['a'])
  expect(shuffleIds(['a', 'b'])).toEqual(['b', 'a'])
  expect(shuffleIds(['a', 'b', 'c'], () => 0)).toEqual(['b', 'a', 'c'])
  expect(shuffleIds(['a', 'b', 'c'], () => 0.99)).toEqual(['c', 'a', 'b'])
})

it('pins only matching new books in catalog order and leaves ordinary matches ranked', () => {
  const fresh = { ...recent, id: 'c', isNew: true }
  const other = { ...old, id: 'd', isNew: true }
  expect(pinMatchingNew([fresh, other, { ...fresh, id: 'e' }, old, recent], [recent, other, old, fresh]))
    .toEqual([fresh, other, recent, old])
})
