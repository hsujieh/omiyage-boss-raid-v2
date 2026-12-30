import { testAccountId } from './identity'
import { isLocalDevHost } from './line'

/** 管理員帳號。目前只在畫面上控制權限 */
const ADMIN_IDS = ['line:Ubfb6b3a1bd1fff6608c409c8d7f06d49']

/** 本機測試用的管理員名稱 */
export const TEST_ADMIN_NAME = 'Jie'

export function isAdminId(accountId: string): boolean {
  if (!accountId) return false
  if (isLocalDevHost()) return accountId === testAccountId(TEST_ADMIN_NAME)
  return ADMIN_IDS.includes(accountId)
}
