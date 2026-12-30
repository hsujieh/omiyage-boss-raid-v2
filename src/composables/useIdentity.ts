import { ref } from 'vue'
import {
  clearTestName,
  resolveIdentity,
  saveTestName,
  testAccountId,
  type Identity,
} from '../lib/identity'
import { isLocalDevHost, isLiffUsable, startLineLogin } from '../lib/line'

/** 全站共用的登入狀態 */
const accountId = ref('')
const lineName = ref('')
const fromLine = ref(false)
const loggedIn = ref(false)
const identityReady = ref(false)
const identityError = ref('')
const lineError = ref('')

let initPromise: Promise<void> | null = null

function apply(id: Identity) {
  accountId.value = id.accountId
  lineName.value = id.lineName
  fromLine.value = id.fromLine
  loggedIn.value = id.loggedIn
}

export function initIdentity(): Promise<void> {
  if (!initPromise) {
    initPromise = (async () => {
      try {
        const id = await resolveIdentity()
        apply(id)
        if (id.lineError) lineError.value = id.lineError
      } catch (e) {
        identityError.value = e instanceof Error ? e.message : '身分初始化失敗'
      } finally {
        identityReady.value = true
      }
    })()
  }
  return initPromise
}

function enterWithTestName(name: string) {
  const trimmed = name.trim()
  if (!trimmed || !isLocalDevHost()) return
  saveTestName(trimmed)
  apply({
    accountId: testAccountId(trimmed),
    lineName: trimmed,
    fromLine: false,
    loggedIn: true,
  })
}

async function openLineLogin() {
  lineError.value = ''
  try {
    await startLineLogin()
  } catch (e) {
    lineError.value = e instanceof Error ? e.message : 'LINE 登入失敗'
  }
}

function logoutTest() {
  clearTestName()
  apply({ accountId: '', lineName: '', fromLine: false, loggedIn: false })
}

export function useIdentity() {
  return {
    accountId,
    lineName,
    fromLine,
    loggedIn,
    identityReady,
    identityError,
    lineError,
    isLiffConfigured: isLiffUsable,
    isTestEnv: isLocalDevHost(),
    enterWithTestName,
    openLineLogin,
    logoutTest,
  }
}
