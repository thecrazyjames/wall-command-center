export const billKinds = ['Bill', 'Renewal'] as const
export type Bill = { id: string; title: string; kind: typeof billKinds[number]; due: string; amount: number; paid: boolean }
export type Bills = { revision: number; budget: number; items: Bill[] }
export type BillChange = { revision: number } & (
  { action: 'budget'; budget: number } | { action: 'save'; item: Bill } |
  { action: 'paid'; id: string; paid: boolean } | { action: 'delete'; id: string }
)
