import { describe, expect, it } from 'vitest'
import { emptyState } from '../src/storage'
import { loadDraft, planInputs, type Draft } from '../src/features/planDraft'
import type { Transaction } from '../src/domain/types'

const today = '2026-11-24'
const ids = { plan: 'plan-1', snapshot: 'snapshot-1' }
const stamp = '2026-11-24T02:00:00Z'
const draft = (): Draft => ({
  ...loadDraft(emptyState(), today).draft,
  birth: '1996-11', city: '测试城市', housing: 'rent', lifestyle: '基本',
  desired: '8500', budgetMode: 'details', details: ['4000', '2000.04', '300', '', '100', '1200'],
  assets: '10000', cash: '6000', income: '160000', expense: '7000',
})

describe('方案草稿转为持久化输入', () => {
  it('选择明细时仅取六类合计，恢复保存的明细后切换总额也仅取总额', () => {
    const first = planInputs(emptyState(), draft(), today, ids, stamp)
    expect(first.plan.desiredMonthlyExpenseFen).toBe(760004)
    expect(first.plan.budgetDetailsFen).toEqual([400000, 200004, 30000, 0, 10000, 120000])
    const state = { ...emptyState(), currentPlan: first.plan, snapshots: first.snapshots }
    const restored = loadDraft(state, today).draft
    expect(restored.details).toEqual(['4000', '2000.04', '300', '0', '100', '1200'])
    const switched = planInputs(state, { ...restored, budgetMode: 'total', desired: '8500' }, today, ids, stamp)
    expect(switched.plan.desiredMonthlyExpenseFen).toBe(850000)
    expect(switched.plan.budgetDetailsFen).toBeUndefined()
  })

  it('首次保存把初次快照后的既有流水纳入预测起点，再保存方案时沿用确认余额', () => {
    const deposit: Transaction = { id: 'deposit', occurredOn: today, kind: 'income', status: 'settled', amountFen: 10000, category: '工资', note: '', createdAt: stamp, updatedAt: stamp }
    const state = { ...emptyState(), transactions: [deposit, { ...deposit, id: 'old', occurredOn: '2026-11-23' }] }
    const initial = planInputs(state, draft(), today, ids, stamp)
    expect(initial.snapshots[0].asOfDate).toBe('2026-11-23')
    expect(initial.assetsFen).toBe(1010000)
    const newDraft = { ...draft(), assets: '999999', cash: '100' }
    const next = planInputs({ ...state, snapshots: initial.snapshots }, newDraft, today, ids, stamp)
    expect(next.snapshots).toEqual(initial.snapshots)
    expect(next.assetsFen).toBe(1010000)
  })
})
