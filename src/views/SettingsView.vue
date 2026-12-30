<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import { RouterLink, useRouter } from 'vue-router'
import { useIdentity } from '../composables/useIdentity'
import { membersOf, planOf, useWeekData } from '../composables/useWeekData'
import {
  BOSSES,
  MAX_TEAM_SIZE,
  MIN_TEAM_SIZE,
  bossSettings,
  clampTeamSize,
  normalizeBossSettings,
  type BossId,
  type BossSettings,
} from '../lib/bosses'
import { storedBosses } from '../lib/survey'
import { screens } from '../router'
import { isNotifyConfigured, sendTestNotice } from '../services/notify'
import { saveBossSettings } from '../services/week'

const router = useRouter()
const { lineName, loggedIn, fromLine } = useIdentity()
const { weeks, loading, dataError } = useWeekData()

const copy = (s: BossSettings): BossSettings =>
  Object.fromEntries(BOSSES.map(({ id }) => [id, { ...s[id] }])) as BossSettings
const keyOf = (s: BossSettings) => JSON.stringify(BOSSES.map(({ id }) => [s[id].enabled, s[id].maxSize]))

const draft = ref<BossSettings>(copy(bossSettings()))
const base = ref(keyOf(draft.value))
const busy = ref(false)
const error = ref('')
const saved = ref(false)

const dirty = computed(() => keyOf(draft.value) !== base.value)
const enabledCount = computed(() => BOSSES.filter(({ id }) => draft.value[id].enabled).length)

function load(s: BossSettings) {
  draft.value = copy(s)
  base.value = keyOf(draft.value)
}

// 沒有未儲存的修改時，跟著其他裝置的變更更新
watch(bossSettings, (s) => {
  if (!dirty.value || keyOf(s) === keyOf(draft.value)) load(s)
})

/** 這四週內選了這隻王的角色數 */
const usage = computed(() => {
  const map = new Map<BossId, Set<string>>()
  for (const w of weeks) {
    for (const m of membersOf(w.id)) {
      for (const b of storedBosses(m)) map.set(b, (map.get(b) ?? new Set()).add(m.id))
    }
  }
  return map
})
const hasLocked = computed(() => weeks.some((w) => planOf(w.id)))

function touch() {
  error.value = ''
  saved.value = false
}

function toggle(id: BossId) {
  const s = draft.value[id]
  if (s.enabled && enabledCount.value === 1) {
    error.value = '至少要開放一隻王'
    return
  }
  s.enabled = !s.enabled
  touch()
}

function setSize(id: BossId, n: number) {
  if (Number.isFinite(n)) draft.value[id].maxSize = clampTeamSize(n)
  touch()
}

function onTyping(id: BossId, e: Event) {
  const n = Number((e.target as HTMLInputElement).value)
  if (Number.isInteger(n) && n >= MIN_TEAM_SIZE && n <= MAX_TEAM_SIZE) setSize(id, n)
}

function onInput(id: BossId, e: Event) {
  const el = e.target as HTMLInputElement
  if (el.value.trim()) setSize(id, Number(el.value))
  el.value = String(draft.value[id].maxSize)
}

function reset() {
  load(bossSettings())
  touch()
}

async function save() {
  busy.value = true
  touch()
  try {
    const next = normalizeBossSettings(draft.value)
    await saveBossSettings(next, lineName.value)
    load(next)
    saved.value = true
  } catch (e) {
    error.value = e instanceof Error ? e.message : '儲存設定失敗'
  } finally {
    busy.value = false
  }
}

const testing = ref(false)
const notice = ref({ ok: false, text: '' })

async function testNotice() {
  testing.value = true
  notice.value = { ok: false, text: '' }
  try {
    await sendTestNotice()
    notice.value = { ok: true, text: '已送出，請查看 LINE' }
  } catch (e) {
    notice.value = { ok: false, text: e instanceof Error ? e.message : '測試通知發送失敗' }
  } finally {
    testing.value = false
  }
}

