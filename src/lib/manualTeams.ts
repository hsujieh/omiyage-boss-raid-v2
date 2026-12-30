import type { Member, SlotKey } from '../types'
import type { Assignment, Team } from './assign'
import { bossLabel, bossMaxSize, bossRank, isBossEnabled, isBossId, normalizeBosses, type BossId } from './bosses'
import { storedBosses } from './survey'
import { allSlots, formatSlot, normalizeSlot } from './slots'

export interface Seat {
  id: string
  extra: boolean
}

export interface ManualTeam {
  boss: BossId
  slot: SlotKey
  seats: Seat[]
}

/** 管理員手動調整後鎖定的分團 */
/** 鎖定當下每個角色的狀態，用來比對之後的變動 */
export interface Baseline {
  id: string
  accountId: string
  name: string
  bosses: BossId[]
  raidTicket: boolean
  /** 鎖定時有空的已排時段 */
  free: SlotKey[]
  /** 空檔的摘要，用來判斷有沒有改過 */
  slotsHash: string
}

export interface ManualPlan {
  teams: ManualTeam[]
  baseline: Baseline[]
  updatedAt: number
  updatedBy: string
}

const SLOT_INDEX = new Map(allSlots().map((s, i) => [s, i]))

export function normalizePlan(raw: unknown): ManualPlan | null {
  if (!raw || typeof raw !== 'object') return null
  const data = raw as Record<string, unknown>
  if (!Array.isArray(data.teams)) return null
  const teams: ManualTeam[] = []
  for (const t of data.teams as Record<string, unknown>[]) {
    const boss = String(t?.boss ?? '')
    const slot = normalizeSlot(String(t?.slot ?? ''))
    if (!isBossId(boss) || !SLOT_INDEX.has(slot)) continue
    const seats = (Array.isArray(t.seats) ? (t.seats as Record<string, unknown>[]) : [])
      .filter((s) => typeof s?.id === 'string')
      .map((s) => ({ id: String(s.id), extra: s.extra === true }))
    teams.push({ boss, slot, seats })
  }
  const baseline = (Array.isArray(data.baseline) ? (data.baseline as Record<string, unknown>[]) : []).map(
    (b): Baseline => ({
      id: String(b.id ?? ''),
      accountId: String(b.accountId ?? ''),
      name: String(b.name ?? ''),
      bosses: normalizeBosses(b.bosses),
      raidTicket: b.raidTicket === true,
      free: Array.isArray(b.free) ? (b.free as SlotKey[]) : [],
      slotsHash: String(b.slotsHash ?? ''),
    }),
  )
  return { teams, baseline, updatedAt: Number(data.updatedAt ?? 0), updatedBy: String(data.updatedBy ?? '') }
}

export const seatLimit = (m: Member) => (m.raidTicket ? 2 : 1)

export function seatCount(teams: ManualTeam[], id: string): number {
  return teams.filter((t) => t.seats.some((s) => s.id === id)).length
}

/** 去掉已刪除的角色與超出名額的位置，並重新標記哪一團算突襲卷。
 * 人數上限由編輯畫面把關，這裡不裁人，避免調低上限後已鎖定的成員被移出 */
export function cleanTeams(teams: ManualTeam[], members: Member[]): ManualTeam[] {
  const byId = new Map(members.map((m) => [m.id, m]))
  const out = teams.map((t) => ({ ...t, seats: [] as Seat[] }))
  const used = new Map<string, number>()
  // 先保留原本的第一團
  for (const pass of [false, true]) {
    teams.forEach((t, i) => {
      for (const s of t.seats) {
        if (s.extra !== pass) continue
        const m = byId.get(s.id)
        if (!m || out[i].seats.some((x) => x.id === s.id)) continue
        const n = used.get(s.id) ?? 0
        if (n >= seatLimit(m)) continue
        used.set(s.id, n + 1)
        out[i].seats.push({ id: s.id, extra: n > 0 })
      }
    })
  }
  return out
}

export function sortTeams(teams: ManualTeam[]): ManualTeam[] {
  return [...teams].sort((a, b) => SLOT_INDEX.get(a.slot)! - SLOT_INDEX.get(b.slot)!)
}

/** 已關閉的王仍沿用原本的志願順位 */
export function teamRank(m: Member, boss: BossId): number | null {
  return bossRank(isBossEnabled(boss) ? m.bosses : storedBosses(m), boss)
}

/** 已鎖定的團和目前的王設定不合的地方 */
export function settingIssue(t: ManualTeam): string {
  if (!isBossEnabled(t.boss)) return `${bossLabel(t.boss)}已關閉`
  const max = bossMaxSize(t.boss)
  return t.seats.length > max ? `超過上限 ${max} 人` : ''
}

export function toManual(result: Assignment): ManualTeam[] {
  return result.teams.map((t) => ({
    boss: t.boss,
    slot: t.slot,
    seats: t.members.map((x) => ({ id: x.member.id, extra: x.extra })),
  }))
}

