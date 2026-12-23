const en = {
  tagline: 'Your AI Gaming Companion', settings: 'Settings',
  hello: 'Hi, I’m here!\nProp your phone beside you. I’ll see what you’re playing, chat with you and help you get better.',
  back: 'Welcome back!\nPoint me at your screen and we’ll pick up where we left off.',
  start: 'Start', starting: 'Connecting', startHint: 'I’ll recognize the game myself',
  f1: 'Knows your game', f1s: 'Nothing to pick', f2: 'Live voice', f2s: 'Talk while you play', f3: 'Game guides', f3s: 'Tips, builds, routes',
  popular: 'Popular games', more: 'More',
  playing: 'With you', looking: 'Looking at your screen…', detected: 'Playing', watching: 'Live',
  reconnecting: 'Reconnecting…', lostVideo: 'I lost the picture. End and start again',
  plan: 'Next up', bar: 'Just talk. Interrupt me anytime', barMuted: 'Your mic is off',
  mic: 'Microphone', sound: 'Her voice', end: 'End', split: 'Resize video and chat',
  consentTitle: 'Before we start', consent1: 'While we play, your microphone and camera view are sent live to Google, whose AI powers GameMate. We don’t record them.',
  consent2: 'GameMate is an AI and can get things wrong. Keep other people out of the shot.', no: 'Not now', yes: 'Agree and start',
  duplexNote: 'Most natural, pricier', live1Note: 'Cheaper', spent: (m, a, h) => `${m} min, ${a} (about ${h}/hour)`, unused: 'Not tried yet', total: 'Spent so far (estimate)', review: 'Chat and costs', copy: 'Copy', copied: 'Copied', noCopy: 'Couldn’t copy', forget: 'Forget our chats', forgot: 'Forgotten', privacy: 'Our chats and what I remember stay on this phone. They are sent to Google while we play, to update my memory and pick up where we left off. Clearing them makes me forget it all.', close: 'Done',
  codeTitle: 'Paste your Gemini API key', codeGo: 'Continue', codeNote: 'Stays on this phone and is only sent to Google.', codeLink: 'Copy a key from Google', badKey: 'That isn’t a Gemini key',
  min: (n) => `${n} min`, sec: (n) => `${n} sec`,
  key: 'Google refused this key. Paste another one.', quota: 'Google says this key is out of quota. Try later or use a key from a paid project.', region: 'Google isn’t available in this region.', google: 'Google refused the request.', rtc: 'Couldn’t reach Google’s voice line. Try another network.',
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
  popular: '热门支持游戏', more: '更多',
  playing: '陪玩中', looking: '正在看你的屏幕…', detected: '检测到', watching: '实时识别中',
  reconnecting: '重新连接中…', lostVideo: '画面断了，结束后重新开始一次',
  plan: '当前建议', bar: '随时打断我，直接说就行～', barMuted: '你的麦克风已关闭',
  mic: '麦克风', sound: '她的声音', end: '结束', split: '调节画面和文字的比例',
  consentTitle: '开始之前', consent1: '陪玩时，你的麦克风声音和摄像头画面会实时发送给 Google，由它的 AI 驱动 GameMate。我们不会录制。',
  consent2: 'GameMate 是 AI，可能会说错。请不要让其他人入镜。', no: '暂不', yes: '同意并开始',
  duplexNote: '最自然，较贵', live1Note: '便宜', spent: (m, a, h) => `已玩 ${m} 分钟，花了 ${a}（每小时约 ${h}）`, unused: '还没试过', total: '累计花费（估算）', review: '对话和花费', copy: '复制', copied: '已复制', noCopy: '复制失败', forget: '清除聊天记录', forgot: '已清除', privacy: '聊天记录和我记住的事只存在这台手机上。陪玩时会发给 Google，用来整理记忆和接着聊。清除后我就都不记得了。', close: '完成',
  codeTitle: '粘贴 Gemini API Key', codeGo: '继续', codeNote: '只存在这台手机里，只发给 Google。', codeLink: '去 Google 复制 Key', badKey: '这不是 Gemini 的 Key',
  min: (n) => `${n} 分钟`, sec: (n) => `${n} 秒`,
  key: 'Google 不认这个 Key，换一个再粘贴。', quota: 'Google 说这个 Key 的额度用完了，稍后再试，或换付费项目的 Key。', region: 'Google 说当前地区不能用。', google: 'Google 拒绝了请求。', rtc: '接不通 Google 的语音线路，换个网络再试。',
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
