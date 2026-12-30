# OMIYAGE 突襲問卷（V2）

Artale 工會 **OMIYAGE** 每週問卷：在角色上設定想打的王，每週勾有空時段，再看分團與統計。角色綁在帳號下，不用每週重建。

V1 舊站仍在 `../V1/`，資料與網址分開。V2 使用 `guilds/omiyage-v2/...`。

## 本機開發

```bash
cd V2
npm install
npm run dev
```

本機 `localhost` 不走 LINE，在登入畫面手打名稱即可。

## 上線

- 網址：https://hsujieh.github.io/omiyage-boss-raid-v2/
- LINE 連結：https://liff.line.me/2011790778-kNlR8fCn

更新正式站（會讀取本機 `.env`，並推到 `gh-pages` 分支）：

```bash
npm run deploy
```

## 使用方式

1. 打開網站先看到登入畫面。本機手打名稱登入；正式環境按「LINE 登入」。不登入也能查看各週統計
2. 第一次登入先建立角色：選職業、填等級、依志願排序想打的王。之後從週次列表上方的「我的角色」管理
3. 登入後看到包含本週共四週的列表，選一週進入問卷
4. 勾選這週參加的角色與是否使用突襲卷，再填一次空檔後按「送出」。空檔每格顯示有選同一隻王且有空的人數，可切換單看某一隻王或看全部；點一下整點、兩下半點、三下取消，選到的格子會顯示勾勾與時間。之後可按「修改」再「更新」，或按「這週不參加」
5. 勾選突襲卷的角色該週最多參加兩團。自動分團只在有人落單時，才會用突襲卷找一個人多打一團補位
6. 從問卷頁的「查看統計」或週次列表的「統計」進入獨立的統計頁，用頁籤切換「自動分團」、「時間表」與「統計」，時間表可依王或人員篩選。分團不設人數下限，一個人也能成團
7. 管理員可按「編輯分團」手動調整並鎖定該週分團，鎖定後有人變動會在網站上提醒管理員。管理員名單在 `src/lib/admin.ts`，本機用「Jie」登入
8. 管理員可從週次列表的「管理員設定」開關每隻王，並調整每團人數上限

## 資料

- 帳號、角色長期保留
- 每週二只清掉已結束週的問卷，預先填好的未來週保留
- 刪除角色會把該角色從各週問卷移除

Firebase 與 LINE 設定方式與 V1 相同，但 `VITE_GUILD_ID` 請用 `omiyage-v2`，且不要部署覆蓋 V1。

## LINE 通知

分團鎖定後有影響分團的變動，約一分鐘後由 `worker/` 的 Cloudflare Worker 推播給管理員。連續修改會合併成一則，同一項變動不重複通知，每天最多 20 則。

- 前端設定 `VITE_NOTIFY_URL`
- LINE 的 Channel access token 存在 Cloudflare secret `LINE_CHANNEL_ACCESS_TOKEN`，更換時執行 `cd worker && npx wrangler secret put LINE_CHANNEL_ACCESS_TOKEN`
- 更新後端：`cd worker && npm install && npm run deploy`
