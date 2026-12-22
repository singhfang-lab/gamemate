# GameMate AI

手机架在游戏屏幕旁边，AI 看着画面、听你说话，像朋友一样陪你玩。纯网页，没有服务器：手机用 WebRTC 直接连 Google 的 Gemini Live Duplex 1。

- Gemini API Key 由使用者在页面里填，只存在自己的浏览器里，只发给 Google。
- 这是个人原型。要给别人用，得加一个服务器来保管 Key。
- 预算 5 美元，按每分钟 $0.105 加后台思考估算，不含超出免费额度的搜索。以 Google 账单为准。

人设在 `src/prompt.js`。改完运行 `npm install && npm run build && npm test`，把 `app.js` 一起提交。
