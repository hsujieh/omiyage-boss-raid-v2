/** V2 站點；與 V1 的 omiyage 分開，避免清到舊資料 */
export const GUILD_ID =
  (import.meta.env.VITE_GUILD_ID as string | undefined)?.trim() || 'omiyage-v2'
