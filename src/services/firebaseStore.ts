import {
  collection,
  doc,
  getDocs,
  getDoc,
  onSnapshot,
  setDoc,
  deleteDoc,
  deleteField,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore'
import { getDb } from '../firebase/config'
import { GUILD_ID } from '../lib/guild'
import { currentWeekId } from '../lib/week'
import { normalizeBossSettings, normalizeBosses, type BossSettings } from '../lib/bosses'
import { normalizePlan, type ManualPlan } from '../lib/manualTeams'
import { isJobName } from '../lib/jobs'
import { normalizeResponse, type CharacterInput } from '../lib/survey'
import type { Character, Entry, SurveyResponse } from '../types'

async function guildDoc(...parts: string[]) {
  return doc(await getDb(), 'guilds', GUILD_ID, ...parts)
}

async function weeksCol() {
  return collection(await getDb(), 'guilds', GUILD_ID, 'weeks')
}

async function responsesCol(weekId: string) {
  return collection(await getDb(), 'guilds', GUILD_ID, 'weeks', weekId, 'signups')
}

async function charactersCol(accountId: string) {
  return collection(
    await getDb(),
    'guilds',
    GUILD_ID,
    'accounts',
    accountId,
    'characters',
  )
}

async function deleteWeekRecursive(weekId: string): Promise<void> {
  const db = await getDb()
  const snap = await getDocs(await responsesCol(weekId))
  if (snap.docs.length) {
    const batch = writeBatch(db)
    snap.docs.forEach((d) => batch.delete(d.ref))
    await batch.commit()
  }
  await deleteDoc(await guildDoc('weeks', weekId))
}

function toCharacter(
  id: string,
  accountId: string,
  data: Record<string, unknown>,
): Character | null {
  const job = String(data.job ?? '')
  if (!isJobName(job)) return null
  return {
    id,
    accountId,
    job,
    level: Number(data.level ?? 0),
    bosses: normalizeBosses(data.bosses),
    createdAt: Number(data.createdAt ?? 0),
    updatedAt: Number(data.updatedAt ?? 0),
  }
}

async function storedWeekIds(): Promise<string[]> {
  const all = await getDocs(await weeksCol())
  return all.docs.map((d) => d.id)
}

/** 只清掉已結束的週，保留預先填好的未來週 */
export async function purgePastWeeks(weekId = currentWeekId()): Promise<void> {
  const ids = await storedWeekIds()
  await Promise.all(ids.filter((id) => id < weekId).map((id) => deleteWeekRecursive(id)))
}

async function accountResponses(accountId: string) {
  const ids = await storedWeekIds()
  const snaps = await Promise.all(ids.map(async (id) => getDoc(doc(await responsesCol(id), accountId))))
  return snaps
    .filter((s) => s.exists())
    .map((s) => ({ ref: s.ref, data: normalizeResponse(accountId, s.data() as Record<string, unknown>) }))
}

export function subscribeResponses(
  weekId: string,
  onData: (rows: SurveyResponse[]) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  let cancelled = false
  let unsub: Unsubscribe | null = null

  void (async () => {
    try {
      const col = await responsesCol(weekId)
      if (cancelled) return
      unsub = onSnapshot(
        col,
        (snap) => {
          onData(
            snap.docs
              .map((d) => normalizeResponse(d.id, d.data() as Record<string, unknown>))
              .sort((a, b) => a.updatedAt - b.updatedAt),
          )
        },
        (err) => onError?.(err),
      )
    } catch (e) {
      onError?.(e instanceof Error ? e : new Error(String(e)))
    }
  })()

  return () => {
    cancelled = true
    unsub?.()
  }
}

export function subscribeCharacters(
  accountId: string,
  onData: (rows: Character[]) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  let cancelled = false
  let unsub: Unsubscribe | null = null

  void (async () => {
    try {
      const col = await charactersCol(accountId)
      if (cancelled) return
      unsub = onSnapshot(
        col,
        (snap) => {
          onData(
            snap.docs
              .map((d) =>
                toCharacter(d.id, accountId, d.data() as Record<string, unknown>),
              )
              .filter((c): c is Character => !!c)
              .sort((a, b) => a.createdAt - b.createdAt),
          )
        },
        (err) => onError?.(err),
      )
    } catch (e) {
      onError?.(e instanceof Error ? e : new Error(String(e)))
    }
  })()

  return () => {
    cancelled = true
    unsub?.()
  }
}

export async function saveAccount(accountId: string, lineName: string): Promise<void> {
  await setDoc(await guildDoc('accounts', accountId), {
    lineName: lineName.trim(),
    updatedAt: Date.now(),
  })
}

export async function saveCharacter(accountId: string, input: CharacterInput): Promise<string> {
  const id =
    input.id ||
    Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4)
  const ref = doc(await charactersCol(accountId), id)
  const prev = await getDoc(ref)
  const now = Date.now()
  const fields = { job: input.job, level: input.level, bosses: normalizeBosses(input.bosses) }
  const batch = writeBatch(await getDb())
  batch.set(ref, {
    ...fields,
    createdAt: prev.exists() ? Number(prev.data()?.createdAt ?? now) : now,
    updatedAt: now,
  })
  if (input.id) {
    const accountSnap = await getDoc(await guildDoc('accounts', accountId))
    for (const r of await accountResponses(accountId)) {
      if (!r.data.entries.some((e) => e.characterId === id)) continue
      batch.update(r.ref, {
        lineName: String(accountSnap.data()?.lineName ?? r.data.lineName),
        entries: r.data.entries.map((e): Entry => (e.characterId === id ? { ...e, ...fields } : e)),
        updatedAt: now,
      })
    }
  }
  await batch.commit()
  return id
}

