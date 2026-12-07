export const maxGroceryText = 160
export const maxNoteText = 400

export type GroceryItem = { id: string; text: string; done: boolean; category?: GroceryCategory }
export type GrocerySnapshot = { revision: number; items: GroceryItem[] }
import type { GroceryCategory } from './grocery-catalog.js'
