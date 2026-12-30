<script setup lang="ts">
import { computed, ref } from 'vue'
import AvailabilityGrid from './AvailabilityGrid.vue'
import { bossLabel, bossRank, enabledBosses, type BossId } from '../lib/bosses'
import { DAYS, formatSlot, nicknamesForHourCell, slotKey } from '../lib/slots'
import { perAccount } from '../lib/survey'
import type { DayKey, Member, WeekInfo } from '../types'

const props = defineProps<{
  members: Member[]
  myId?: string
  dayLabels: WeekInfo['dayLabels']
}>()

/** 依帳號篩選，記錄取消勾選的帳號，預設全部顯示 */
const hidden = ref(new Set<string>())
const accountOf = (m: Member) => m.accountId || m.id

/** 依王篩選，只列這週有人選的王 */
const bossPick = ref<BossId | ''>('')
const bossOptions = computed(() =>
  enabledBosses()
    .map((b) => ({ ...b, count: perAccount(props.members.filter((m) => m.bosses.includes(b.id))).length }))
    .filter((b) => b.count),
)
const boss = computed<BossId | ''>(() => bossOptions.value.find((b) => b.id === bossPick.value)?.id ?? '')
const matching = computed(() => {
  const b = boss.value
  return b ? props.members.filter((m) => m.bosses.includes(b)) : props.members
})

const accounts = computed(() => {
  const map = new Map<string, { id: string; name: string; characters: string[] }>()
  for (const m of matching.value) {
    const id = accountOf(m)
    const entry = map.get(id) ?? { id, name: m.lineName || m.nickname, characters: [] }
    entry.characters.push(m.nickname)
    map.set(id, entry)
  }
  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant'))
})
const shownCount = computed(() => accounts.value.filter((a) => !hidden.value.has(a.id)).length)
const shown = computed(() => {
  const b = boss.value
  const list = perAccount(matching.value).filter((m) => !hidden.value.has(m.id))
  if (!b) return list
  // 單看一隻王時，列出是哪個角色、排第幾志願
  return list.map((acc) => ({
    ...acc,
    nickname: matching.value
      .filter((m) => accountOf(m) === acc.id)
      .map((m) => `${m.nickname}（第${bossRank(m.bosses, b)}）`)
      .join('、'),
  }))
})
const myAvailability = computed(() => shown.value.find((m) => m.id === props.myId)?.availability ?? [])

function toggle(id: string) {
  if (hidden.value.has(id)) hidden.value.delete(id)
  else hidden.value.add(id)
}

const selected = ref<{ day: DayKey; hour: number } | null>(null)

const selectedTitle = computed(() => {
  if (!selected.value) return ''
  const { day, hour } = selected.value
  const when = `週${DAYS.find((d) => d.key === day)?.label ?? day} ${hour} 點`
  return boss.value ? `${when} · ${bossLabel(boss.value)}` : when
})

const emptyText = computed(() =>
  shownCount.value < accounts.value.length
    ? '勾選的人此時段都沒空'
    : boss.value
      ? `選${bossLabel(boss.value)}的人此時段都沒空`
      : '尚無人標記此時段',
)

const selectedLines = computed(() => {
  if (!selected.value) return []
  const { day, hour } = selected.value
  return nicknamesForHourCell(shown.value, day, hour).map(
    (g) => `${formatSlot(slotKey(day, hour, g.minute))}：${g.names.join('、')}`,
  )
})
</script>

