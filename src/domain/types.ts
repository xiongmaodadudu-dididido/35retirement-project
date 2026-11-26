export type Page = 'dashboard' | 'plan' | 'records'
export type Mode = 'real' | 'demo'
export type YearMonth = string
export type LocalDate = string
export type HousingStatus = 'owned' | 'rent' | 'other'
export type LifestyleLabel = '基本' | '舒适' | '宽裕'
export interface Scenario { id: string; nominalAnnual: number }
export interface Plan {
  id: string
  baseYearMonth: YearMonth
  birthYearMonth: YearMonth
  targetAge: number
  city: string
  housingStatus: HousingStatus
  lifestyleLabel: LifestyleLabel
  currentMonthlyExpenseFen: number
  desiredMonthlyExpenseFen: number
  annualWorkIncomeAfterTaxFen: number
  recurringNonWorkMonthlyIncomeFen: number
  hasUnmodeledDebt: boolean
  horizonAge: number
  inflationAnnual: number
  nominalReturnScenarios: Scenario[]
  selectedScenarioId: string
  modelVersion: 1
  updatedAt: string
  budgetMode?: 'total' | 'details'
  budgetDetailsFen?: number[]
}
export interface Profile { birthYearMonth: YearMonth }
export interface BaselinePlan { plan: Plan; openingAssetsFen: number; asOfDate: LocalDate }
export interface AssetSnapshot {
  id: string; asOfDate: LocalDate; financialAssetsFen: number; liquidCashFen: number
  note: string; createdAt: string; updatedAt: string
}
export type Kind = 'income' | 'expense' | 'resale' | 'transfer'
export type Status = 'pending' | 'settled' | 'cancelled'
export interface Transaction {
  id: string; occurredOn: LocalDate; kind: Kind; category: string; amountFen: number
  status: Status; note: string; platform?: string; itemName?: string
  originalCostFen?: number | null; relatedResaleId?: string
  createdAt: string; updatedAt: string
}
export interface AppState {
  schemaVersion: 1
  profile: Profile | null
  currentPlan: Plan | null
  baselinePlan: BaselinePlan | null
  snapshots: AssetSnapshot[]
  transactions: Transaction[]
  completedDates: LocalDate[]
  settings: Record<string, never>
}
export interface PageProps {
  state: AppState
  today: LocalDate
  update: (fn: (s: AppState) => AppState) => boolean
  navigate: (page: Page) => void
}
export const defaultScenarios = (): Scenario[] => [0, 0.03, 0.05].map((nominalAnnual, i) => ({ id: 's' + i, nominalAnnual }))
