<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import { RouterLink, useRouter } from 'vue-router'
import AvailabilityGrid from '../components/AvailabilityGrid.vue'
import { keepDraft, takeDraft } from '../composables/surveyDraft'
import { useIdentity } from '../composables/useIdentity'
import { findWeek, membersOf, planOf, responseOf, storedBossesOf, useWeekData } from '../composables/useWeekData'
import { bossLabel, type BossId } from '../lib/bosses'
import { characterLabel } from '../lib/display'
import { cycleHourAvailability } from '../lib/slots'
import { perAccount, toEntry } from '../lib/survey'
import { screens } from '../router'
import type { DayKey, SlotKey } from '../types'
import { deleteResponse, saveResponse } from '../services/week'

const props = defineProps<{ weekId: string }>()

const router = useRouter()
const { accountId, lineName, loggedIn } = useIdentity()
const { loading, characters, charactersReady, dataError } = useWeekData()
const week = findWeek(props.weekId)!

const error = ref('')
const busy = ref(false)
const editing = ref(false)
const initialized = ref(false)
const draftSlots = ref<SlotKey[]>([])
const draftPicks = ref<Record<string, boolean>>({})
let initialPicks = ''

const mine = computed(() => responseOf(props.weekId, accountId.value))
const locked = computed(() => !!planOf(props.weekId))
const savedSlots = computed(() => mine.value?.availability ?? [])
const savedPicks = computed<Record<string, boolean>>(() =>
  Object.fromEntries((mine.value?.entries ?? []).map((e) => [e.characterId, e.raidTicket])),
)
const submitted = computed(() => !!mine.value)
const ready = computed(() => !loading.value && charactersReady.value)
const eligible = computed(() => characters.value.filter((c) => c.bosses.length))

const picksKey = (p: Record<string, boolean>) =>
  Object.keys(p).sort().map((k) => `${k}:${p[k]}`).join()

const dirty = computed(() => {
  if (!editing.value) return false
  return (
    [...draftSlots.value].sort().join() !== [...savedSlots.value].sort().join() ||
    picksKey(draftPicks.value) !== (submitted.value ? picksKey(savedPicks.value) : initialPicks)
  )
})

const chosen = computed(() => eligible.value.filter((c) => c.id in draftPicks.value))
const seatsNeeded = computed(() => chosen.value.length)
const short = computed(
  () => editing.value && draftSlots.value.length > 0 && draftSlots.value.length < seatsNeeded.value,
)

const rows = computed(() =>
  editing.value ? characters.value : characters.value.filter((c) => c.id in savedPicks.value),
)
const picks = computed(() => (editing.value ? draftPicks.value : savedPicks.value))

/** 人數篩選：預設只算和自己有選同一隻王的人 */
const bossFilter = ref<BossId | 'mine' | 'all'>('mine')
const myBosses = computed<BossId[]>(() => [
  ...new Set(
    editing.value
      ? chosen.value.flatMap((c) => c.bosses)
      : (mine.value?.entries ?? []).flatMap((e) => e.bosses),
  ),
])
const filterOptions = computed(() => {
  const list: { id: BossId | 'mine' | 'all'; label: string }[] = []
  if (myBosses.value.length > 1) list.push({ id: 'mine', label: '我選的王' })
  for (const id of myBosses.value) list.push({ id, label: bossLabel(id) })
  list.push({ id: 'all', label: '全部' })
  return list
})
const activeFilter = computed(() =>
  filterOptions.value.some((o) => o.id === bossFilter.value) ? bossFilter.value : filterOptions.value[0].id,
)
watch(myBosses, (list) => {
  const f = bossFilter.value
  if (f !== 'all' && f !== 'mine' && !list.includes(f)) bossFilter.value = 'mine'
})
const others = computed(() => {
  const f = activeFilter.value
  const wanted = f === 'mine' ? myBosses.value : f === 'all' ? null : [f]
  return perAccount(
    membersOf(props.weekId).filter(
      (m) => m.accountId !== accountId.value && (!wanted || m.bosses.some((b) => wanted.includes(b))),
    ),
  )
})
const filterHint = computed(() => {
  const f = activeFilter.value
  const n = others.value.length
  if (f === 'all') return `顯示這週所有填問卷的人（其他人共 ${n} 位）。`
  const who = f === 'mine' ? '和你有選同一隻王的人' : `有選${bossLabel(f)}的人`
  return `只顯示${who}（其他人共 ${n} 位），任何志願順位都算。`
})

