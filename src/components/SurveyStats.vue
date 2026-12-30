<script setup lang="ts">
import { computed } from 'vue'
import type { Member } from '../types'
import { BOSSES, bossRank } from '../lib/bosses'
import { formatSlot, topSlots } from '../lib/slots'
import { perAccount } from '../lib/survey'

const props = defineProps<{
  members: Member[]
}>()

const filled = computed(() =>
  props.members.filter((m) => m.availability.length > 0 || m.bosses.length > 0),
)

const bossStats = computed(() =>
  BOSSES.map((boss) => {
    const ranked = filled.value
      .map((member) => {
        const rank = bossRank(member.bosses, boss.id)
        return rank ? { nickname: member.nickname, rank } : null
      })
      .filter((row): row is { nickname: string; rank: number } => !!row)
      .sort((a, b) => a.rank - b.rank || a.nickname.localeCompare(b.nickname, 'zh-Hant'))

    const first = ranked.filter((row) => row.rank === 1)
    const others = ranked.filter((row) => row.rank > 1)

    return {
      ...boss,
      firstCount: first.length,
      totalCount: ranked.length,
      first,
      others,
    }
  })
    .filter((item) => item.totalCount > 0)
    .sort(
      (a, b) =>
        b.firstCount - a.firstCount ||
        b.totalCount - a.totalCount ||
        a.label.localeCompare(b.label, 'zh-Hant'),
    ),
)

const people = computed(() => perAccount(filled.value))
const names = computed(() =>
  [...people.value].sort((a, b) => a.nickname.localeCompare(b.nickname, 'zh-Hant')),
)
const tops = computed(() => topSlots(people.value, 5))

function namesWithRank(rows: { nickname: string; rank: number }[]): string {
  if (!rows.length) return '—'
  return rows.map((row) => `${row.nickname}（第${row.rank}）`).join('、')
}
</script>

<template>
  <section class="stats fade-up">
    <h2>統計</h2>
    <p class="muted">{{ people.length }} 人已填，共 {{ filled.length }} 個角色</p>

    <div class="block filled">
      <h3>已填寫的人</h3>
      <ul v-if="names.length" class="people">
        <li v-for="p in names" :key="p.id">{{ p.nickname }}</li>
      </ul>
      <p v-else class="muted">尚無人填寫</p>
    </div>

    <div class="blocks">
      <div class="block">
        <h3>王的意向</h3>
        <p v-if="!bossStats.length" class="muted">還沒有人填寫</p>
        <ul v-else class="boss-list">
          <li v-for="item in bossStats" :key="item.id">
            <div class="row">
              <span>{{ item.label }}</span>
              <strong>第一志願 {{ item.firstCount }}</strong>
            </div>
            <p class="names">第一志願：{{ namesWithRank(item.first) }}</p>
            <p class="names">其他志願：{{ namesWithRank(item.others) }}</p>
          </li>
        </ul>
      </div>

      <div class="col">
        <div class="block">
          <h3>熱門時段</h3>
          <p v-if="!tops.length" class="muted">還沒有人標記空檔</p>
          <ol v-else>
            <li v-for="item in tops" :key="item.slot">
              <span>{{ formatSlot(item.slot) }}</span>
              <strong>{{ item.count }} 人</strong>
            </li>
          </ol>
        </div>

        <div class="block">
          <h3>參加的角色</h3>
          <p class="names">
            {{ filled.length ? filled.map((m) => m.nickname).join('、') : '尚無人填寫' }}
          </p>
        </div>
      </div>

    </div>
  </section>
</template>

<style scoped>
.stats {
  margin-top: 1.75rem;
}

.stats h2 {
  font-family: var(--font-display);
  margin: 0 0 0.25rem;
  font-size: 1.25rem;
}

.stats > .muted {
  margin: 0 0 1rem;
}

.blocks,
.col {
  display: grid;
  gap: 0.75rem;
  align-content: start;
}

.blocks > * {
  min-width: 0;
}

@media (min-width: 800px) {
  .blocks {
    grid-template-columns: 3fr 2fr;
    align-items: start;
  }
}

.block {
  padding: 0.9rem 1rem;
  background: var(--bg-panel);
  border: 1px solid var(--line);
  border-radius: 12px;
}

.filled {
  margin-bottom: 0.75rem;
}

.people {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-wrap: wrap;
  gap: 0.45rem;
}

.people li {
  max-width: 100%;
  padding: 0.2rem 0.75rem;
  border: 1px solid var(--line);
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.05);
  font-size: 0.92rem;
  overflow-wrap: anywhere;
}

.block > .muted {
  margin: 0;
}

.boss-list li + li {
  padding-top: 0.55rem;
  border-top: 1px solid var(--line);
}

.block h3 {
  margin: 0 0 0.6rem;
  font-size: 1rem;
}

.boss-list,
ol {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 0.55rem;
}

.row,
ol li {
  display: flex;
  justify-content: space-between;
  gap: 0.75rem;
}

.names {
  margin: 0.15rem 0 0;
  color: var(--ink-muted);
  font-size: 0.88rem;
  overflow-wrap: anywhere;
}

strong {
  color: var(--accent-soft);
  font-variant-numeric: tabular-nums;
}
</style>