export function fromManual(teams: ManualTeam[], members: Member[]): Assignment {
  const byId = new Map(members.map((m) => [m.id, m]))
  const clean = sortTeams(cleanTeams(teams, members)).filter((t) => t.seats.length)
  return {
    teams: clean.map(
      (t): Team => ({
        boss: t.boss,
        slot: t.slot,
        maxSize: bossMaxSize(t.boss),
        members: t.seats
          .map((s) => {
            const member = byId.get(s.id)!
            return { member, rank: teamRank(member, t.boss) ?? 0, extra: s.extra }
          })
          .sort(
            (a, b) =>
              (a.rank || 99) - (b.rank || 99) ||
              a.member.nickname.localeCompare(b.member.nickname, 'zh-Hant'),
          ),
      }),
    ),
    unassigned: members
      .filter((m) => !seatCount(clean, m.id))
      .map((member) => ({ member, reason: '等待管理員安排' })),
    unusedExtra: members.filter((m) => m.raidTicket && seatCount(clean, m.id) === 1),
  }
}

const cell = (slot: string) => normalizeSlot(slot).split(':')[0]

/** 選整點的人也能參加同一小時半點開打的團 */
export function isFree(m: Member, slot: string): boolean {
  const target = normalizeSlot(slot)
  return m.availability.some((raw) => {
    const s = normalizeSlot(raw)
    return s === target || (target.endsWith(':30') && s === `${cell(target)}:00`)
  })
}

/** 只提醒、不阻擋的衝突 */
export function conflicts(
  m: Member,
  team: ManualTeam,
  teams: ManualTeam[],
  members: Member[],
): string[] {
  const out: string[] = []
  if (!isFree(m, team.slot)) out.push('這時段沒空')
  if (!teamRank(m, team.boss)) out.push('沒選這隻王')
  const acc = m.accountId || m.id
  for (const t of teams) {
    if (cell(t.slot) !== cell(team.slot)) continue
    for (const s of t.seats) {
      if (s.id === m.id) {
        if (t !== team && !out.includes('和另一團撞時段')) out.push('和另一團撞時段')
        continue
      }
      const o = members.find((x) => x.id === s.id)
      if (o && (o.accountId || o.id) === acc && !out.includes('同帳號撞時段')) out.push('同帳號撞時段')
    }
  }
  return out
}

function hashSlots(slots: SlotKey[]): string {
  let h = 5381
  for (const ch of slots.map(normalizeSlot).sort().join()) h = ((h * 33) ^ ch.charCodeAt(0)) >>> 0
  return `${slots.length}-${h.toString(36)}`
}

const teamsOf = (teams: ManualTeam[], id: string) => teams.filter((t) => t.seats.some((s) => s.id === id))

export function makeBaseline(teams: ManualTeam[], members: Member[]): Baseline[] {
  return members.map((m) => ({
    id: m.id,
    accountId: m.accountId,
    name: m.nickname,
    bosses: [...storedBosses(m)],
    raidTicket: m.raidTicket,
    free: [...new Set(teamsOf(teams, m.id).filter((t) => isFree(m, t.slot)).map((t) => t.slot))],
    slotsHash: hashSlots(m.availability),
  }))
}

export interface PlanChange {
  id: string
  accountId: string
  name: string
  /** 影響到的團；沒有則是整個角色 */
  team?: ManualTeam
  tag: string
  text: string
}

/** 鎖定後會影響分團的變動 */
export function planChanges(plan: ManualPlan, members: Member[]): PlanChange[] {
  const before = new Map(plan.baseline.map((b) => [b.id, b]))
  const now = new Map(members.map((m) => [m.id, m]))
  const out: PlanChange[] = []
  const label = (t: ManualTeam) => `${formatSlot(t.slot)} ${bossLabel(t.boss)}`

  for (const b of plan.baseline) {
    if (now.has(b.id)) continue
    const left = teamsOf(plan.teams, b.id)
    out.push({
      id: b.id,
      accountId: b.accountId,
      name: b.name,
      tag: '不參加',
      text: left.length ? `這週不參加了，原本在 ${left.map(label).join('、')}` : '這週不參加了',
    })
  }

  for (const m of members) {
    const add = (tag: string, text: string, team?: ManualTeam) =>
      out.push({ id: m.id, accountId: m.accountId, name: m.nickname, tag, text, team })
    const b = before.get(m.id)
    if (!b) {
      add('新加入', '新加入這一週，等待安排')
      continue
    }
    const mine = teamsOf(plan.teams, m.id)
    let timeHit = false
    for (const t of mine) {
      if (b.free.includes(t.slot) && !isFree(m, t.slot)) {
        timeHit = true
        add('已改時間', `改了時間，${label(t)} 沒空了`, t)
      }
      if (b.bosses.includes(t.boss) && !storedBosses(m).includes(t.boss)) {
        add('已改志願', `取消了${bossLabel(t.boss)}，但還排在 ${label(t)}`, t)
      }
    }
    // 突襲卷只是備用，有用到才需要提醒
    if (b.raidTicket && !m.raidTicket && mine.length > 1) add('取消突襲卷', '取消使用突襲卷，第二團的位置已移除')
    if (!mine.length && !timeHit && hashSlots(m.availability) !== b.slotsHash) {
      add('已改時間', '改了空檔，目前還沒排入')
    }
  }
  return out
}