function defaultPicks(): Record<string, boolean> {
  return Object.fromEntries(eligible.value.map((c) => [c.id, false]))
}

function startEdit() {
  draftSlots.value = [...savedSlots.value]
  draftPicks.value = submitted.value ? { ...savedPicks.value } : defaultPicks()
  editing.value = true
  error.value = ''
}

function cancelEdit() {
  editing.value = false
  error.value = ''
}

watch(
  [ready, () => characters.value.length],
  () => {
    if (!ready.value) return
    if (!characters.value.length) {
      editing.value = false
      if (!dataError.value) void router.replace(screens.characters)
      return
    }
    if (initialized.value) return
    initialized.value = true
    initialPicks = picksKey(defaultPicks())
    const draft = takeDraft(accountId.value, props.weekId)
    if (draft) {
      draftSlots.value = draft.slots
      draftPicks.value = draft.picks
      editing.value = true
    } else if (!submitted.value) startEdit()
  },
  { immediate: true },
)

const statsLink = screens.stats(props.weekId, 'survey')

const removeGuard = router.beforeEach((to) => {
  // 去看統計再回來時保留草稿
  if (
    loggedIn.value &&
    editing.value &&
    to.query.view === 'stats' &&
    to.query.from === 'survey' &&
    to.query.week === props.weekId
  ) {
    keepDraft({
      accountId: accountId.value,
      weekId: props.weekId,
      slots: [...draftSlots.value],
      picks: { ...draftPicks.value },
      dirty: dirty.value,
    })
    return true
  }
  if (!loggedIn.value || !dirty.value) return true
  return confirm('問卷還沒送出，確定要離開嗎？')
})
onUnmounted(removeGuard)

function onCycle(day: DayKey, hour: number) {
  draftSlots.value = cycleHourAvailability(draftSlots.value, day, hour)
  error.value = ''
}

function toggleJoin(id: string) {
  const next = { ...draftPicks.value }
  if (id in next) delete next[id]
  else next[id] = false
  draftPicks.value = next
  error.value = ''
}

function toggleTicket(id: string) {
  draftPicks.value = { ...draftPicks.value, [id]: !draftPicks.value[id] }
}

async function run(task: () => Promise<void>, fallback: string) {
  busy.value = true
  error.value = ''
  try {
    await task()
    return true
  } catch (e) {
    error.value = e instanceof Error ? e.message : fallback
    return false
  } finally {
    busy.value = false
  }
}

async function submit() {
  if (!chosen.value.length) {
    error.value = eligible.value.length ? '請至少勾選一個要參加的角色' : '請先到「我的角色」設定想打的王'
    return
  }
  if (!draftSlots.value.length) {
    error.value = '請至少勾一個有空的時段'
    return
  }
  const ok = await run(
    () =>
      saveResponse(props.weekId, {
        accountId: accountId.value,
        lineName: lineName.value,
        availability: [...draftSlots.value],
        entries: chosen.value.map((c) =>
            toEntry({ ...c, bosses: storedBossesOf(c.id) }, draftPicks.value[c.id]),
          ),
      }),
    '送出失敗',
  )
  if (ok) editing.value = false
}

async function withdraw() {
  if (!confirm('這週不參加？這一週填的內容會被清除。')) return
  const ok = await run(() => deleteResponse(props.weekId, accountId.value), '取消失敗')
  if (ok) {
    editing.value = false
    void router.push(screens.home)
  }
}
</script>

