import { createRouter, createWebHistory, type RouteLocationRaw } from 'vue-router'
import HomeView from '../views/HomeView.vue'

/**
 * 畫面切換放在查詢參數，重新整理時 GitHub Pages 不會 404。
 * `/` 依登入狀態顯示登入頁或週次列表。
 */
export const screens = {
  home: { path: '/' } as RouteLocationRaw,
  characters: { path: '/', query: { view: 'characters' } } as RouteLocationRaw,
  settings: { path: '/', query: { view: 'settings' } } as RouteLocationRaw,
  stats: (weekId?: string, from?: 'survey'): RouteLocationRaw => ({
    path: '/',
    query: {
      view: 'stats',
      ...(weekId ? { week: weekId } : {}),
      ...(from ? { from } : {}),
    },
  }),
  survey: (weekId: string): RouteLocationRaw => ({
    path: '/',
    query: { week: weekId },
  }),
}

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    { path: '/', name: 'home', component: HomeView },
    { path: '/:pathMatch(.*)*', redirect: (to) => ({ path: '/', query: to.query }) },
  ],
  scrollBehavior: (to, from) => {
    // 同一頁切換頁籤時不捲回頂端
    const { tab: a, ...rest } = to.query
    const { tab: b, ...prev } = from.query
    if (a !== b && JSON.stringify(rest) === JSON.stringify(prev)) return false
    return { top: 0 }
  },
})

export default router
