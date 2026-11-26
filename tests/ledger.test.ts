import { describe, expect, it } from 'vitest'
import { balance, flow, monthSummary, reconcile, removeTransaction, saleDifference } from '../src/domain/ledger'
import type { AssetSnapshot, Transaction } from '../src/domain/types'
import { emptyState } from '../src/storage'

const TODAY = '2024-03-05'
const stamp = '2024-03-05T00:00:00.000Z'

function row(id: string, kind: Transaction['kind'], yuan: number, extra: Partial<Transaction> = {}): Transaction {
  return { id, kind, amountFen: yuan * 100, occurredOn: TODAY, status: 'settled', category: '其他', note: '', createdAt: stamp, updatedAt: stamp, ...extra }
}
function snapshot(asOfDate: string, yuan: number): AssetSnapshot {
  return { id: asOfDate, asOfDate, financialAssetsFen: yuan * 100, liquidCashFen: 100, note: '', createdAt: stamp, updatedAt: stamp }
}

describe('闲置回款、费用和实际现金流', () => {
  const sale = row('sale', 'resale', 7900, { originalCostFen: 1000000 })
  const expense = row('lunch', 'expense', 200)
  const shipping = row('post', 'expense', 50, { relatedResaleId: sale.id })
  it('区分净到账、历史差额，已付关联邮费仅扣一次', () => {
    const state = { ...emptyState(), transactions: [expense, sale] }
    expect(flow(state.transactions, TODAY)).toMatchObject({ ordinarySurplusFen: -20000, resaleReceiptsFen: 790000, netCashAdditionFen: 770000 })
    expect(saleDifference(state, sale.id, TODAY)).toBe(-210000)
    state.transactions.push(shipping)
    expect(flow(state.transactions, TODAY).netCashAdditionFen).toBe(765000)
    expect(saleDifference(state, sale.id, TODAY)).toBe(-215000)
  })
  it('零成本、未知成本与多笔同日出售分别处理', () => {
    const second = row('second', 'resale', 2500, { originalCostFen: 200000 })
    const state = { ...emptyState(), transactions: [expense, sale, shipping, second] }
    expect(saleDifference(state, second.id, TODAY)).toBe(50000)
    expect(flow(state.transactions, TODAY).netCashAdditionFen).toBe(1015000)
    for (const [cost, difference] of [[0, 785000], [null, null]] as const) {
      const changed = { ...state, transactions: [{ ...sale, originalCostFen: cost }, shipping] }
      expect(saleDifference(changed, sale.id, TODAY)).toBe(difference)
      expect(flow(changed.transactions, TODAY).netCashAdditionFen).toBe(785000)
    }
  })
  it('排除未来、待结算、取消的收支和内部转账，已支付的费用仍保留', () => {
    const state = { ...emptyState(), transactions: [
      { ...sale, status: 'cancelled' as const }, shipping,
      row('future', 'resale', 99, { occurredOn: '2024-03-06' }),
      row('pending', 'income', 88, { status: 'pending' }), row('withdrawal', 'transfer', 7900),
    ] }
    expect(flow(state.transactions, TODAY).netCashAdditionFen).toBe(-5000)
    expect(saleDifference(state, sale.id, TODAY)).toBeNull()
    const deleted = removeTransaction(state, sale.id, stamp)
    expect(flow(deleted.transactions, TODAY).netCashAdditionFen).toBe(-5000)
    expect(deleted.transactions.find(t => t.id === shipping.id)?.relatedResaleId).toBeUndefined()
    expect(state.transactions[1].relatedResaleId).toBe(sale.id)
  })
})

describe('日终快照和记录完整度', () => {
  const jan = snapshot('2024-01-31', 110000)
  const feb = snapshot('2024-02-29', 129000)
  const state = { ...emptyState(), snapshots: [feb, jan], transactions: [
    row('salary', 'income', 20000, { occurredOn: '2024-02-01' }),
    row('feb-cost', 'expense', 5000, { occurredOn: '2024-02-02' }),
    row('asset-sale', 'resale', 3000, { occurredOn: '2024-02-29' }),
    row('mar-cost', 'expense', 200, { occurredOn: '2024-03-01' }),
  ] }
  it('用日终余额锚定，闰月月末流水不重复，变动保留未归因差额', () => {
    expect(reconcile(state, TODAY)[0]).toMatchObject({ knownNetFlowFen: 1800000, actualAssetChangeFen: 1900000, unattributedChangeFen: 100000 })
    expect(balance({ ...state, transactions: state.transactions.slice(0, 3) }, TODAY).estimatedFinancialAssetsFen).toBe(12900000)
    expect(balance(state, TODAY)).toEqual({ snapshot: feb, estimatedFinancialAssetsFen: 12880000 })
    expect(balance({ ...state, snapshots: [jan] }, TODAY).estimatedFinancialAssetsFen).toBe(12780000)
    const amended = { ...state, transactions: state.transactions.filter(t => t.id !== 'feb-cost') }
    expect(balance(amended, TODAY).estimatedFinancialAssetsFen).toBe(12880000)
    expect(reconcile(amended, TODAY)[0].unattributedChangeFen).toBe(-400000)
  })
  it('已完成且无消费计一天，未标记日期仅进入月总额，当前月只计至今天', () => {
    const data = { ...state, transactions: [...state.transactions, row('untracked', 'expense', 100)], completedDates: ['2024-03-01', '2024-03-02'] }
    expect(monthSummary(data, TODAY)).toMatchObject({ expenseFen: 30000, elapsedDays: 5, completedDays: 2, averageDailyExpenseFen: 10000 })
    expect(monthSummary(data, TODAY, '2024-02')).toMatchObject({ elapsedDays: 29, completedDays: 0, averageDailyExpenseFen: null })
    expect(monthSummary(data, TODAY, '2024-04').elapsedDays).toBe(0)
  })
})
