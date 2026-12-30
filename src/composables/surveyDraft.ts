import type { SlotKey } from '../types'

export interface SurveyDraft {
  accountId: string
  weekId: string
  slots: SlotKey[]
  /** 參加的角色 ID → 是否使用突襲卷 */
  picks: Record<string, boolean>
  dirty: boolean
}

/** 填到一半去看統計時，暫存還沒送出的內容 */
let draft: SurveyDraft | null = null

export function keepDraft(value: SurveyDraft) {
  draft = value
}

export function peekDraft(): SurveyDraft | null {
  return draft
}

export function takeDraft(accountId: string, weekId: string): SurveyDraft | null {
  const value = draft
  draft = null
  return value && value.accountId === accountId && value.weekId === weekId ? value : null
}

export function dropDraft() {
  draft = null
}
