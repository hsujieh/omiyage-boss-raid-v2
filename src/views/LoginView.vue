<script setup lang="ts">
import { TEST_ADMIN_NAME } from '../lib/admin'
import { computed, ref } from 'vue'
import { RouterLink } from 'vue-router'
import { screens } from '../router'
import { useIdentity } from '../composables/useIdentity'
import { getWeekInfo } from '../lib/week'
import { isFirebaseConfigured } from '../services/week'

const weekInfo = getWeekInfo()
const nickname = ref('')
const formError = ref('')

const {
  identityError,
  lineError,
  isTestEnv,
  enterWithTestName,
  openLineLogin,
} = useIdentity()

const canSubmit = computed(() => nickname.value.trim().length >= 1)

function enterTest() {
  const name = nickname.value.trim()
  if (!name) {
    formError.value = '請輸入名稱'
    return
  }
  if (name.length > 20) {
    formError.value = '名稱請在 20 字以內'
    return
  }
  formError.value = ''
  enterWithTestName(name)
}
</script>

<template>
  <main class="page login-page">
    <section class="panel fade-up">
      <p class="eyebrow">OMIYAGE</p>
      <h1>突襲問卷</h1>
      <p class="muted">本週 {{ weekInfo.rangeText }}</p>
      <p class="muted lead">請先登入，再選擇週次填寫問卷。</p>

      <div v-if="!isFirebaseConfigured" class="banner">
        本機模式：資料存在這個瀏覽器。
      </div>
      <p v-if="identityError" class="banner warn">{{ identityError }}</p>
      <p v-if="lineError" class="banner warn">LINE：{{ lineError }}</p>

      <form v-if="isTestEnv" class="form" @submit.prevent="enterTest">
        <p class="muted tip">本機測試可手打名稱，輸入「{{ TEST_ADMIN_NAME }}」是管理員。正式環境請用 LINE。</p>
        <div class="field">
          <label for="nick">名稱</label>
          <input
            id="nick"
            v-model="nickname"
            type="text"
            maxlength="20"
            placeholder="例如：小明"
            autocomplete="nickname"
          />
        </div>
        <button class="btn btn-primary" type="submit" :disabled="!canSubmit">
          登入
        </button>
        <p v-if="formError" class="err">{{ formError }}</p>
      </form>

      <div v-else class="form">
        <button type="button" class="btn btn-line" @click="openLineLogin">
          LINE 登入
        </button>
      </div>

      <RouterLink class="guest" :to="screens.stats()">不登入，先看統計</RouterLink>
    </section>
  </main>
</template>

<style scoped>
.login-page {
  min-height: 100dvh;
  display: grid;
  place-items: center;
}

.panel {
  width: min(420px, 100%);
  background: var(--bg-panel);
  border: 1px solid var(--line);
  border-radius: 16px;
  padding: 1.75rem;
  box-shadow: var(--shadow);
}

.panel > .eyebrow {
  margin: 0;
  color: var(--accent-soft);
  font-weight: 800;
  letter-spacing: 0.08em;
}

h1 {
  font-family: var(--font-display);
  margin: 0.2rem 0 0.35rem;
  font-size: 1.85rem;
}

.panel > .lead {
  margin: 0.85rem 0 1.1rem;
}

.form {
  display: grid;
  gap: 0.9rem;
}

.tip {
  margin: 0;
  font-size: 0.88rem;
}

.btn-line {
  background: #06c755;
  color: #fff;
  border: none;
}

.panel > p {
  margin: 0;
}

.guest {
  display: block;
  margin-top: 1.25rem;
  padding: 0.5rem 0;
  text-align: center;
  font-size: 0.9rem;
  color: var(--ink-muted);
}

.guest:hover {
  color: var(--accent-soft);
}

.err {
  margin: 0;
  color: var(--danger);
  font-size: 0.9rem;
}
</style>
