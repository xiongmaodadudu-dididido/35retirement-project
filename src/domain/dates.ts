export interface Clock { now: () => Date }
export const systemClock: Clock = {now: () => new Date()}
export function shanghaiToday(clock: Clock = systemClock): string {
  const parts = new Intl.DateTimeFormat('en-CA', {timeZone: 'Asia/Shanghai', year: 'numeric',month: '2-digit',day: '2-digit'}).formatToParts(clock.now())
  const get = (type: string) => parts.find(p => p.type === type)?.value
  return [get('year'), get('month'), get('day')].join('-')
}
export function monthIndex(ym: string): number { return Number(ym.slice(0,4)) * 12 + Number(ym.slice(5,7)) - 1 }
export function isMonth(s: unknown): s is string { return typeof s === 'string' && /^(?:18|19|20|21)\d{2}-(?:0[1-9]|1[0-2])$/.test(s) }
export function isDate(s: unknown): s is string {
  if (typeof s !== 'string' || s.length !== 10 || !isMonth(s.slice(0,7)) || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false
  const d = new Date(s + 'T12:00:00Z')
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0,10) === s
}
export function shiftDate(day: string, offset: number): string {
  const d = new Date(day + 'T12:00:00Z')
  d.setUTCDate(d.getUTCDate() + offset)
  return d.toISOString().slice(0,10)
}
export function yesterday(day: string):string { return shiftDate(day,-1) }
