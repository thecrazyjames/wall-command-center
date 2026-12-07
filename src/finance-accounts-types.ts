export const accountKinds = ['Cash', 'Investment', 'Retirement', 'Education', 'Credit card', 'Loan', 'Other asset'] as const
export type AccountKind = typeof accountKinds[number]
export const isDebt = (kind: AccountKind) => kind === 'Loan' || kind === 'Credit card'

export type FinanceAccount = {
  id: string
  institution: string
  name: string
  kind: AccountKind
  balance: number | null
  date: string | null
  connection?: string
  version: number
}

export type AccountLedger = {
  accounts: FinanceAccount[]
  connections: { id: string; institution: string; sandbox: boolean; manageable: boolean }[]
  connector: boolean
  pending: boolean
}
