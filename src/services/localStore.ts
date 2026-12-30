import { GUILD_ID } from '../lib/guild'
import { currentWeekId } from '../lib/week'
import { normalizeBossSettings, normalizeBosses, type BossSettings } from '../lib/bosses'
import { normalizePlan, type ManualPlan } from '../lib/manualTeams'
import { normalizeResponse, type CharacterInput } from '../lib/survey'
import type { Account, Character, SurveyResponse } from '../types'

const STORAGE_KEY = 'omiyage-v2-local-db-2'
const CHANNEL = 'omiyage-v2-local-sync-2'

interface WeekBundle {
  id: string
  responses: Record<string, SurveyResponse>
  manualPlan?: ManualPlan
}

interface LocalDb {
  guildId: string
  accounts: Record<string, Account>
  characters: Record<string, Character>
  weeks: Record<string, WeekBundle>
  bossSettings?: BossSettings
}

function emptyDb(): LocalDb {
  return { guildId: GUILD_ID, accounts: {}, characters: {}, weeks: {} }
}

function read(): LocalDb {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return emptyDb()
    return { ...emptyDb(), ...JSON.parse(raw) } as LocalDb
  } catch {
    return emptyDb()
  }
}

function write(db: LocalDb): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(db))
  try {
    const bc = new BroadcastChannel(CHANNEL)
    bc.postMessage('sync')
    bc.close()
  } catch {
    // ignore
  }
  window.dispatchEvent(new Event(CHANNEL))
}

function makeId(): string {
  return Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4)
}

function ensureWeek(db: LocalDb, weekId: string): WeekBundle {
  if (!db.weeks[weekId]) db.weeks[weekId] = { id: weekId, responses: {} }
  if (!db.weeks[weekId].responses) db.weeks[weekId].responses = {}
  return db.weeks[weekId]
}

function listen(emit: () => void): () => void {
  emit()
  const onSync = () => emit()
  window.addEventListener(CHANNEL, onSync)
  window.addEventListener('storage', onSync)
  let bc: BroadcastChannel | null = null
  try {
    bc = new BroadcastChannel(CHANNEL)
    bc.onmessage = () => emit()
  } catch {
    bc = null
  }
  return () => {
    window.removeEventListener(CHANNEL, onSync)
    window.removeEventListener('storage', onSync)
    bc?.close()
  }
}

export function purgePastWeeks(weekId = currentWeekId()): void {
  const db = read()
  for (const id of Object.keys(db.weeks)) {
    if (id < weekId) delete db.weeks[id]
  }
  write(db)
}

export function subscribeResponses(
  weekId: string,
  onData: (rows: SurveyResponse[]) => void,
): () => void {
  return listen(() => {
    const rows = Object.values(read().weeks[weekId]?.responses ?? {}).sort(
      (a, b) => a.updatedAt - b.updatedAt,
    )
    onData(rows)
  })
}

export function subscribeCharacters(
  accountId: string,
  onData: (rows: Character[]) => void,
): () => void {
  return listen(() => {
    const rows = Object.values(read().characters)
      .filter((c) => c.accountId === accountId)
      .map((c) => ({ ...c, bosses: normalizeBosses(c.bosses) }))
      .sort((a, b) => a.createdAt - b.createdAt)
    onData(rows)
  })
}

export function saveAccount(accountId: string, lineName: string): void {
  const db = read()
  db.accounts[accountId] = {
    id: accountId,
    lineName: lineName.trim(),
    updatedAt: Date.now(),
  }
  write(db)
}

export function saveCharacter(accountId: string, input: CharacterInput): string {
  const db = read()
  const id = input.id || makeId()
  const prev = db.characters[id]
  const now = Date.now()
  const fields = { job: input.job, level: input.level, bosses: normalizeBosses(input.bosses) }
  db.characters[id] = { id, accountId, ...fields, createdAt: prev?.createdAt ?? now, updatedAt: now }
  for (const week of Object.values(db.weeks)) {
    const r = week.responses?.[accountId]
    if (!r?.entries.some((e) => e.characterId === id)) continue
    r.entries = r.entries.map((e) => (e.characterId === id ? { ...e, ...fields } : e))
    r.lineName = db.accounts[accountId]?.lineName ?? r.lineName
    r.updatedAt = now
  }
  write(db)
  return id
}

export function deleteCharacter(accountId: string, characterId: string): void {
  const db = read()
  const character = db.characters[characterId]
  if (!character || character.accountId !== accountId) return
  delete db.characters[characterId]
  for (const week of Object.values(db.weeks)) {
    const r = week.responses?.[accountId]
    if (!r) continue
    r.entries = r.entries.filter((e) => e.characterId !== characterId)
    if (!r.entries.length) delete week.responses[accountId]
  }
  write(db)
}

export function saveResponse(weekId: string, response: Omit<SurveyResponse, 'updatedAt'>): void {
  const db = read()
  ensureWeek(db, weekId).responses[response.accountId] = {
    ...normalizeResponse(response.accountId, response),
    updatedAt: Date.now(),
  }
  write(db)
}

export function deleteResponse(weekId: string, accountId: string): void {
  const db = read()
  delete ensureWeek(db, weekId).responses[accountId]
  write(db)
}

export function subscribePlan(weekId: string, onData: (plan: ManualPlan | null) => void) {
  return listen(() => onData(normalizePlan(read().weeks[weekId]?.manualPlan)))
}

export function savePlan(weekId: string, plan: ManualPlan | null): void {
  const db = read()
  const week = ensureWeek(db, weekId)
  if (plan) week.manualPlan = plan
  else delete week.manualPlan
  write(db)
}

export function subscribeBossSettings(onData: (s: BossSettings) => void) {
  return listen(() => onData(normalizeBossSettings(read().bossSettings)))
}

export function saveBossSettings(s: BossSettings): void {
  const db = read()
  db.bossSettings = normalizeBossSettings(s)
  write(db)
}
