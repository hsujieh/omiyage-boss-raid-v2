<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import { initIdentity, useIdentity } from '../composables/useIdentity'
import { findWeek } from '../composables/useWeekData'
import { isAdminId } from '../lib/admin'
import LoginView from './LoginView.vue'
import CharactersView from './CharactersView.vue'
import WeeksView from './WeeksView.vue'
import SurveyView from './SurveyView.vue'
import SettingsView from './SettingsView.vue'
import StatsView from './StatsView.vue'

const route = useRoute()
const { accountId, loggedIn, identityReady } = useIdentity()
void initIdentity()

function param(key: string): string {
  const value = route.query[key]
  return typeof value === 'string' ? value : ''
}

/** 已結束或超出範圍的週會回到週次列表 */
const weekId = computed(() => findWeek(param('week'))?.id ?? '')
const view = computed(() => param('view'))
const fromSurvey = computed(() => param('from') === 'survey')
</script>

<template>
  <main v-if="!identityReady" class="page">
    <p class="muted">載入中…</p>
  </main>
  <template v-else-if="view === 'stats'">
    <StatsView v-if="weekId" :key="weekId" :week-id="weekId" :from-survey="fromSurvey" />
    <WeeksView v-else stats-only />
  </template>
  <LoginView v-else-if="!loggedIn" />
  <CharactersView v-else-if="view === 'characters'" />
  <SettingsView v-else-if="view === 'settings' && isAdminId(accountId)" />
  <SurveyView v-else-if="weekId" :key="weekId" :week-id="weekId" />
  <WeeksView v-else />
</template>
