const en = {
  tagline: 'Your AI Gaming Companion', settings: 'Settings',
  hello: 'Hi, I’m here!\nProp your phone beside you. I’ll see what you’re playing, chat with you and help you get better.',
  back: 'Welcome back!\nPoint me at your screen and we’ll pick up where we left off.',
  start: 'Start', starting: 'Connecting', startHint: 'I’ll recognize the game myself',
  f1: 'Knows your game', f1s: 'Nothing to pick', f2: 'Live voice', f2s: 'Talk while you play', f3: 'Game guides', f3s: 'Tips, builds, routes',
  popular: 'Popular games', more: 'More', chapter: (n) => `Chapter ${n}`,
  playing: 'With you', looking: 'Looking at your screen…', detected: 'Playing', watching: 'Live',
  reconnecting: 'Reconnecting…', lostVideo: 'I lost the picture. End and start again',
  plan: 'Next up', bar: 'Just talk. Interrupt me anytime', barMuted: 'Your mic is off',
  mic: 'Microphone', sound: 'Her voice', end: 'End', split: 'Resize video and chat',
  consentTitle: 'Before we start', consent1: 'While we play, your microphone and camera view are sent live to Google, whose AI powers GameMate. We don’t record audio or keep pictures; chat text is kept in your account.',
  consent2: 'GameMate is an AI and can get things wrong. Keep other people out of the shot.', no: 'Not now', yes: 'Agree and start',
  mailLabel: 'Your email', mailTitle: 'Sign in to start', mailNote: 'New here? You get 30 free minutes. We’ll email you a 6-digit code.', send: 'Send code', codeTitle: 'Enter the 6-digit code', codeNote: (m) => `Sent to ${m}. It works for 10 minutes.`, enter: 'Sign in', other: 'Use another email', again: 'Send again',
  agree1: 'I’m 18 or older', agree2a: 'I agree to the ', terms: 'Terms', and: ' and ', privacyLink: 'Privacy Policy',
  close: 'Done', account: 'Account', time: 'Time left', until: (d) => `Some of it expires ${d}`, plans: 'Get more time', packs: 'One-time', monthly: 'Monthly', hours: (n) => `${n} hours`, validDays: (n) => `Good for ${n} days. No renewal.`, renews: 'Every month until you cancel. Unused hours don’t carry over.', perHour: (p) => `${p}/hour`, soon: 'Payments open soon', test: 'Test mode: no money is taken',
  subOn: (d) => `Renews ${d}`, subOff: (d) => `Ends ${d}, won’t renew`, cancelSub: 'Cancel renewal', keepSub: 'Keep renewal', thanks: 'Added. Have fun!', payFail: 'The payment didn’t go through. Nothing was charged.',
  records: 'Chats and memory', view: 'View', remembers: 'What I remember', nothing: 'Nothing yet', download: 'Download my data', forget: 'Forget our chats', forgetAsk: 'Forget everything? Tap again', forgot: 'Forgotten', deleteMe: 'Delete account', deleteAsk: 'This deletes your account, chats, memory and remaining time for good. Type your email to confirm.', delete: 'Delete for good', signOut: 'Sign out',
  problem: 'Report a problem', problemHint: 'What went wrong?', sendIt: 'Send', sent: 'Sent. Thank you.', privacy: 'Chats are kept for 90 days. We don’t record audio or keep pictures.',
  min: (n) => `${n} min`, sec: (n) => `${n} sec`,
  empty: 'You’re out of time. Add more to keep playing.', email: 'Check the email address.', code: 'That code is wrong or expired.', agree: 'Tick both boxes first.', slow_down: 'Too fast. Wait a minute and try again.', mail: 'Couldn’t send the email. Try again.', voice: 'The voice line isn’t available right now. Try again in a moment.', busy: 'Too many people right now. Try again in a minute.', trial_full: 'Free trials are full for today. Try again tomorrow.', moved: 'You started playing on another device.', server: 'Something broke on our side. Try again.', subscribed: 'You already have a monthly plan.', soonErr: 'Payments open soon.', cancel_first: 'Cancel your renewal first.', rtc: 'Couldn’t reach the voice line. Try another network.',
  rest: 'You’ve been playing for 2 hours. Stretch a bit? By the way, I’m an AI.', low: (n) => `About ${n} min left`, care: 'If you might hurt yourself or are in danger, please contact your local emergency number or someone you trust right now. I’m an AI and can’t get help to you.',
  denied: 'I need the camera and microphone. Allow them in your browser settings.', nodevice: 'No camera or microphone found.',
  insecure: 'Open this page over HTTPS to use the camera.', offline: 'Couldn’t connect. Check your internet and try again.',
  dropped: 'The connection dropped. Start again and we’ll pick up where we left off.',
};
const zh = {
  tagline: '你的 AI 游戏搭子', settings: '设置',
  hello: 'Hi！我在啦～\n把手机放在旁边，我会自动看你在玩什么游戏，陪你聊天、实时指导，一起变强！',
  back: '你回来啦～\n把镜头对准屏幕，我们接着玩！',
  start: '开始陪玩', starting: '连接中', startHint: '打开摄像头，自动识别游戏',
  f1: '自动识别游戏', f1s: '无需手动选择', f2: '实时语音陪玩', f2s: '边玩边聊', f3: '游戏攻略指导', f3s: '技巧 · 出装 · 路线',
  popular: '热门支持游戏', more: '更多', chapter: (n) => `第 ${n} 章`,
  playing: '陪玩中', looking: '正在看你的屏幕…', detected: '检测到', watching: '实时识别中',
  reconnecting: '重新连接中…', lostVideo: '画面断了，结束后重新开始一次',
  plan: '当前建议', bar: '随时打断我，直接说就行～', barMuted: '你的麦克风已关闭',
  mic: '麦克风', sound: '她的声音', end: '结束', split: '调节画面和文字的比例',
  consentTitle: '开始之前', consent1: '陪玩时，你的麦克风声音和摄像头画面会实时发送给 Google，由它的 AI 驱动 GameMate。我们不录音、不存画面，聊天文字存在你的账户里。',
  consent2: 'GameMate 是 AI，可能会说错。请不要让其他人入镜。', no: '暂不', yes: '同意并开始',
  mailLabel: '你的邮箱', mailTitle: '登录后开始', mailNote: '新用户送 30 分钟。我们会发一个 6 位登录码到你的邮箱。', send: '发送登录码', codeTitle: '输入 6 位登录码', codeNote: (m) => `已发到 ${m}，10 分钟内有效`, enter: '登录', other: '换个邮箱', again: '重新发送',
  agree1: '我已满 18 岁', agree2a: '我同意', terms: '用户协议', and: '和', privacyLink: '隐私政策',
  close: '好了', account: '账户', time: '剩余时长', until: (d) => `其中一部分 ${d} 到期`, plans: '增加时长', packs: '时长包', monthly: '包月', hours: (n) => `${n} 小时`, validDays: (n) => `${n} 天内有效，不自动续费`, renews: '每月自动续费，可随时取消。没用完的不累积到下月', perHour: (p) => `每小时 ${p}`, soon: '支付即将开放', test: '测试模式，不会真的扣钱',
  subOn: (d) => `${d} 自动续费`, subOff: (d) => `${d} 到期，不再续费`, cancelSub: '取消续费', keepSub: '恢复续费', thanks: '时长已到账，玩得开心！', payFail: '没有付成功，也没有扣钱。',
  records: '聊天和记忆', view: '查看', remembers: '我记得的事', nothing: '还没有', download: '下载我的数据', forget: '清除聊天和记忆', forgetAsk: '真的全部忘掉？再点一次', forgot: '已清除', deleteMe: '注销账户', deleteAsk: '账户、聊天、记忆和剩余时长都会永久删除。输入你的邮箱确认。', delete: '永久删除', signOut: '退出登录',
  problem: '反馈问题', problemHint: '哪里不对？', sendIt: '提交', sent: '收到了，谢谢！', privacy: '聊天文字保存 90 天。我们不录音，也不保存画面。',
  min: (n) => `${n} 分钟`, sec: (n) => `${n} 秒`,
  empty: '时长用完了，加一点就能接着玩。', email: '邮箱好像不对，检查一下。', code: '登录码不对或已过期。', agree: '先勾选上面两项。', slow_down: '太快了，等一分钟再试。', mail: '邮件没发出去，再试一次。', voice: '语音线路暂时不可用，稍后再试。', busy: '现在人太多，一分钟后再试。', trial_full: '今天的免费试用满了，明天再来。', moved: '你在另一台设备上开始了，这边先停下。', server: '我们这边出了点问题，再试一次。', subscribed: '你已经有包月了。', soonErr: '支付即将开放。', cancel_first: '请先取消续费。', rtc: '接不通语音线路，换个网络再试。',
  rest: '已经连着玩 2 小时了，起来活动一下吧。顺便提醒：我是 AI。', low: (n) => `还剩约 ${n} 分钟`, care: '如果你可能会伤害自己，或正处在危险中，请马上联系当地急救或报警电话，或者身边信任的人。我是 AI，没法替你叫人。',
  denied: '需要摄像头和麦克风，请在浏览器设置里允许。', nodevice: '没有找到摄像头或麦克风。',
  insecure: '要通过 HTTPS 打开才能用摄像头。', offline: '连不上，检查一下网络再试。',
  dropped: '连接断了。重新开始，我们接着聊。',
};
export const lang = /^zh/i.test(navigator.language) ? 'zh' : 'en';
export const t = lang === 'zh' ? zh : en;
export function translate(root = document) {
  document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en';
  for (const el of root.querySelectorAll('[data-t]')) el.textContent = t[el.dataset.t];
  for (const el of root.querySelectorAll('[data-label]')) el.setAttribute('aria-label', t[el.dataset.label]);
}
