import type { AppState, AssetSnapshot, Transaction } from './types'

/** 金额为分，支出字段以正数表示，净变动带符号。 */
export interface CashFlow {
  incomeFen: number
  expenseFen: number
  ordinarySurplusFen: number
  resaleReceiptsFen: number
  netCashAdditionFen: number
}

export function isRealized(transaction: Transaction, today: string): boolean {
  return transaction.status === 'settled' && transaction.occurredOn <= today
}

/** 日终余额覆盖锚点当天。after 开区间、through 闭区间。 */
export function flow(
  transactions: readonly Transaction[], today: string, after = '', through = today,
): CashFlow {
  let incomeFen = 0
  let expenseFen = 0
  let resaleReceiptsFen = 0
  for (const row of transactions) {
    if (!isRealized(row, today) || row.occurredOn <= after || row.occurredOn > through) continue
    if (row.kind === 'expense') expenseFen += row.amountFen
    if (row.kind === 'income') incomeFen += row.amountFen
    if (row.kind === 'resale') resaleReceiptsFen += row.amountFen
  }
  const ordinarySurplusFen = incomeFen - expenseFen
  return { incomeFen, expenseFen, ordinarySurplusFen, resaleReceiptsFen, netCashAdditionFen: ordinarySurplusFen + resaleReceiptsFen }
}

export function balance(state: AppState, today: string) {
  let snapshot: AssetSnapshot | null = null
  for (const candidate of state.snapshots) {
    if (candidate.asOfDate < today && (!snapshot || candidate.asOfDate > snapshot.asOfDate)) snapshot = candidate
  }
  const estimatedFinancialAssetsFen = snapshot
    ? snapshot.financialAssetsFen + flow(state.transactions, today, snapshot.asOfDate).netCashAdditionFen
    : null
  return { snapshot, estimatedFinancialAssetsFen }
}

export function monthSummary(state: AppState, today: string, month = today.slice(0, 7)) {
  const [year, monthNumber] = month.split('-').map(Number)
  const length = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate()
  const elapsedDays = month === today.slice(0, 7) ? Number(today.slice(8)) : month < today.slice(0, 7) ? length : 0
  const dates = new Set(state.completedDates.filter(date => date.startsWith(month + '-') && date <= today))
  const totals = flow(state.transactions, today, month + '-00', month + '-31')
  let completedExpenseFen = 0
  for (const row of state.transactions) {
    if (row.kind === 'expense' && dates.has(row.occurredOn) && isRealized(row, today)) completedExpenseFen += row.amountFen
  }
  return {
    ...totals, elapsedDays, completedDays: dates.size,
    averageDailyExpenseFen: dates.size > 0 ? completedExpenseFen / dates.size : null,
  }
}

export interface Reconciliation {
  previous: AssetSnapshot
  current: AssetSnapshot
  actualAssetChangeFen: number
  knownNetFlowFen: number
  unattributedChangeFen: number
}

/** 扫描相邻快照各自覆盖的流水，每笔最多计入一次。 */
export function reconcile(state: AppState, today: string): Reconciliation[] {
  const snapshots = state.snapshots.filter(row => row.asOfDate < today).sort((a, b) => a.asOfDate.localeCompare(b.asOfDate))
  if (snapshots.length < 2) return []
  const transactions = state.transactions
    .filter(row => row.occurredOn > snapshots[0].asOfDate && isRealized(row, today))
    .sort((a, b) => a.occurredOn.localeCompare(b.occurredOn))
  const results: Reconciliation[] = []
  let nextRow = 0
  for (let i = 1; i < snapshots.length; i++) {
    const previous = snapshots[i - 1]
    const current = snapshots[i]
    const firstRow = nextRow
    while (nextRow < transactions.length && transactions[nextRow].occurredOn <= current.asOfDate) nextRow++
    const knownNetFlowFen = flow(transactions.slice(firstRow, nextRow), today).netCashAdditionFen
    const actualAssetChangeFen = current.financialAssetsFen - previous.financialAssetsFen
    results.push({ previous, current, actualAssetChangeFen, knownNetFlowFen, unattributedChangeFen: actualAssetChangeFen - knownNetFlowFen })
  }
  return results.reverse()
}

export function saleDifference(state: AppState, id: string, today: string): number | null {
  const sale = state.transactions.find(row => row.id === id && row.kind === 'resale')
  if (!sale || !isRealized(sale, today) || sale.originalCostFen == null) return null
  let difference = sale.amountFen - sale.originalCostFen
  for (const row of state.transactions) {
    if (row.kind === 'expense' && row.relatedResaleId === id && isRealized(row, today)) difference -= row.amountFen
  }
  return difference
}

export function removeTransaction(state: AppState, id: string, updatedAt: string): AppState {
  const transactions = state.transactions.filter(row => row.id !== id).map(row => {
    if (row.relatedResaleId !== id) return row
    const updated = { ...row, updatedAt }
    delete updated.relatedResaleId
    return updated
  })
  return { ...state, transactions }
}
