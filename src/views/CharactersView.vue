<script setup lang="ts">
import { ref } from 'vue'
import { RouterLink } from 'vue-router'
import CharacterPanel from '../components/CharacterPanel.vue'
import { useIdentity } from '../composables/useIdentity'
import { useWeekData } from '../composables/useWeekData'
import { isAdminId } from '../lib/admin'
import type { CharacterInput } from '../lib/survey'
import { screens } from '../router'
import { deleteCharacter, saveCharacter } from '../services/week'

const { accountId, lineName } = useIdentity()
const { characters, charactersReady, dataError } = useWeekData()
const busy = ref(false)
const error = ref('')

async function run(task: () => Promise<unknown>, fallback: string) {
  busy.value = true
  error.value = ''
  try {
    await task()
  } catch (e) {
    error.value = e instanceof Error ? e.message : fallback
  } finally {
    busy.value = false
  }
}

function onSave(payload: CharacterInput) {
  void run(() => saveCharacter(accountId.value, payload), '儲存角色失敗')
}

function onRemove(id: string) {
  if (!confirm('刪除這個角色？這個角色也會從各週的問卷中移除。')) return
  void run(() => deleteCharacter(accountId.value, id), '刪除角色失敗')
}
</script>

<template>
  <main class="page narrow">
    <header class="page-head fade-up">
      <div>
        <RouterLink class="back-link" :to="screens.home">← 回週次列表</RouterLink>
        <h1 class="page-title">我的角色</h1>
        <p class="page-note">每個角色設定好想打的王，之後每週都會沿用。</p>
      </div>
      <RouterLink v-if="charactersReady && !characters.length && isAdminId(accountId)" class="btn btn-ghost admin-link" :to="screens.settings">
        管理員設定
      </RouterLink>
    </header>

    <p v-if="error || dataError" class="banner warn">{{ error || dataError }}</p>

    <CharacterPanel
      :line-name="lineName"
      :characters="characters"
      :ready="charactersReady"
      :busy="busy"
      :error="error"
      @save="onSave"
      @remove="onRemove"
    />

    <RouterLink v-if="characters.length" class="btn btn-primary stats-link" :to="screens.home">
      去選週次填問卷
    </RouterLink>
  </main>
</template>

<style scoped>
.narrow {
  max-width: 680px;
}

.admin-link {
  text-decoration: none;
}

.stats-link {
  display: flex;
  width: fit-content;
  margin: 1.75rem auto 0;
  text-decoration: none;
}
</style>