<template>
  <main class="page narrow">
    <header class="page-head fade-up">
      <div>
        <RouterLink class="back-link" :to="screens.home">← 切換週次</RouterLink>
        <h1 class="page-title">{{ week.name }}問卷</h1>
        <p class="page-note">
          <strong class="week">{{ week.rangeText }}</strong>
          <template v-if="ready">
            · <span :class="{ done: submitted }">{{ submitted ? '已填寫' : '尚未填寫' }}</span>
          </template>
        </p>
      </div>
      <div v-if="ready" class="actions">
        <button v-if="!editing" type="button" class="btn btn-ghost" :disabled="busy" @click="startEdit">
          修改
        </button>
        <RouterLink class="btn stats-btn" :class="editing ? 'btn-ghost' : 'btn-primary'" :to="statsLink">
          查看統計
        </RouterLink>
      </div>
    </header>

    <p v-if="dataError" class="banner warn">{{ dataError }}</p>
    <p v-if="!ready" class="muted">載入中…</p>

    <template v-else>
      <p v-if="locked" class="banner">
        這一週的分團已由管理員鎖定。送出或修改後不會自動重排；有影響到分團的變動，管理員會在網站上看到提醒。
      </p>

      <section>
        <h2>這週參加的角色</h2>
        <p v-if="editing" class="muted tip">
          勾選要參加的角色。勾選突襲卷代表可以多打一團，只有在別人落單、需要補位時才會用到。想改王請到
          <RouterLink :to="screens.characters">我的角色</RouterLink>。
        </p>
        <ul class="roster" :class="{ readonly: !editing }">
          <li
            v-for="c in rows"
            :key="c.id"
            :class="{ on: editing && c.id in picks, off: editing && !(c.id in picks) }"
          >
            <label class="join">
              <input
                v-if="editing"
                type="checkbox"
                :checked="c.id in picks"
                :disabled="busy || !c.bosses.length"
                @change="toggleJoin(c.id)"
              />
              <span class="info">
                <strong>{{ characterLabel(lineName, c.level, c.job) }}</strong>
                <small>{{
                  c.bosses.length
                    ? c.bosses.map(bossLabel).join(' › ')
                    : storedBossesOf(c.id).length
                      ? '選的王目前都已關閉'
                      : '還沒設定想打的王'
                }}</small>
              </span>
            </label>
            <label v-if="editing && c.id in picks" class="ticket" :class="{ on: picks[c.id] }">
              <input type="checkbox" :checked="picks[c.id]" :disabled="busy" @change="toggleTicket(c.id)" />
              使用突襲卷
            </label>
            <span v-else-if="!editing && picks[c.id]" class="ticket-tag">使用突襲卷</span>
          </li>
        </ul>
      </section>

      <div>
        <AvailabilityGrid
          personal
          :members="others"
          :my-availability="editing ? draftSlots : savedSlots"
          :day-labels="week.dayLabels"
          :editing="editing"
          :disabled="busy"
          @cycle="onCycle"
        >
          <template #filter>
            <div class="boss-filter" role="group" aria-label="依王篩選人數">
              <button
                v-for="o in filterOptions"
                :key="o.id"
                type="button"
                :class="{ on: o.id === activeFilter }"
                :aria-pressed="o.id === activeFilter"
                @click="bossFilter = o.id"
              >
                {{ o.label }}
              </button>
            </div>
            <p class="muted tip">
              {{ filterHint }}格子裡的人數包含你自己，同一小時的整點和半點合併計算。
            </p>
          </template>
        </AvailabilityGrid>
        <div v-if="editing" class="submit-bar">
          <p v-if="error" class="err" role="alert">{{ error }}</p>
          <p v-else-if="short" class="note">
            同帳號的角色要錯開時段，需要 {{ seatsNeeded }} 個時段，目前只選了 {{ draftSlots.length }} 個。
          </p>
          <div class="submit-actions">
            <button v-if="submitted" type="button" class="btn btn-ghost" :disabled="busy" @click="cancelEdit">
              取消
            </button>
            <button type="button" class="btn btn-primary" :disabled="busy" @click="submit">
              {{ busy ? '送出中…' : submitted ? '更新' : '送出' }}
            </button>
          </div>
        </div>
      </div>

      <template v-if="!editing && submitted">
        <p v-if="error" class="err" role="alert">{{ error }}</p>
        <button type="button" class="btn btn-danger withdraw" :disabled="busy" @click="withdraw">
          這週不參加
        </button>
      </template>
    </template>
  </main>