const removeGuard = router.beforeEach(() => {
  if (!loggedIn.value || !dirty.value) return true
  return confirm('設定還沒儲存，確定要離開嗎？')
})
onUnmounted(removeGuard)
</script>

<template>
  <main class="page narrow">
    <header class="page-head fade-up">
      <div>
        <RouterLink class="back-link" :to="screens.home">← 回週次列表</RouterLink>
        <h1 class="page-title">管理員設定</h1>
        <p class="page-note">這裡的設定會套用到所有週次。</p>
      </div>
    </header>

    <p v-if="dataError" class="banner warn">{{ dataError }}</p>
    <p v-if="loading" class="muted">載入中…</p>

    <form v-else @submit.prevent="save">
      <div class="head">
        <h2>開放的王與每團人數</h2>
        <span class="muted">已開放 {{ enabledCount }}/{{ BOSSES.length }}</span>
      </div>
      <p class="muted tip">
        關閉的王不會出現在角色設定和自動分團裡，大家原本的志願會保留，重新開放後恢復。人數是每團上限，可設
        {{ MIN_TEAM_SIZE }}–{{ MAX_TEAM_SIZE }} 人，超過時會自動拆團。
        <template v-if="hasLocked">已鎖定的週不會自動更動。</template>
      </p>

      <ul class="list">
        <li v-for="b in BOSSES" :key="b.id" :data-boss="b.id" :class="{ off: !draft[b.id].enabled }">
          <button
            type="button"
            role="switch"
            class="switch"
            :aria-checked="draft[b.id].enabled"
            :aria-label="`開放${b.label}`"
            :disabled="busy"
            @click="toggle(b.id)"
          >
            <span class="track" />
            <span class="name">
              <strong>{{ b.label }}</strong>
              <small>
                {{ draft[b.id].enabled ? '開放中' : '已關閉' }}<template v-if="usage.get(b.id)?.size">
                  · {{ usage.get(b.id)!.size }} 個角色有選</template
                >
              </small>
            </span>
          </button>
          <div class="stepper">
            <button
              type="button"
              :aria-label="`減少${b.label}人數`"
              :disabled="busy || !draft[b.id].enabled || draft[b.id].maxSize <= MIN_TEAM_SIZE"
              @click="setSize(b.id, draft[b.id].maxSize - 1)"
            >
              −
            </button>
            <input
              type="number"
              inputmode="numeric"
              :value="draft[b.id].maxSize"
              :aria-label="`${b.label}每團人數`"
              :disabled="busy || !draft[b.id].enabled"
              @input="onTyping(b.id, $event)"
              @change="onInput(b.id, $event)"
              @keydown.enter.prevent="($event.target as HTMLInputElement).blur()"
            />
            <button
              type="button"
              :aria-label="`增加${b.label}人數`"
              :disabled="busy || !draft[b.id].enabled || draft[b.id].maxSize >= MAX_TEAM_SIZE"
              @click="setSize(b.id, draft[b.id].maxSize + 1)"
            >
              ＋
            </button>
            <span class="unit">人</span>
          </div>
        </li>
      </ul>

      <div class="bar">
        <p v-if="error" class="err" role="alert">{{ error }}</p>
        <p v-else-if="saved" class="ok" role="status">設定已儲存</p>
        <div class="bar-actions">
          <button type="button" class="btn btn-ghost" :disabled="busy || !dirty" @click="reset">取消修改</button>
          <button type="submit" class="btn btn-primary" :disabled="busy || !dirty">
            {{ busy ? '儲存中…' : '儲存設定' }}
          </button>
        </div>
      </div>
    </form>

    <section v-if="!loading && isNotifyConfigured" class="notice">
      <div class="head"><h2>LINE 通知</h2></div>
      <p class="muted tip">分團鎖定後有人做了會影響分團的變動，大約一分鐘後會用 LINE 通知你。</p>
      <div class="notice-row">
        <button type="button" class="btn btn-ghost" :disabled="testing || !fromLine" @click="testNotice">
          {{ testing ? '發送中…' : '發送測試通知' }}
        </button>
        <span v-if="!fromLine" class="muted">請在正式站測試</span>
        <span v-else-if="notice.text" :class="notice.ok ? 'ok' : 'err'" role="status">{{ notice.text }}</span>
      </div>
    </section>
  </main>
