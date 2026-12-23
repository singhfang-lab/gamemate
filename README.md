# GameMate AI

手机架在游戏屏幕旁边，AI 看着画面、听你说话，像朋友一样陪你玩。纯网页，没有服务器：手机用 WebRTC 直接连 Google 的 Gemini Live Duplex 1。

- Gemini API Key 由使用者在页面里填，只存在自己的浏览器里，只发给 Google。
- 这是个人原型。要给别人用，得加一个服务器来保管 Key。
- 没有花费上限。页面上的花费按每分钟 $0.105 加后台思考估算，不含超出免费额度的搜索。以 Google 账单为准。

人设在 `src/prompt.js`。改完运行 `npm install && npm run build && npm test`，把 `app.js` 一起提交。

## 攻略
- `guides/index.json` 登记预设的游戏，`guides/gta6/` 是 GTA6 攻略库（多个公开来源核对、自己的话重写，各文件末尾有来源和缺口）。`00-core.md` 是开局就交给她的精华版。
- 她问具体问题时，页面从攻略库挑出相关的几页（`src/pages.js`），连同当前画面交给 `gemini-helium`，不够再上网查。没预设的游戏第一次玩时联网整理，在手机里存 7 天。
- 加新游戏：建 `guides/<id>/` 并在 `index.json` 登记，再运行 `npm run build`。

## 两种实时模型
在首页设置里切换，下次开始时生效。
- `duplex`（gemini-live-duplex-1）：按时长收费，约 $6.3/小时。
- `live1`（gemini-live-1）：按用量收费。画面由 `src/eyes.js` 每 2.5 秒发一张，不动时每 10 秒一张；每 8 分钟左右趁安静换一通新的，控制上文长度。

通话界面右下角是这一局的估算花费，设置里有两种模型各自的累计和每小时均价。

## 角色和共同记忆
- `src/prompt.js`：她是谁、怎么相处。
- `src/bond.js`：`Bond` 每 6 分钟和每局结束时把新对话浓缩成几条共同记忆（localStorage 的 `gamemate.bond`）；`Pace` 按玩家接不接话，调整她主动开口后歇多久（20–120 秒），叫她安静就停 3 分钟。
- 设置里的“复制”会带上这些记忆和接话次数，“清除聊天记录”会一起删掉。
