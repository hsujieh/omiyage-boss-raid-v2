<script setup lang="ts">
import { computed, watch } from 'vue'
import { RouterLink, useRouter } from 'vue-router'
import { useIdentity } from '../composables/useIdentity'
import { membersOf, planOf, responseOf, responsesOf, useWeekData } from '../composables/useWeekData'
import { isAdminId } from '../lib/admin'
import { BOSSES, enabledBosses } from '../lib/bosses'
import { planChanges } from '../lib/manualTeams'
import { screens } from '../router'
import { isFirebaseConfigured } from '../services/week'

/** statsOnly 是純查看統計的週次列表 */
const props = defineProps<{ statsOnly?: boolean }>()

const router = useRouter()
const { accountId, lineName, loggedIn, fromLine, isTestEnv, logoutTest } = useIdentity()
const { weeks, loading, characters, charactersReady, dataError } = useWeekData()

const ready = computed(() => !loading.value && (props.statsOnly || charactersReady.value))
const isAdmin = computed(() => isAdminId(accountId.value))
const missingBosses = computed(() => characters.value.filter((c) => !c.bosses.length).length)

// 還沒有角色時先去建立
watch(
  [charactersReady, () => characters.value.length],
  () => {
    if (!props.statsOnly && charactersReady.value && !characters.value.length && !dataError.value) {
      void router.replace(screens.characters)
    }
  },
  { immediate: true },
)

const rows = computed(() =>
  weeks.map((week) => {
    const mine = props.statsOnly ? undefined : responseOf(week.id, accountId.value)
    const status = mine ? `已填寫 · ${mine.entries.length} 個角色` : ''
    const plan = planOf(week.id)
    const changed = plan && isAdmin.value ? new Set(planChanges(plan, membersOf(week.id)).map((c) => c.accountId)).size : 0
    return {
      week,
      status,
      count: responsesOf(week.id).length,
      locked: !!plan,
      changed,
      to: props.statsOnly ? screens.stats(week.id) : screens.survey(week.id),
      stats: props.statsOnly ? null : screens.stats(week.id),
      action: props.statsOnly || status ? '查看' : '填寫',
    }
  }),
)
</script>

<template>
  <main class="page narrow">
    <header class="page-head fade-up">
      <div>
        <RouterLink v-if="statsOnly" class="back-link" :to="screens.home">
          ← {{ loggedIn ? '回週次列表' : '回登入畫面' }}
        </RouterLink>
        <h1 class="page-title">選擇週次</h1>
        <p v-if="statsOnly" class="page-note">查看統計</p>
      </div>
      <div v-if="!statsOnly" class="account">
        <p class="you">
          你是 <strong>{{ lineName }}</strong>
          <span v-if="fromLine" class="line-tag">LINE</span>
        </p>
        <button v-if="isTestEnv" type="button" class="btn btn-ghost" @click="logoutTest">
          登出
        </button>
      </div>
    </header>

    <div v-if="!isFirebaseConfigured && !statsOnly" class="banner">
      本機模式：資料存在這個瀏覽器。
    </div>
    <p v-if="dataError" class="banner warn">{{ dataError }}</p>
    <p v-if="!ready" class="muted">載入中…</p>

    <template v-else>
      <template v-if="!statsOnly">
        <RouterLink class="manage" :class="{ stacked: isAdmin }" :to="screens.characters">
          <span>
            <strong>我的角色</strong>
            <span class="meta">
              <span>{{ characters.length }} 個角色</span>
              <span v-if="missingBosses" class="alert">{{ missingBosses }} 個還沒設定想打的王</span>
            </span>
          </span>
          <span class="go">管理 ›</span>
        </RouterLink>
        <RouterLink v-if="isAdmin" class="manage" :to="screens.settings">
          <span>
            <strong>管理員設定</strong>
            <span class="meta"><span>開放 {{ enabledBosses().length }}/{{ BOSSES.length }} 隻王</span></span>
          </span>
          <span class="go">設定 ›</span>
        </RouterLink>
        <p class="muted hint">可以先填本週起四週的問卷，每週填一次空檔就好。</p>
      </template>
      <ul class="weeks">
        <li v-for="(row, i) in rows" :key="row.week.id" class="row">
          <RouterLink class="week" :class="{ current: i === 0 }" :to="row.to">
            <span class="info">
              <span class="range">
                <span class="tag">{{ row.week.name }}</span>
                {{ row.week.rangeText }}
              </span>
              <span class="meta">
                <span v-if="!statsOnly" class="status" :class="{ done: !!row.status }">
                  {{ row.status || '未填寫' }}
                </span>
                <span>{{ row.count }} 人已填</span>
                <span v-if="row.locked">分團已鎖定</span>
                <span v-if="row.changed" class="alert">鎖定後 {{ row.changed }} 人有變動</span>
              </span>
            </span>
            <span class="go">{{ row.action }} ›</span>
          </RouterLink>
          <RouterLink
            v-if="row.stats"
            class="stats-link"
            :to="row.stats"
            :aria-label="`查看${row.week.name}統計`"
          >
            統計
          </RouterLink>
        </li>
      </ul>
    </template>
  </main>