</template>

<style scoped>
.narrow {
  max-width: 680px;
}

.head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 0.75rem;
  margin-bottom: 0.25rem;
}

.head .muted,
.tip {
  font-size: 0.88rem;
}

h2 {
  font-family: var(--font-display);
  margin: 0;
  font-size: 1.15rem;
}

.tip {
  margin: 0 0 1rem;
}

.list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 0.5rem;
}

.list li {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem;
  padding: 0.6rem 0.9rem;
  background: var(--bg-panel);
  border: 1px solid var(--line);
  border-radius: 12px;
}

.switch {
  flex: 1;
  min-width: 0;
  min-height: 44px;
  display: flex;
  align-items: center;
  gap: 0.75rem;
  padding: 0;
  border: 0;
  background: none;
  color: var(--ink);
  text-align: left;
}

.track {
  position: relative;
  flex: 0 0 auto;
  width: 42px;
  height: 24px;
  border-radius: 999px;
  background: rgba(232, 238, 247, 0.2);
  transition: background 0.15s ease;
}

.track::after {
  content: '';
  position: absolute;
  top: 3px;
  left: 3px;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: #fff;
  transition: transform 0.15s ease;
}

.switch[aria-checked='true'] .track {
  background: #3fae72;
}

.switch[aria-checked='true'] .track::after {
  transform: translateX(18px);
}

.name {
  display: grid;
  min-width: 0;
}

.name small {
  font-size: 0.78rem;
  color: var(--ink-muted);
}

.list li.off {
  background: transparent;
}

.off .name strong,
.off .stepper {
  opacity: 0.45;
}

.stepper {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 4px;
}

.stepper button,
.stepper input {
  height: 38px;
  border: 1px solid var(--line);
  border-radius: 8px;
  color: var(--ink);
  text-align: center;
}

.stepper button {
  width: 36px;
  padding: 0;
  background: transparent;
  font-size: 1.05rem;
}

.stepper button:hover:not(:disabled) {
  border-color: var(--accent);
}

.stepper button:disabled {
  opacity: 0.35;
  cursor: default;
}

.stepper input {
  width: 46px;
  padding: 0;
  background: var(--bg-deep);
  font-size: 1rem;
  font-weight: 700;
  appearance: textfield;
  -moz-appearance: textfield;
}

.stepper input::-webkit-inner-spin-button,
.stepper input::-webkit-outer-spin-button {
  -webkit-appearance: none;
  margin: 0;
}

.stepper input:focus {
  outline: none;
  border-color: var(--accent);
}

.unit {
  margin-left: 2px;
  font-size: 0.88rem;
  color: var(--ink-muted);
}

.bar {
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

.bar p {
  margin: 0;
  text-align: center;
  font-size: 0.92rem;
}

.err {
  color: #f0a0a0;
}

.ok {
  color: var(--ok);
}

.bar-actions {
  display: flex;
  gap: 0.6rem;
}

.bar-actions .btn-primary {
  flex: 1;
}

.notice {
  margin-top: 2rem;
}

.notice-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.75rem;
  font-size: 0.9rem;
}

@media (max-width: 420px) {
  .list li {
    padding: 0.5rem 0.6rem;
  }

  .switch {
    gap: 0.55rem;
  }

  .stepper button {
    width: 32px;
  }

  .stepper input {
    width: 40px;
  }
}
</style>
