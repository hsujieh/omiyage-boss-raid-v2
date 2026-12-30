<script setup lang="ts">
import { computed, onUnmounted } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import SurveyStats from '../components/SurveyStats.vue'
import TeamAssignment from '../components/TeamAssignment.vue'
import WeekBoard from '../components/WeekBoard.vue'
import { dropDraft, peekDraft } from '../composables/surveyDraft'
import { findWeek, membersOf, planOf, useWeekData } from '../composables/useWeekData'
import { useIdentity } from '../composables/useIdentity'
import { screens } from '../router'

const props = defineProps<{
  weekId: string
  fromSurvey?: boolean
}>()

const router = useRouter()
const { accountId, loggedIn } = useIdentity()
const { loading, dataError } = useWeekData()
const week = findWeek(props.weekId)!
const members = computed(() => membersOf(props.weekId))
const plan = computed(() => planOf(props.weekId))
const myIds = computed(() => members.value.filter((m) => m.accountId === accountId.value).map((m) => m.id))

const back = computed(() => {
  if (!loggedIn.value) return { to: screens.stats(), label: '切換週次' }
  if (props.fromSurvey) return { to: screens.survey(props.weekId), label: '回問卷' }
  return { to: screens.home, label: '切換週次' }
})

const TABS = [
  { id: 'teams', label: '自動分團' },
  { id: 'grid', label: '時間表' },
  { id: 'stats', label: '統計' },
] as const
type TabId = (typeof TABS)[number]['id']

const route = useRoute()
const tab = computed<TabId>(() => TABS.find((t) => t.id === route.query.tab)?.id ?? 'teams')

function selectTab(id: TabId) {
  if (id !== tab.value) void router.replace({ path: '/', query: { ...route.query, tab: id } })
}

function onTabKey(e: KeyboardEvent) {
  const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
  if (!step) return
  e.preventDefault()
  const i = TABS.findIndex((t) => t.id === tab.value)
  const next = TABS[(i + step + TABS.length) % TABS.length].id
  selectTab(next)
  document.getElementById(`tab-${next}`)?.focus()
}

const removeGuard = router.beforeEach((to) => {
  const draft = peekDraft()
  if (!draft) return true
  if (
    to.query.view === 'stats' &&
    to.query.week === route.query.week
  ) {
    return true
  }
  if (!to.query.view && to.query.week === draft.weekId) {
    return true
  }
  if (loggedIn.value && draft.dirty && !confirm('問卷還沒送出，確定要離開嗎？')) return false
  dropDraft()
  return true
})
onUnmounted(removeGuard)
</script>

<template>
  <main class="page">
    <header class="page-head fade-up">
      <div>
        <RouterLink class="back-link" :to="back.to">← {{ back.label }}</RouterLink>
        <h1 class="page-title">分團與統計</h1>
        <p class="page-note">
          <strong class="week">{{ week.name }} {{ week.rangeText }}</strong>
        </p>
      </div>
    </header>

    <p v-if="dataError" class="banner warn">{{ dataError }}</p>
    <p v-if="loading" class="muted">載入中…</p>
    <template v-else>
      <div class="tabs" role="tablist" aria-label="分團與統計" @keydown="onTabKey">
        <button
          v-for="t in TABS"
          :id="`tab-${t.id}`"
          :key="t.id"
          type="button"
          role="tab"
          class="tab"
          :class="{ on: tab === t.id }"
          :aria-selected="tab === t.id"
          aria-controls="tab-panel"
          :tabindex="tab === t.id ? 0 : -1"
          @click="selectTab(t.id)"
        >
          {{ t.label }}
        </button>
      </div>
      <div id="tab-panel" role="tabpanel" :aria-labelledby="`tab-${tab}`">
        <TeamAssignment
          v-show="tab === 'teams'"
          :week-id="weekId"
          :members="members"
          :plan="plan"
          :day-labels="week.dayLabels"
          :my-ids="myIds"
        />
        <WeekBoard
          v-show="tab === 'grid'"
          :members="members"
          :my-id="accountId"
          :day-labels="week.dayLabels"
        />
        <SurveyStats v-if="tab === 'stats'" :members="members" />
      </div>
    </template>
  </main>
</template>

<style scoped>
.week {
  color: var(--accent-soft);
}

.tabs {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 4px;
  max-width: 480px;
  padding: 4px;
  background: var(--bg-panel);
  border: 1px solid var(--line);
  border-radius: 999px;
}

.tab {
  min-height: 40px;
  border: 0;
  border-radius: 999px;
  background: transparent;
  color: var(--ink-muted);
  font-weight: 700;
  white-space: nowrap;
  transition:
    background 0.15s ease,
    color 0.15s ease;
}

.tab:hover {
  color: var(--ink);
}

.tab.on {
  background: var(--accent);
  color: #1a1208;
}
</style>