export async function deleteCharacter(accountId: string, characterId: string): Promise<void> {
  const batch = writeBatch(await getDb())
  for (const r of await accountResponses(accountId)) {
    const entries = r.data.entries.filter((e) => e.characterId !== characterId)
    if (entries.length === r.data.entries.length) continue
    if (entries.length) batch.update(r.ref, { entries, updatedAt: Date.now() })
    else batch.delete(r.ref)
  }
  batch.delete(doc(await charactersCol(accountId), characterId))
  await batch.commit()
}

export async function saveResponse(
  weekId: string,
  response: Omit<SurveyResponse, 'updatedAt'>,
): Promise<void> {
  const batch = writeBatch(await getDb())
  // 週文件要存在，之後清理舊週與同步角色資料才找得到
  batch.set(await guildDoc('weeks', weekId), { id: weekId }, { merge: true })
  batch.set(doc(await responsesCol(weekId), response.accountId), {
    ...normalizeResponse(response.accountId, response),
    updatedAt: Date.now(),
  })
  await batch.commit()
}

export async function deleteResponse(weekId: string, accountId: string): Promise<void> {
  await deleteDoc(doc(await responsesCol(weekId), accountId))
}

export function subscribePlan(
  weekId: string,
  onData: (plan: ManualPlan | null) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  let cancelled = false
  let unsub: Unsubscribe | null = null
  guildDoc('weeks', weekId)
    .then((ref) => {
      if (cancelled) return
      unsub = onSnapshot(
        ref,
        (snap) => onData(normalizePlan(snap.data()?.manualPlan)),
        (err) => onError?.(err),
      )
    })
    .catch((e) => onError?.(e instanceof Error ? e : new Error(String(e))))
  return () => {
    cancelled = true
    unsub?.()
  }
}

export async function savePlan(weekId: string, plan: ManualPlan | null): Promise<void> {
  await setDoc(
    await guildDoc('weeks', weekId),
    { id: weekId, manualPlan: plan ?? deleteField() },
    { merge: true },
  )
}

export function subscribeBossSettings(
  onData: (s: BossSettings) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  let cancelled = false
  let unsub: Unsubscribe | null = null
  guildDoc('settings', 'bosses')
    .then((ref) => {
      if (cancelled) return
      unsub = onSnapshot(
        ref,
        (snap) => onData(normalizeBossSettings(snap.data()?.bosses)),
        (err) => onError?.(err),
      )
    })
    .catch((e) => onError?.(e instanceof Error ? e : new Error(String(e))))
  return () => {
    cancelled = true
    unsub?.()
  }
}

export async function saveBossSettings(s: BossSettings, updatedBy: string): Promise<void> {
  await setDoc(await guildDoc('settings', 'bosses'), {
    bosses: normalizeBossSettings(s),
    updatedAt: Date.now(),
    updatedBy,
  })
}