</template>

<style scoped>
.narrow {
  max-width: 680px;
}

.who {
  color: var(--accent-soft);
  overflow-wrap: anywhere;
}

.hint {
  margin: 0 0 1rem;
}

.weeks {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 0.75rem;
}

.row {
  display: flex;
  gap: 0.5rem;
}

.stats-link {
  display: flex;
  align-items: center;
  flex: 0 0 auto;
  padding: 0 1rem;
  background: var(--bg-panel);
  border: 1px solid var(--line);
  border-radius: 12px;
  color: var(--ink);
  font-weight: 700;
  text-decoration: none;
  transition: border-color 0.15s ease;
}

.stats-link:hover,
.stats-link:focus-visible {
  border-color: var(--accent);
  color: var(--accent-soft);
}

.week {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  background: var(--bg-panel);
  border: 1px solid var(--line);
  color: var(--ink);
  border-radius: 12px;
  padding: 1rem;
  text-decoration: none;
  transition: border-color 0.15s ease;
}

.week:hover,
.week:focus-visible {
  border-color: var(--accent);
}

.info {
  display: grid;
  gap: 0.4rem;
  min-width: 0;
}

.range {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.4rem 0.6rem;
  font-weight: 700;
  font-size: 1.05rem;
}

.tag {
  font-size: 0.8rem;
  padding: 0.1rem 0.55rem;
  border-radius: 999px;
  border: 1px solid var(--line);
  color: var(--ink-muted);
}

.current .tag {
  background: var(--accent);
  border-color: var(--accent);
  color: #1a1208;
}

.meta {
  display: flex;
  flex-wrap: wrap;
  gap: 0.2rem 0.9rem;
  font-size: 0.85rem;
  color: var(--ink-muted);
}

.status.done {
  color: var(--ok);
}

.go {
  flex: 0 0 auto;
  color: var(--accent-soft);
  font-weight: 700;
}

.manage {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 0.75rem;
  margin-bottom: 1.25rem;
  padding: 0.75rem 1rem;
  border: 1px dashed rgba(232, 238, 247, 0.28);
  border-radius: 12px;
  color: var(--ink);
  text-decoration: none;
}

.manage.stacked {
  margin-bottom: 0.6rem;
}

.manage:hover {
  border-color: var(--accent);
}

.manage .meta {
  margin-top: 0.15rem;
}

.alert {
  color: #f0a0a0;
  font-weight: 700;
}

.account {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  flex-wrap: wrap;
}

.account .btn {
  min-height: 38px;
  padding: 0.4rem 1rem;
  font-size: 0.88rem;
}

.you {
  margin: 0;
  font-size: 0.9rem;
  color: var(--ink-muted);
}

.you strong {
  color: var(--accent-soft);
}

.line-tag {
  margin-left: 0.35rem;
  font-size: 0.68rem;
  font-weight: 700;
  color: #06c755;
  border: 1px solid rgba(6, 199, 85, 0.45);
  border-radius: 999px;
  padding: 0.1rem 0.4rem;
}

</style>
