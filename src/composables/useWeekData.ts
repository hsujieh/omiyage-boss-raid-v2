import { computed, effectScope, ref, watch } from 'vue'
import { activeBosses, applyBossSettings } from '../lib/bosses'
import type { ManualPlan } from '../lib/manualTeams'
import { activeMember, toMembers } from '../lib/survey'
import { currentWeekId, getWeekInfo, openWeekIds, weekName } from '../lib/week'
import type { Character, Member, SurveyResponse, WeekInfo } from '../types'
import {
  purgePastWeeks,
  saveAccount,
  subscribeBossSettings,
  subscribeCharacters,
  subscribePlan,
  subscribeResponses,
} from '../services/week'
import { useIdentity } from './useIdentity'

export interface OpenWeek extends WeekInfo {
  name: string
}

/** 各畫面共用：本週起四週的問卷與自己的角色 */
const weeks: OpenWeek[] = openWeekIds().map((id, i) => ({
  ...getWeekInfo(id),
  name: weekName(i),
}))
const stored = ref<Record<string, SurveyResponse[]>>({})
const plans = ref<Record<string, ManualPlan | null>>({})
const loading = ref(true)
const settingsReady = ref(false)
const storedCharacters = ref<Character[]>([])
const charactersLoaded = ref(false)

/** 各畫面看到的志願都已拿掉管理員關閉的王 */
const responses = computed(() =>
  Object.fromEntries(
    Object.entries(stored.value).map(([w, list]) => [
      w,
      list.map((r) => ({ ...r, entries: r.entries.map((e) => ({ ...e, bosses: activeBosses(e.bosses) })) })),
    ]),
  ),
)
const members = computed(() =>
  Object.fromEntries(
    Object.entries(stored.value).map(([w, list]) => [w, list.flatMap(toMembers).map(activeMember)]),
  ),
)
const characters = computed(() => storedCharacters.value.map((c) => ({ ...c, bosses: activeBosses(c.bosses) })))
const charactersReady = computed(() => charactersLoaded.value && settingsReady.value)

/** 含已關閉的王的完整志願，存檔時用 */
export function storedBossesOf(characterId: string) {
  return storedCharacters.value.find((c) => c.id === characterId)?.bosses ?? []
}
const dataError = ref('')

let started = false
let unsubCharacters: (() => void) | null = null

function message(e: unknown, fallback: string): string {
  return e instanceof Error && e.message ? e.message : fallback
}

function loadResponses() {
  purgePastWeeks(weeks[0].id).catch((e) => console.warn('清理舊週失敗', e))

  const pending = new Set(['settings', ...weeks.flatMap((w) => [w.id, `plan:${w.id}`])])
  const settle = (id: string) => {
    pending.delete(id)
    if (!pending.size) loading.value = false
  }
  subscribeBossSettings(
    (s) => {
      applyBossSettings(s)
      settingsReady.value = true
      settle('settings')
    },
    (err) => {
      dataError.value = message(err, '讀取設定失敗')
      settingsReady.value = true
      settle('settings')
    },
  )
  for (const { id } of weeks) {
    subscribeResponses(
      id,
      (list) => {
        const filled = list.filter((r) => r.availability.length && r.entries.length)
        stored.value = { ...stored.value, [id]: filled }
        settle(id)
      },
      (err) => {
        dataError.value = message(err, '連線失敗')
        settle(id)
      },
    )
    subscribePlan(
      id,
      (plan) => {
        plans.value = { ...plans.value, [id]: plan }
        settle(`plan:${id}`)
      },
      (err) => {
        dataError.value = message(err, '讀取分團失敗')
        settle(`plan:${id}`)
      },
    )
  }
}

export function findWeek(id: string): OpenWeek | undefined {
  return weeks.find((w) => w.id === id)
}

export function membersOf(weekId: string): Member[] {
  return members.value[weekId] ?? []
}

export function responsesOf(weekId: string): SurveyResponse[] {
  return responses.value[weekId] ?? []
}

export function responseOf(weekId: string, accountId: string): SurveyResponse | undefined {
  return responsesOf(weekId).find((r) => r.accountId === accountId)
}

export function planOf(weekId: string): ManualPlan | null {
  return plans.value[weekId] ?? null
}

function startWeekData() {
  if (started) return
  started = true
  loadResponses()

  // 頁面一直開著跨過週二時，回到頁面就重新載入並清掉已結束的週
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && currentWeekId() > weeks[0].id) {
      window.location.reload()
    }
  })

  const { accountId, lineName } = useIdentity()
  effectScope(true).run(() => watch(
    accountId,
    (id) => {
      unsubCharacters?.()
      unsubCharacters = null
      storedCharacters.value = []
      charactersLoaded.value = false
      if (!id) return
      saveAccount(id, lineName.value).catch((e) => {
        dataError.value = message(e, '無法儲存帳號')
      })
      unsubCharacters = subscribeCharacters(
        id,
        (list) => {
          storedCharacters.value = list
          charactersLoaded.value = true
        },
        (err) => {
          charactersLoaded.value = true
          dataError.value = message(err, '讀取角色失敗')
        },
      )
    },
    { immediate: true },
  ))
}

export function useWeekData() {
  startWeekData()
  return { weeks, loading, characters, charactersReady, dataError }
}
