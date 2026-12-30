import { isFirebaseConfigured } from '../firebase/config'
import type { BossSettings } from '../lib/bosses'
import type { ManualPlan } from '../lib/manualTeams'
import type { CharacterInput } from '../lib/survey'
import { currentWeekId } from '../lib/week'
import type { Character, SurveyResponse } from '../types'
import * as local from './localStore'
import { notifyChange } from './notify'

type Unsubscribe = () => void

async function fb() {
  return import('./firebaseStore')
}

export async function purgePastWeeks(weekId: string): Promise<void> {
  if (!isFirebaseConfigured) return local.purgePastWeeks(weekId)
  return (await fb()).purgePastWeeks(weekId)
}

export function subscribeResponses(
  weekId: string,
  onData: (rows: SurveyResponse[]) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  if (!isFirebaseConfigured) return local.subscribeResponses(weekId, onData)
  let inner: Unsubscribe | null = null
  let cancelled = false
  void fb()
    .then((api) => {
      if (cancelled) return
      inner = api.subscribeResponses(weekId, onData, onError)
    })
    .catch((e) => onError?.(e instanceof Error ? e : new Error(String(e))))
  return () => {
    cancelled = true
    inner?.()
  }
}

export function subscribeCharacters(
  accountId: string,
  onData: (rows: Character[]) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  if (!isFirebaseConfigured) return local.subscribeCharacters(accountId, onData)
  let inner: Unsubscribe | null = null
  let cancelled = false
  void fb()
    .then((api) => {
      if (cancelled) return
      inner = api.subscribeCharacters(accountId, onData, onError)
    })
    .catch((e) => onError?.(e instanceof Error ? e : new Error(String(e))))
  return () => {
    cancelled = true
    inner?.()
  }
}

export async function saveAccount(accountId: string, lineName: string): Promise<void> {
  if (!isFirebaseConfigured) {
    local.saveAccount(accountId, lineName)
    return
  }
  await (await fb()).saveAccount(accountId, lineName)
}

export async function saveCharacter(accountId: string, input: CharacterInput): Promise<string> {
  if (!isFirebaseConfigured) return local.saveCharacter(accountId, input)
  const id = await (await fb()).saveCharacter(accountId, input)
  if (input.id) notifyChange()
  return id
}

export async function deleteCharacter(
  accountId: string,
  characterId: string,
): Promise<void> {
  if (!isFirebaseConfigured) {
    local.deleteCharacter(accountId, characterId)
    return
  }
  await (await fb()).deleteCharacter(accountId, characterId)
  notifyChange()
}

export async function saveResponse(
  weekId: string,
  response: Omit<SurveyResponse, 'updatedAt'>,
): Promise<void> {
  if (weekId < currentWeekId()) throw new Error('這一週已經結束，請重新整理頁面')
  if (!isFirebaseConfigured) {
    local.saveResponse(weekId, response)
    return
  }
  await (await fb()).saveResponse(weekId, response)
  notifyChange()
}

export async function deleteResponse(weekId: string, accountId: string): Promise<void> {
  if (weekId < currentWeekId()) throw new Error('這一週已經結束，請重新整理頁面')
  if (!isFirebaseConfigured) return local.deleteResponse(weekId, accountId)
  await (await fb()).deleteResponse(weekId, accountId)
  notifyChange()
}

export function subscribePlan(
  weekId: string,
  onData: (plan: ManualPlan | null) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  if (!isFirebaseConfigured) return local.subscribePlan(weekId, onData)
  let inner: Unsubscribe | null = null
  let cancelled = false
  void fb()
    .then((api) => {
      if (cancelled) return
      inner = api.subscribePlan(weekId, onData, onError)
    })
    .catch((e) => onError?.(e instanceof Error ? e : new Error(String(e))))
  return () => {
    cancelled = true
    inner?.()
  }
}

/** 傳入 null 會解除鎖定，恢復自動分團 */
export async function savePlan(weekId: string, plan: ManualPlan | null): Promise<void> {
  if (weekId < currentWeekId()) throw new Error('這一週已經結束，請重新整理頁面')
  if (!isFirebaseConfigured) return local.savePlan(weekId, plan)
  return (await fb()).savePlan(weekId, plan)
}

export function subscribeBossSettings(
  onData: (s: BossSettings) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  if (!isFirebaseConfigured) return local.subscribeBossSettings(onData)
  let inner: Unsubscribe | null = null
  let cancelled = false
  void fb()
    .then((api) => {
      if (cancelled) return
      inner = api.subscribeBossSettings(onData, onError)
    })
    .catch((e) => onError?.(e instanceof Error ? e : new Error(String(e))))
  return () => {
    cancelled = true
    inner?.()
  }
}

export async function saveBossSettings(s: BossSettings, updatedBy: string): Promise<void> {
  if (!isFirebaseConfigured) return local.saveBossSettings(s)
  return (await fb()).saveBossSettings(s, updatedBy)
}

export { isFirebaseConfigured }