</template>

<style scoped>
.narrow {
  max-width: 760px;
}

.week {
  color: var(--accent-soft);
}

.done {
  color: var(--ok);
}

.actions {
  display: flex;
  gap: 0.6rem;
  align-self: flex-end;
}

.stats-btn {
  text-decoration: none;
}

.submit-bar {
  position: sticky;
  bottom: calc(0.75rem + env(safe-area-inset-bottom, 0px));
  z-index: 10;
  margin-top: 1rem;
  padding: 0.75rem;
  display: grid;
  gap: 0.6rem;
  background: var(--bg-panel);
  border: 1px solid var(--line);
  border-radius: 14px;
  box-shadow: var(--shadow);
}

.err {
  margin: 0;
  color: #f0a0a0;
  font-size: 0.92rem;
  text-align: center;
}

.submit-actions {
  display: flex;
  gap: 0.6rem;
}

.submit-actions .btn-primary {
  flex: 1;
}

h2 {
  font-family: var(--font-display);
  margin: 0 0 0.25rem;
  font-size: 1.15rem;
}

.tip {
  margin: 0 0 0.75rem;
  font-size: 0.88rem;
}

.roster {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 0.5rem;
}

.roster li {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem 1rem;
  padding: 0.7rem 0.9rem;
  background: var(--bg-panel);
  border: 1px solid var(--line);
  border-radius: 12px;
}

.roster li.on {
  border-color: var(--accent);
}

.roster li.off {
  opacity: 0.6;
}

.join,
.ticket {
  display: flex;
  align-items: center;
  gap: 0.6rem;
  cursor: pointer;
}

.readonly label {
  cursor: default;
}

.join {
  flex: 1 1 14rem;
  min-width: 0;
}

.info {
  display: grid;
  min-width: 0;
  overflow-wrap: anywhere;
}

.info small {
  font-size: 0.82rem;
  color: var(--ink-muted);
}

input[type='checkbox'] {
  flex: 0 0 auto;
  width: 1.15rem;
  height: 1.15rem;
  margin: 0;
  accent-color: var(--accent);
}

.ticket {
  gap: 0.4rem;
  font-size: 0.88rem;
  color: var(--ink-muted);
  min-height: 32px;
}

.ticket input {
  accent-color: var(--ok);
}

.ticket.on,
.ticket-tag {
  color: var(--ok);
}

.ticket-tag {
  font-size: 0.85rem;
}

.note {
  margin: 0;
  color: var(--accent-soft);
  font-size: 0.88rem;
  text-align: center;
}

.boss-filter {
  display: flex;
  flex-wrap: wrap;
  gap: 0.45rem;
  margin: 0.6rem 0;
}

.boss-filter button {
  min-height: 36px;
  padding: 0.3rem 0.9rem;
  border: 1px solid var(--line);
  border-radius: 999px;
  background: var(--bg-panel);
  color: var(--ink-muted);
  font-size: 0.9rem;
}

.boss-filter button.on {
  border-color: var(--accent);
  background: rgba(224, 168, 74, 0.16);
  color: var(--accent-soft);
  font-weight: 700;
}

@media (hover: hover) {
  .boss-filter button:hover {
    border-color: var(--accent);
  }
}

.withdraw {
  display: block;
  margin: 1.5rem auto 0;
}
</style>
