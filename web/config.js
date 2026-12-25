// ============================================================================
// 河北大学七一路校区 3D 漫游 — 外部服务配置文件（Supabase 留言板）
// 说明：
//   1. Supabase 的 Publishable Key（匿名前端公钥）专门用于浏览器端安全调用，
//      所有读写权限（允许匿名读/发/点赞、禁止删改内容、同IP防刷）由数据库 RLS 策略强制保护。
//   2. 切勿在此文件中填入 service_role / secret_key 私钥！
//   3. 如需更换或重置项目密钥，只需修改下方 url 和 publishableKey 即可。
// ============================================================================

export const SUPABASE_CONFIG = {
  url: 'https://zbidmnjwgluqctxhejxf.supabase.co',
  publishableKey: 'sb_publishable_vyC3jLXYg4ZdPyysHeOFCQ_ZN2IdOpT',
};

// 笑声音频文件路径（将 laugh.mp3 放到 web/assets/audio/laugh.mp3 即可自动生效；不存在时静默容错）
export const AUDIO_CONFIG = {
  laughUrl: './assets/audio/laugh.mp3',
};
