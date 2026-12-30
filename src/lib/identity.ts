import { fetchLineProfileIfLoggedIn, isLiffUsable, isLocalDevHost } from './line'

const TEST_NAME_KEY = 'omiyage-v2-test-name'

/** Firestore 文件 ID 不能含斜線 */
export function testAccountId(name: string): string {
  return `test:${name.trim().replace(/\//g, '／')}`
}

export function getSavedTestName(): string | null {
  return localStorage.getItem(TEST_NAME_KEY)
}

export function saveTestName(name: string): void {
  localStorage.setItem(TEST_NAME_KEY, name.trim())
}

export function clearTestName(): void {
  localStorage.removeItem(TEST_NAME_KEY)
}

export interface Identity {
  accountId: string
  lineName: string
  fromLine: boolean
  loggedIn: boolean
  lineError?: string
}

/**
 * 只有已完成 LINE 登入，或本機測試暱稱，才算登入。
 * 不自動呼叫 liff.login，避免未登入就跳出 LINE 400。
 */
export async function resolveIdentity(): Promise<Identity> {
  if (isLiffUsable) {
    try {
      const profile = await fetchLineProfileIfLoggedIn()
      if (profile) {
        return {
          accountId: `line:${profile.userId}`,
          lineName: profile.displayName,
          fromLine: true,
          loggedIn: true,
        }
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      console.warn('LINE 狀態讀取失敗', e)
      return {
        accountId: '',
        lineName: '',
        fromLine: false,
        loggedIn: false,
        lineError: msg,
      }
    }
  }

  const testName = isLocalDevHost() ? getSavedTestName() : null
  if (testName) {
    return {
      accountId: testAccountId(testName),
      lineName: testName,
      fromLine: false,
      loggedIn: true,
    }
  }

  return {
    accountId: '',
    lineName: '',
    fromLine: false,
    loggedIn: false,
  }
}

export { isLiffUsable }
