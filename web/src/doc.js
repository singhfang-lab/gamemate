const zh = /^zh/i.test(navigator.language);
document.documentElement.lang = zh ? 'zh-CN' : 'en';
for (const a of document.querySelectorAll('article')) a.hidden = a.lang.startsWith('zh') !== zh;
