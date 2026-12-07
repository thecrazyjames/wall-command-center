import { groceryCategories, groceryCategory } from './grocery-catalog.js'
import type { GroceryCategory } from './grocery-catalog.js'
import type { GroceryItem } from './grocery-types.js'

export const groceryMessageHeading = 'Family Board grocery list'

export function groupGroceries(items: readonly GroceryItem[]) {
  const groups = new Map<GroceryCategory, GroceryItem[]>()
  for (const item of items) {
    const category = item.category ?? groceryCategory(item.text)
    const group = groups.get(category) ?? []
    group.push(item)
    groups.set(category, group)
  }
  return groceryCategories.flatMap(category => {
    const items = groups.get(category)
    return items ? [{ category, items }] : []
  })
}

export function groceryListMessage(items: readonly GroceryItem[], includeChecked: boolean) {
  const groups = groupGroceries(includeChecked ? items : items.filter(item => !item.done))
  if (!groups.length) return ''
  const sections = groups.map(({ category, items }) => [
    category,
    ...items.map(item => (item.done ? '- [x] ' : '- ') + item.text.replace(/\s+/g, ' ').trim()),
  ].join('\n'))
  return [groceryMessageHeading, ...sections].join('\n\n')
}
