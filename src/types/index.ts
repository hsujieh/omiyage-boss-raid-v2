import type { BossId } from '../lib/bosses'
import type { JobName } from '../lib/jobs'

export type DayKey = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun'

/** 空檔時段鍵，例如 "tue-21:00" / "tue-21:30" */
export type SlotKey = string

export type SlotMinute = 0 | 30

export interface WeekInfo {
  id: string
  startLabel: string
  endLabel: string
  rangeText: string
  dayLabels: { key: DayKey; label: string; dateLabel: string }[]
}

export interface Account {
  id: string
  lineName: string
  updatedAt: number
}

export interface Character {
  id: string
  accountId: string
  job: JobName
  level: number
  /** 依志願排序，第一項為第一志願 */
  bosses: BossId[]
  createdAt: number
  updatedAt: number
}

/** 本週問卷。nickname 給時間表顯示用。 */
export interface Member {
  id: string
  nickname: string
  accountId: string
  lineName: string
  job: string
  level: number
  availability: SlotKey[]
  /** 依志願排序，第一項為第一志願 */
  bosses: BossId[]
  /** 含已關閉的王的完整志願，只在有王被關閉時存在 */
  storedBosses?: BossId[]
  /** 可用突襲卷多打一團，自動分團只在有人落單時拿來補位 */
  raidTicket: boolean
  updatedAt: number
}

/** 該週參加的角色；職業、等級、志願從角色同步過來 */
export interface Entry {
  characterId: string
  job: string
  level: number
  bosses: BossId[]
  raidTicket: boolean
}

/** 一個帳號每週一份 */
export interface SurveyResponse {
  accountId: string
  lineName: string
  availability: SlotKey[]
  entries: Entry[]
  updatedAt: number
}