<template>
  <div>
    <section v-if="bossOptions.length" class="filter boss-section" aria-label="依王篩選">
      <div class="filter-head">
        <h2>依王篩選</h2>
        <span class="muted">選一隻王，只看有選它的人</span>
      </div>
      <div class="people">
        <button type="button" class="boss" :class="{ on: !boss }" :aria-pressed="!boss" @click="bossPick = ''">
          全部
        </button>
        <button
          v-for="b in bossOptions"
          :key="b.id"
          type="button"
          class="boss"
          :class="{ on: boss === b.id }"
          :aria-pressed="boss === b.id"
          @click="bossPick = b.id"
        >
          {{ b.label }} <small>{{ b.count }}</small>
        </button>
      </div>
    </section>
    <section v-if="members.length" class="filter" :class="{ tight: bossOptions.length }" aria-label="篩選人員">
      <div class="filter-head">
        <h2>顯示人員</h2>
        <span class="muted">已勾選 {{ shownCount }}/{{ accounts.length }}</span>
        <span class="filter-actions">
          <button type="button" :disabled="shownCount === accounts.length" @click="hidden.clear()">全選</button>
          <button
            type="button"
            :disabled="!shown.length"
            @click="hidden = new Set(accounts.map((a) => a.id))"
          >
            全部取消
          </button>
        </span>
      </div>
      <div class="people">
        <label
          v-for="a in accounts"
          :key="a.id"
          class="person"
          :class="{ on: !hidden.has(a.id) }"
          :title="a.characters.join('、')"
        >
          <input type="checkbox" :checked="!hidden.has(a.id)" @change="toggle(a.id)" />
          <span>{{ a.name }}</span>
        </label>
      </div>
      <p v-if="!shown.length" class="muted none">勾選人員後，時間表會顯示他們的空檔。</p>
    </section>
    <div class="week-layout">
      <div class="week-main">
        <AvailabilityGrid
          :members="shown"
          :my-availability="myAvailability"
          :day-labels="dayLabels"
          :empty-text="emptyText"
          @select="selected = $event"
        />
      </div>
      <aside class="week-side">
        <div v-if="selected" class="slot-who">
          <strong>{{ selectedTitle }}</strong>
          <span v-for="line in selectedLines" :key="line">{{ line }}</span>
          <span v-if="!selectedLines.length" class="muted">{{ emptyText }}</span>
        </div>
        <p v-else class="slot-who empty">點左側格子查看誰有空</p>
      </aside>
    </div>
  </div>
</template>

<style scoped>
.filter {
  margin-top: 1.75rem;
}

.filter.tight {
  margin-top: 1.25rem;
}

.boss {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  min-height: 38px;
  padding: 0.3rem 0.9rem;
  border: 1px solid var(--line);
  border-radius: 999px;
  background: var(--bg-panel);
  color: var(--ink-muted);
  font-size: 0.9rem;
}

.boss small {
  font-size: 0.78rem;
  opacity: 0.8;
}

.boss.on {
  border-color: var(--accent);
  background: var(--accent);
  color: #1a1208;
  font-weight: 700;
}

@media (hover: hover) {
  .boss:hover {
    border-color: var(--accent);
  }
}

.filter-head {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.5rem 0.75rem;
  margin-bottom: 0.75rem;
}

h2 {
  font-family: var(--font-display);
  margin: 0;
  font-size: 1.25rem;
}

.filter-head .muted,
.none {
  font-size: 0.88rem;
}

.filter-actions {
  display: flex;
  gap: 0.4rem;
  margin-left: auto;
}

.filter-actions button {
  min-height: 34px;
  padding: 0.25rem 0.85rem;
  border: 1px solid var(--line);
  border-radius: 999px;
  background: transparent;
  color: var(--ink);
  font-size: 0.85rem;
}

.filter-actions button:hover:not(:disabled) {
  border-color: var(--accent);
}

.filter-actions button:disabled {
  opacity: 0.4;
  cursor: default;
}

.people {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
}

.person {
  display: inline-flex;
  align-items: center;
  gap: 0.45rem;
  min-height: 38px;
  max-width: 100%;
  padding: 0.35rem 0.8rem;
  border: 1px solid var(--line);
  border-radius: 999px;
  background: var(--bg-panel);
  color: var(--ink-muted);
  font-size: 0.9rem;
  overflow-wrap: anywhere;
  cursor: pointer;
}

.person.on {
  border-color: var(--accent);
  background: rgba(224, 168, 74, 0.14);
  color: var(--ink);
}

.person input {
  flex: 0 0 auto;
  width: 1rem;
  height: 1rem;
  margin: 0;
  accent-color: var(--accent);
}

.none {
  margin: 0.75rem 0 0;
}
</style>
