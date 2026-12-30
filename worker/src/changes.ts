import { normalizePlan, planChanges, type ManualPlan } from '../../src/lib/manualTeams'
import { normalizeResponse, toMembers } from '../../src/lib/survey'
import { getWeekInfo } from '../../src/lib/week'

type FsValue = Record<string, any>

/** 把 Firestore REST 的格式轉成一般物件 */
export function decodeValue(v: FsValue): unknown {
  if ('stringValue' in v) return v.stringValue
  if ('integerValue' in v) return Number(v.integerValue)
  if ('doubleValue' in v) return Number(v.doubleValue)
  if ('booleanValue' in v) return v.booleanValue
  if ('arrayValue' in v) return (v.arrayValue.values ?? []).map(decodeValue)
  if ('mapValue' in v) return decodeFields(v.mapValue.fields)
  return null
}

export function decodeFields(fields: Record<string, FsValue> | undefined): Record<string, unknown> {
  return Object.fromEntries(Object.entries(fields ?? {}).map(([k, v]) => [k, decodeValue(v)]))
}

export function readPlan(week: Record<string, unknown> | null): ManualPlan | null {
  return week ? normalizePlan(week.manualPlan) : null
}

export interface Sent {
  lockedAt: number
  keys: string[]
}

/** 找出這個帳號在該週還沒通知過的變動 */
export function freshChanges(
  plan: ManualPlan,
  accountId: string,
  signup: Record<string, unknown> | null,
  sent: Sent | undefined,
): { lines: string[]; sent: Sent } {
  const mine = { ...plan, baseline: plan.baseline.filter((b) => b.accountId === accountId) }
  const members = signup ? toMembers(normalizeResponse(accountId, signup)) : []
  const changes = planChanges(mine, members).map((c) => ({
    key: `${c.id}|${c.text}`,
    line: `・${c.name} ${c.text}`,
  }))
  const before = new Set(sent && sent.lockedAt === plan.updatedAt ? sent.keys : [])
  return {
    lines: changes.filter((c) => !before.has(c.key)).map((c) => c.line),
    sent: { lockedAt: plan.updatedAt, keys: changes.map((c) => c.key) },
  }
}

export function weekMessage(weekId: string, lines: string[], liffId: string): string {
  return [
    `【OMIYAGE】${getWeekInfo(weekId).rangeText} 的分團已鎖定，有新的變動：`,
    ...lines,
    '',
    `https://liff.line.me/${liffId}?view=stats&week=${weekId}`,
  ].join('\n')
}
