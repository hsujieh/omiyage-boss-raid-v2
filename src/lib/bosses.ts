import { shallowRef } from 'vue'

export const BOSSES = [
  { id: 'pap', label: '拉圖斯' },
  { id: 'chaos-pap', label: '困難拉圖斯' },
  { id: 'zakum', label: '殘暴炎魔' },
  { id: 'chaos-zakum', label: '困難殘暴炎魔' },
  { id: 'horntail', label: '闇黑龍王' },
  { id: 'pink-bean', label: '艾畢奈亞' },
  { id: 'krexel', label: '克雷塞爾' },
  { id: 'arkarium', label: '阿卡伊農' },
] as const

export type BossId = (typeof BOSSES)[number]['id']

export function bossLabel(id: string): string {
  return BOSSES.find((b) => b.id === id)?.label ?? id
}

export function isBossId(id: string): id is BossId {
  return BOSSES.some((b) => b.id === id)
}

/** 依志願順序保留；同一隻王只留第一次出現 */
export function normalizeBosses(raw: unknown): BossId[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<BossId>()
  const result: BossId[] = []
  for (const item of raw) {
    if (typeof item !== 'string' || !isBossId(item) || seen.has(item)) continue
    seen.add(item)
    result.push(item)
  }
  return result
}

export interface BossSetting {
  enabled: boolean
  /** 每團人數上限 */
  maxSize: number
}

export type BossSettings = Record<BossId, BossSetting>

export const MIN_TEAM_SIZE = 2
export const MAX_TEAM_SIZE = 30

export function clampTeamSize(n: number): number {
  return Math.min(MAX_TEAM_SIZE, Math.max(MIN_TEAM_SIZE, Math.round(n)))
}

/** 沒設定過的王沿用預設值 */
export function normalizeBossSettings(raw: unknown): BossSettings {
  const data = (raw && typeof raw === 'object' ? raw : {}) as Record<string, Partial<BossSetting> | undefined>
  const out = {} as BossSettings
  for (const { id } of BOSSES) {
    const s = data[id]
    const size = Number(s?.maxSize)
    out[id] = {
      enabled: s?.enabled !== false,
      maxSize: Number.isFinite(size) && size > 0
        ? clampTeamSize(size)
        : id === 'horntail' || id === 'chaos-zakum' ? 12 : 6,
    }
  }
  if (!BOSSES.some((b) => out[b.id].enabled)) for (const { id } of BOSSES) out[id].enabled = true
  return out
}

const settings = shallowRef<BossSettings>(normalizeBossSettings(null))

export function bossSettings(): BossSettings {
  return settings.value
}

export function applyBossSettings(value: BossSettings) {
  settings.value = value
}

export function bossMaxSize(id: BossId): number {
  return settings.value[id].maxSize
}

export function isBossEnabled(id: BossId): boolean {
  return settings.value[id]?.enabled ?? false
}

export function enabledBosses() {
  return BOSSES.filter((b) => isBossEnabled(b.id))
}

/** 只留開放中的王，志願順位往前遞補 */
export function activeBosses(bosses: BossId[]): BossId[] {
  return bosses.filter(isBossEnabled)
}

/** 存檔時把暫時關閉的王放回原本的位置，重新開放後就會恢復 */
export function keepClosedBosses(next: BossId[], prev: BossId[]): BossId[] {
  const out = next.filter(isBossEnabled)
  prev.forEach((b, i) => {
    if (!isBossEnabled(b)) out.splice(Math.min(i, out.length), 0, b)
  })
  return out
}

export function bossRank(bosses: BossId[], id: BossId): number | null {
  const index = bosses.indexOf(id)
  return index >= 0 ? index + 1 : null
}
