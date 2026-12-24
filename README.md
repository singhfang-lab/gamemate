# GameMate 正式版

手机架在屏幕旁，AI 看着画面陪玩、聊天、查攻略。

## 怎么分工
- **嘴**：通义实时语音模型（经 API易）。手机的声音先到我们的服务器，再由服务器转给模型（`server/voice.js`），Key 不出服务器；时长用完服务器直接断线。默认声音是带台湾腔的 Qiao，`VOICES` 可改，用户在设置里可切换。
- **眼**：手机约 5 秒发一张图给服务器，由便宜的模型看懂；画面不存。
- **专家**：玩家说完一句，服务器判断要不要查攻略。先查库里的，没有再联网，还没有就说不确定。
- **记忆、时长、付款**：都在服务器（Postgres）。时长按服务器的钟扣，手机报的不作数。

## 本机跑
需要 Node 22 和 Postgres。没配邮件时，登录码会打印在终端里。

    npm install && npm run build
    createdb gamemate_test
    DATABASE_URL=... AI_API_KEY=... npm start
    TEST_DATABASE_URL=... npm test            # 会清空这个测试库
    CAM=画面.mjpeg node test/phone.e2e.mjs zh-CN   # 另需 gamemate_e2e_zh / _en 两个库

## 上线
用 `Dockerfile`，构建参数 `OPERATOR`（运营主体）和 `SUPPORT_EMAIL` 必填。先只开一个实例：正在玩的那一局的画面状态在内存里。

| 变量 | 说明 |
|---|---|
| ORIGIN | 网站地址，如 https://play.example.com，必须 HTTPS |
| DATABASE_URL | Postgres |
| APP_SECRET | 随机长串。换掉会让所有人重新登录，也会让“已领过试用”的记录失效 |
| AI_API_KEY | API易 的 Key（语音、看画面、查攻略共用） |
| RESEND_API_KEY、MAIL_FROM | 发登录码 |
| （不配 RESEND_API_KEY） | 公开内测：任何邮箱直接登录，付款是模拟的，全站每天 AI 花费上限 `DAY_USD`（默认 5 美元） |
| VOICES | 可选的声音，第一个是默认。默认 `Qiao,Angel,Tina,Momo` |
| SUPPORT_EMAIL、ADMINS、TESTERS | 联系邮箱、后台账号、可用模拟付款的账号 |
| FREE_USD_PER_DAY | 每天免费试用的总成本上限，默认 30 |
| TRUST_PROXIES | 前面有几层代理，默认 1 |

正式环境里，模拟付款只对 `TESTERS` 开放，别人点购买会看到“即将开放”。

## 接真实付款
在 `server/pay.js` 照 `mock` 写一个 `checkout()` 和 `verify()`。入账、重复通知、退款、续费都已有。要另外处理：同一个人同时付了两次包月时退掉一次；注销前先在支付平台停掉续费。

## 改攻略
改 `guide/gta6/*.md` → `npm run build` → `node guide/embed.mjs`（要 Key）→ `node guide/exam.mjs`（200 题考试，花费约 2 美元）。

## 每小时成本（估算，上线前必须用真账单替换）
| | 省 | 一般 | 多 | 依据 |
|---|---|---|---|---|
| 语音 | 0.4 | 0.9 | 2.0 | 官网单价推算，未实测 |
| 看画面 | 0.15 | 0.3 | 0.4 | 单张图的用量实测过，张数按最多每 5 秒一张 |
| 判断和查攻略 | 0.15 | 0.4 | 0.8 | 实测平均每次 0.0069 美元 × 20/60/120 句 |
| 记忆、换线 | 0.03 | 0.05 | 0.1 | 估 |
| 合计 | 0.7 | 1.65 | 3.3 | |

价格都在 `server/config.js`。后台 `/admin` 会列出每一局每小时的成本。

## 还没验证的
- 真实语音通话（开发机发不出 WebSocket；上线后管理员打开 `/api/admin/voicetest` 自检）
- 联网查资料、真实邮件、真实付款
- 攻略最后一批改动后的考试没有重跑
- 协议和隐私政策是草稿，要律师看过
