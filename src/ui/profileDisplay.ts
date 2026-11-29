import type { ProfileRecord } from '../decaid/client'
import { sortWithFavoritesFirst } from '../profiles/favorites'

interface OfficialProfileTitle {
  readonly original: string
  readonly zh: string
  readonly 'zh-Hant': string
}

// Official display translations from DecentEspresso/de1app translation.tcl:
// https://github.com/DecentEspresso/de1app/blob/main/de1plus/translation.tcl
// The Profiles API does not return them. Matching the bundled filename and
// original title also prevents stale or user-created content being translated.
const OFFICIAL_PROFILE_TITLES: Readonly<Record<string, OfficialProfileTitle>> = {
  '7g_basket.json': { original: '7g basket', zh: '7g粉碗', 'zh-Hant': '7g粉碗' },
  '80s_Espresso.json': { original: "80's Espresso", zh: '80年代的浓缩咖啡', 'zh-Hant': '80年代的濃縮咖啡' },
  'A-Flow____default-dark.json': { original: 'A-Flow / default-dark', zh: 'A-Flow / 预设-深烘', 'zh-Hant': 'A-Flow / 預設-深烘' },
  'A-Flow____default-light.json': { original: 'A-Flow / default-light', zh: 'A-Flow/预设-浅烘', 'zh-Hant': 'A-Flow/預設-淺烘' },
  'A-Flow____default-like-dflow.json': { original: 'A-Flow / default-like-dflow', zh: 'A-Flow / 预设-似Dflow', 'zh-Hant': 'A-Flow / 預設-似Dflow' },
  'A-Flow____default-medium.json': { original: 'A-Flow / default-medium', zh: 'A-Flow / 预设-中烘', 'zh-Hant': 'A-Flow / 預設-中烘' },
  'A-Flow____default-very-dark.json': { original: 'A-Flow / default-very-dark', zh: 'A-Flow / 预设-极深烘', 'zh-Hant': 'A-Flow / 預設-極深烘' },
  'Blooming_allonge.json': { original: 'Blooming Allongé', zh: 'Allongé的闷蒸配方', 'zh-Hant': 'Allongé的悶蒸配方' },
  'Classic_Italian_espresso.json': { original: 'Classic Italian espresso', zh: '经典意式特浓', 'zh-Hant': '經典意式特濃' },
  'Cleaning__Forward_Flush_x5_2.json': { original: 'Cleaning/Forward Flush x5', zh: '清洁/循环5次', 'zh-Hant': '清潔/循环5次' },
  'D-Flow____default.json': { original: 'D-Flow / default', zh: 'D-Flow/默认', 'zh-Hant': 'D-Flow/默認' },
  'Default1.json': { original: 'Default', zh: '基本', 'zh-Hant': '基本' },
  'EspressoForge_Dark.json': { original: 'Espresso Forge Dark', zh: 'Espresso Forge 深烘焙度', 'zh-Hant': 'Espresso Forge 深烘焙度' },
  'EspressoForge_Light.json': { original: 'Espresso Forge Light', zh: 'Espresso Forge 浅烘焙度', 'zh-Hant': 'Espresso Forge 淺烘焙度' },
  'Filter_20.json': { original: 'Filter 2.0', zh: '过滤式咖啡 2.0', 'zh-Hant': '過濾式咖啡 2.0' },
  'Filter_21.json': { original: 'Filter 2.1', zh: '过滤式咖啡2.1', 'zh-Hant': '過濾式咖啡2.1' },
  'Flow_profile_for_milky_drinks.json': { original: 'Flow profile for milky drinks', zh: '水流先决配方（奶啡专用）', 'zh-Hant': '水流先決配方（奶啡專用）' },
  'Flow_profile_for_straight_espresso.json': { original: 'Flow profile for straight espresso', zh: '水流先决配方（斋啡专用）', 'zh-Hant': '水流先決配方（齋啡專用）' },
  'Gentle_and_sweet1.json': { original: 'Gentle and sweet', zh: '温和香甜', 'zh-Hant': '溫和香甜' },
  'I_got_your_back.json': { original: 'I got your back', zh: '“万金油”曲线', 'zh-Hant': '“萬金油”曲線' },
  'Londonium.json': { original: 'Londonium', zh: 'Damian Brakel 模拟 Londinium R 单簧拉杆机的程序', 'zh-Hant': 'Damian Brakel 模擬 Londinium R 單簧拉桿機的程序' },
  'Pour_over.json': { original: 'Pour over basket/Decent pour over', zh: '手冲专用/手冲', 'zh-Hant': '手沖專用/手沖' },
  'Preinfuse_then_45ml_of_water.json': { original: 'Preinfuse then 45ml of water', zh: '预浸后出45毫升水', 'zh-Hant': '預浸後出45毫升水' },
  'Tea_portafilter__Blue_Willow_Tsuyuhikari_Sencha.json': { original: 'Tea portafilter/Sencha', zh: '茶把手/煎茶', 'zh-Hant': '茶把手/煎茶' },
  'Tea_portafilter__Blue_Willow_black_phoenix_1.json': { original: 'Tea portafilter/Oolong 1st extraction', zh: '茶把手/乌龙第一次提取', 'zh-Hant': '茶把手/烏龍第一次提取' },
  'Tea_portafilter__Blue_Willow_black_phoenix_2.json': { original: 'Tea portafilter/Oolong 2nd extraction', zh: '茶把手/乌龙第二次提取', 'zh-Hant': '茶把手/烏龍第二次提取' },
  'Tea_portafilter__Blue_Willow_lunar_winter.json': { original: 'Tea portafilter/Yunnan green', zh: '茶把手/云南绿茶', 'zh-Hant': '茶把手/雲南綠茶' },
  'Traditional_lever_machine.json': { original: 'Traditional lever machine', zh: '传统拉杆机', 'zh-Hant': '傳統拉杆機' },
  'Trendy_6_bar_low_pressure_shot.json': { original: 'Trendy 6 bar low pressure shot', zh: '流行低压冲煮（6巴）', 'zh-Hant': '流行低壓沖煮（6巴）' },
  'Two_spring_lever_machine_to_9_bar.json': { original: 'Two spring lever machine to 9 bar', zh: '双弹簧拉杆机（9巴）', 'zh-Hant': '雙彈簧拉杆機（9巴）' },
  'Weiss_advanced_spring_lever.json': { original: 'Weiss advanced spring lever', zh: 'Weiss 弹簧杯清洁', 'zh-Hant': 'Weiss 彈簧杯清潔' },
  'advanced_spring_lever.json': { original: 'Advanced spring lever', zh: 'John Weiss开发的拉杆程序', 'zh-Hant': 'John Weiss 編寫的高階拉桿程序' },
  'best_practice_light.json': { original: 'Best practice (light roast)', zh: 'Best practice (浅烘焙度)', 'zh-Hant': 'Best practice (淺烘焙度)' },
  'cold_brew.json': { original: 'Pour over basket/Cold brew 22g in, 375ml out', zh: '手冲专用/冷泡 比例：22克对375克', 'zh-Hant': '手沖專用/冷泡 比例：22克對375克' },
  'cremina.json': { original: 'Cremina lever machine', zh: 'Cremina手动杠杆机', 'zh-Hant': 'Cremina手動槓桿機' },
  'easy_blooming_active_pressure_decline.json': { original: 'Easy blooming - active pressure decline', zh: 'Easy blooming - 主动降压', 'zh-Hant': 'Easy blooming - 主動降壓' },
  'kalita_20.json': { original: 'Pour over basket/Kalita 20g in, 340ml out', zh: '手冲专用/Kalita 比例：20克对340毫升', 'zh-Hant': '手沖專用/Kalita 比例：20克對340毫升' },
  'manual_flow.json': { original: 'GHC/manual flow control', zh: 'GHC/实时控制流速', 'zh-Hant': 'GHC/實時控制流速' },
  'manual_pressure.json': { original: 'GHC/manual pressure control', zh: 'GHC/实时控制增压', 'zh-Hant': 'GHC/實時控制增壓' },
  'rao_allonge.json': { original: 'Rao Allongé', zh: 'Rao Allongé', 'zh-Hant': 'Rao Allongé' },
  'tea_in_a_basket.json': { original: 'Tea/in a basket', zh: '用咖啡粉碗萃茶', 'zh-Hant': '用咖啡粉碗萃茶' },
  'tea_portafilter.json': { original: 'Tea portafilter/black tea', zh: '泡茶手把专用/红茶', 'zh-Hant': '泡茶手把專用/紅茶' },
  'tea_portafilter_chinese_green.json': { original: 'Tea portafilter/Chinese green', zh: '茶把手/中国绿茶', 'zh-Hant': '茶把手/中國綠茶' },
  'tea_portafilter_japanese_green.json': { original: 'Tea portafilter/Japanese green', zh: '茶把手/日本绿茶', 'zh-Hant': '茶把手/綠茶日本' },
  'tea_portafilter_no_pressure.json': { original: 'Tea portafilter/no pressure', zh: '泡茶手把专用/无压冲泡', 'zh-Hant': '泡茶手把專用/無壓沖泡' },
  'tea_portafilter_oolong.json': { original: 'Tea portafilter/oolong', zh: '茶把手/乌龙', 'zh-Hant': '茶把手/烏龍' },
  'tea_portafilter_oolong_dark.json': { original: 'Tea portafilter/oolong dark', zh: '茶把手/浓乌龙', 'zh-Hant': '茶把手/濃烏龍' },
  'tea_portafilter_pressurized.json': { original: 'Tea portafilter/Pressurized tea', zh: '茶把手/加压萃茶', 'zh-Hant': '茶把手/加壓萃茶' },
  'tea_portafilter_tisane.json': { original: 'Tea portafilter/tisane', zh: '茶把手/花茶', 'zh-Hant': '茶把手/花茶' },
  'v60-15g.json': { original: 'Pour over basket/V60 15g in, 250g out', zh: '手冲专用/V60 比例：15克对250克', 'zh-Hant': '手沖專用/V60 比例：15克對250克' },
  'v60-20g.json': { original: 'Pour over basket/V60 20g in, 340g out', zh: '手冲专用/V60 比例：20克对340克', 'zh-Hant': '手沖專用/V60 比例：20克對340克' },
  'v60-22g.json': { original: 'Pour over basket/V60 22g in, 375g out', zh: '手冲专用/V60 比例：22克对375克', 'zh-Hant': '手沖專用/V60 比例：22克對375克' },
  'weber_spring_clean.json': { original: 'Cleaning/Weber Spring Clean', zh: '清洁/Weber Spring Clean', 'zh-Hant': '清潔/Weber Spring Clean' },
}

export function displayProfileTitle(record: ProfileRecord, language: string): string {
  const filename = record.metadata?.filename
  if (!record.isDefault || !filename) return record.profile.title
  if (language !== 'zh' && language !== 'zh-Hant') return record.profile.title
  const translated = OFFICIAL_PROFILE_TITLES[filename]
  if (!translated || translated.original !== record.profile.title) return record.profile.title
  return translated[language]
}

export function sortProfilesForDisplay(records: ProfileRecord[], favorites: ReadonlySet<string>, language: string): ProfileRecord[] {
  return sortWithFavoritesFirst(records, favorites, (a, b) => displayProfileTitle(a, language).trim().localeCompare(
    displayProfileTitle(b, language).trim(),
    language,
    { sensitivity: 'base', numeric: true },
  ))
}
