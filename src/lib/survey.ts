import type { Character, Member, SlotKey, SurveyResponse, Entry } from '../types'
import { activeBosses, normalizeBosses, type BossId } from './bosses'
import { characterLabel } from './display'

export interface CharacterInput {
  id?: string
  job: Character['job']
  level: number
  bosses: BossId[]
}

export function normalizeResponse(accountId: string, data: Record<string, unknown>): SurveyResponse {
  const raw = Array.isArray(data.entries) ? (data.entries as Record<string, unknown>[]) : []
  return {
    accountId,
    lineName: String(data.lineName ?? ''),
    availability: Array.isArray(data.availability) ? (data.availability as SlotKey[]) : [],
    entries: raw
      .filter((e) => e && typeof e.characterId === 'string')
      .map((e) => ({
        characterId: String(e.characterId),
        job: String(e.job ?? ''),
        level: Number(e.level ?? 0),
        bosses: normalizeBosses(e.bosses),
        raidTicket: e.raidTicket === true,
      })),
    updatedAt: Number(data.updatedAt ?? 0),
  }
}

export function toEntry(c: Character, raidTicket: boolean): Entry {
  return { characterId: c.id, job: c.job, level: c.level, bosses: [...c.bosses], raidTicket }
}

/** 展開成每個角色一筆，共用帳號的空檔 */
export function toMembers(r: SurveyResponse): Member[] {
  if (!r.availability.length) return []
  return r.entries.map((e) => ({
    id: e.characterId,
    nickname: characterLabel(r.lineName, e.level, e.job),
    accountId: r.accountId,
    lineName: r.lineName,
    job: e.job,
    level: e.level,
    availability: r.availability,
    bosses: e.bosses,
    raidTicket: e.raidTicket,
    updatedAt: r.updatedAt,
  }))
}

/** 每個帳號只留一筆，用帳號名稱顯示 */
export function perAccount(members: Member[]): Member[] {
  const map = new Map<string, Member>()
  for (const m of members) {
    const id = m.accountId || m.id
    if (!map.has(id)) map.set(id, { ...m, id, nickname: m.lineName || m.nickname })
  }
  return [...map.values()]
}

/** 套用管理員設定，拿掉已關閉的王 */
export function activeMember(m: Member): Member {
  const bosses = activeBosses(m.bosses)
  return bosses.length === m.bosses.length ? m : { ...m, bosses, storedBosses: m.bosses }
}

export function storedBosses(m: Member): BossId[] {
  return m.storedBosses ?? m.bosses
}
