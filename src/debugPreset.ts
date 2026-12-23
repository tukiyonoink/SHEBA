// デバッグ用プリセット：ステージとサーヴァントを固定して、探索（と探索木）を同じ条件で繰り返し確かめる。
// 所持データ・サポートは使わない。礼装・マスター礼装は使わない（絆アップ礼装を積むために、礼装なしの解を見る）。サーヴァントは、先頭から n 騎を使う（今は 3 騎のみ）。
import { DEFAULT_SETTINGS, newServantEntry } from './store'
import type { AppState, ServantEntry } from './store'

/** オーディール・コール「常夏即売会場」（ハワイ。94095301） */
export const DEBUG_QUEST = { questId: 94095301, phase: 1 }
export const DEBUG_QUEST_LABEL = 'オーディール・コール 常夏即売会場'
/** 特N型生命圏 GUNMA 青城山山頂（90++。【GUNMA巡り】山頂にて響けこだま） */
export const GUNMA_QUEST = { questId: 94164108, phase: 1 }
export const debugQuestLabel = (n: number) => (n === 10 || n === 11 ? 'GUNMA 青城山山頂（90++）' : DEBUG_QUEST_LABEL)

/**
 * 固定のサーヴァント（探索に使う順）。スキル 10/10/10・アペンド 2 を Lv10。
 * Lv・フォウ・宝具レベルは、ユーザーが攻略手順の再現に使ったもの（ATK：カーマ 12619+1050、リリス 11971+2000、ロウヒ 16493+2000）。
 */
export const DEBUG_SERVANTS: { svtId: number; name: string; npLevel: number; level: number; fou: number }[] = [
  { svtId: 603700, name: 'カーマ', npLevel: 3, level: 100, fou: 1050 },
  { svtId: 405900, name: 'リリス〔水着〕', npLevel: 2, level: 90, fou: 2000 },
  { svtId: 705000, name: 'ロウヒ', npLevel: 5, level: 120, fou: 2000 },
]

/** 選べるプリセット（3 = カーマ・リリス・ロウヒ、4 = 水着伊吹童子・キャストリア・サポートキャストリア・オベロン） */
export const DEBUG_SIZES = [3, 4, 5, 6, 7, 8, 9, 10, 11] as const
const MIX5_NAMES = ['カーマ', 'リリス〔水着〕', 'ロウヒ', 'ポール・バニヤン', 'オベロン']
const HAWAII4_NAMES = ['水着伊吹童子（Lv100・黒聖杯・宝具1・グランド・フォウ1320）', 'キャストリア', 'キャストリア（サポート）', 'オベロン']
const HAWAII5_NAMES = ['アーラシュ（宝具5・エアリアル・ドライブ・フォウ1180）', 'アルジュナ〔オルタ〕（宝具2・黒の聖杯・フォウ1000）', 'オベロン', '光のコヤンスカヤ', '光のコヤンスカヤ（サポート）']
const SANTA4_NAMES = ['水着邪ンヌ（宝具5・名探偵フォウムズ・フォウ1000）', 'サンタオルタ（宝具5・エアリアル・ドライブ・フォウ1680）', 'スペース・エレシュキガル（Lv120・フォウ3000）', 'オベロン']
const HAWAII6_NAMES = ['ハベトロット', 'アーラシュ', '水着クロエ', 'カーミラ', 'ノクナレア', 'オベロン']
const POST5_NAMES = ['ヴァン・ゴッホ（アペンド2）', '謎の代行者C.I.E.L', '蘆屋道満（アペンド2）', 'ＢＢドバイ（水着BB）']
const GUNMA1_NAMES = ['U-オルガマリー（宝具1）', '諸葛孔明', '光のコヤンスカヤ（サポート）']
const GUNMA2_NAMES = ['U-オルガマリー（宝具5）', 'ノクナレア', '水着BB']
export const debugServantNames = (n: number) => (n === 10 ? GUNMA1_NAMES : n === 11 ? GUNMA2_NAMES : n === 9 ? MIX5_NAMES : n === 8 ? POST5_NAMES : n === 7 ? SANTA4_NAMES : n === 6 ? HAWAII6_NAMES : n === 5 ? HAWAII5_NAMES : n === 4 ? HAWAII4_NAMES : DEBUG_SERVANTS.slice(0, n).map((s) => s.name))
export const debugPresetLabel = (n: number) => (n === 10 ? '3 騎（青城山 編成1：U-オルガマリー宝具1・孔明・光コヤン。未凸イベ礼装・アトラス院制服）' : n === 11 ? '3 騎（青城山 編成2：U-オルガマリー宝具5・ノクナレア・水着BB。完凸イベ礼装）' : n === 9 ? '5 騎（カーマ・リリス・ロウヒ＋バニヤン・オベロン。仮想礼装・黒の聖杯 5 枚・カレイドスコープ 5 枚・マスター礼装 3 種）' : n === 8 ? '4 騎（掲示板の投稿「混沌・悪 5 積み 3t 周回」：ゴッホ・シエル・道満・水着BB。ゴールデン相撲・戦闘服）' : n === 7 ? '4 騎（水着邪ンヌ・サンタオルタ・スペース・エレシュキガル＋控えオベロン。決戦用カルデア制服 Lv10）' : n === 5 ? '5 騎（アーラシュ・アルジュナ〔オルタ〕・オベロン・光のコヤンスカヤ＋サポート光のコヤンスカヤ。決戦用カルデア制服 Lv10）' : n === 6 ? '6 騎（ハベトロット・アーラシュ・水着クロエ＋控え 3 騎。極地用カルデア制服）' : n === 4 ? '4 騎（水着伊吹童子編成。決戦用カルデア制服 Lv10・黒の聖杯）' : `${n} 騎（カーマ・リリス・ロウヒ。礼装なし）`)
export const debugPresetNote = (n: number) =>
  n === 10 || n === 11
    ? `イベント礼装「いざ、尋常に川中島！？」（${n === 10 ? '未凸 Lv20' : '完凸 Lv100'}）。通常カードだけのウェーブ・クリティカル・ブレイブチェインを許可。オルガマリーは第一・第二再臨のスキル。${n === 10 ? 'クラススコアはエクストラⅡ、孔明とコヤンスカヤの役割・育成は仮の値。' : 'ノクナレア・水着BB の育成は仮の値。'}`
    : n === 9
    ? '礼装は仮想礼装（設定ON）に加えて、黒の聖杯とカレイドスコープ（どちらも完凸 Lv100 を 5 枚ずつ）。マスター礼装はノーマル・カルデア制服・魔術協会制服・極地用カルデア制服（「なし」は所持に入れず、使わない選択は探索任せ）。バニヤン・オベロンは Lv90・スキル 10/10/10。'
    : n === 8
    ? '全員 Lv90・フォウ 1000・宝具 1。スキルの「-」は Lv1（シエルは全部 Lv1）。礼装はゴールデン相撲（完凸 Lv100）、マスター礼装はカルデア戦闘服 Lv10。殴り判定・クリティカル・オーダーチェンジ・敵への即死を許可。投稿の再現は src/engine/__tests__/post-live.test.ts（今の SHEBA では解 0 件）。'
    : n === 7
    ? '全員 Lv は聖杯なしの最大。スキルの「-」は Lv1。礼装は名探偵フォウムズ・エアリアル・ドライブ・黒の聖杯（完凸 Lv100）、マスター礼装は決戦用カルデア制服 Lv10、クラススコアはエクストラⅡ。エレシュキガルは Lv120・フォウ3000で、宝具を使わない支援役（好感度ゲージの宝具は未対応）。'
    : n === 5
    ? '礼装はエアリアル・ドライブ（完凸・Lv100）と黒の聖杯（完凸・Lv100）、マスター礼装は決戦用カルデア制服 Lv10。スキルは全員 10/10/10、Lv90（クラススコアは未設定）。'
    : n === 6
    ? '全員フォウ 1000。礼装は黒の聖杯（ATK 600）・クランクイン（凸済・ATK 1106）・ヘブンズ・フィール（ATK 500）、マスター礼装は極地用カルデア制服 Lv10。スキルの「-」は Lv1 とする（手順で使うスキルがあるため）。'
    : n === 4
    ? '礼装は黒の聖杯（完凸・Lv100）だけ、マスター礼装は決戦用カルデア制服 Lv10。バーサーカーのクラススコアは全開放。'
    : '礼装・マスター礼装は使わず（絆アップ礼装を積むため）、所持データやサポートも使いません。'

/** ハワイ 6 騎編成（前衛：ハベトロット・アーラシュ・水着クロエ、控え：カーミラ・ノクナレア・オベロン）。レベルは既定、フォウは全員 1000 */
function hawaii6State(state: AppState): AppState {
  const own = (svtId: number, npLevel: number, skills: ServantEntry['skills'], appends: ServantEntry['appends']): ServantEntry => ({
    ...newServantEntry(svtId, false, npLevel, 4),
    uid: `debug-${svtId}`,
    fou: 1000,
    skills,
    appends,
  })
  return {
    ...state,
    owned: [
      own(404200, 5, [1, 10, 1], [0, 10, 0, 0, 0]), // ハベトロット（ライダー）
      own(201300, 5, [1, 1, 10], [0, 10, 0, 0, 0]), // アーラシュ
      own(1101600, 1, [10, 1, 10], [0, 0, 0, 0, 0]), // 水着クロエ（アヴェンジャー）
      own(601700, 1, [1, 1, 1], [0, 0, 0, 0, 0]), // カーミラ（アサシン）
      own(2501200, 1, [10, 10, 1], [0, 0, 0, 0, 0]), // ノクナレア
      own(2800100, 1, [10, 10, 10], [0, 0, 0, 0, 0]), // オベロン
    ],
    supports: [],
    ces: [
      { uid: 'debug-ce-9400480', equipId: 9400480, mlb: false, limit: 0, count: 1, level: 1 }, // 黒の聖杯 ATK 600
      { uid: 'debug-ce-9406050', equipId: 9406050, mlb: true, limit: 4, count: 1, level: 41 }, // クランクイン ATK 1106
      { uid: 'debug-ce-9400350', equipId: 9400350, mlb: false, limit: 0, count: 1, level: 1 }, // ヘブンズ・フィール ATK 500
    ],
    mcs: [{ mcId: 110, level: 10 }],
    classBoards: [],
    quest: DEBUG_QUEST,
    customWaves: null,
    settings: { ...DEFAULT_SETTINGS, workers: state.settings.workers, timeLimitSec: state.settings.timeLimitSec, exhaustiveLimitMin: state.settings.exhaustiveLimitMin, maxCost: 0 },
  }
}

/** 4 騎編成：水着邪ンヌ（バーサーカー）・サンタオルタ・スペース・エレシュキガル（前衛）＋控えのオベロン */
function santa4State(state: AppState): AppState {
  const own = (svtId: number, rarity: number, patch: Partial<ServantEntry> = {}): ServantEntry => ({
    ...newServantEntry(svtId, false, 1, rarity),
    uid: `debug-${svtId}`,
    ...patch,
  })
  return {
    ...state,
    owned: [
      own(703100, 4, { npLevel: 5, fou: 1000, skills: [1, 10, 10] }), // 水着邪ンヌ（ジャンヌ・ダルク〔オルタ〕バーサーカー）
      own(402200, 4, { npLevel: 5, fou: 1680, skills: [1, 10, 10], appends: [0, 10, 0, 0, 0] }), // サンタオルタ
      own(3300200, 5, { npLevel: 5, level: 120, fou: 3000, bond: 5, skills: [10, 10, 10], appends: [0, 10, 0, 0, 0] }), // スペース・エレシュキガル（絆 Lv5 は入力項目なし）
      own(2800100, 5, { npLevel: 1, skills: [10, 10, 10] }), // オベロン
    ],
    supports: [],
    ces: [
      { uid: 'debug-ce-9403990', equipId: 9403990, mlb: true, limit: 4, count: 1, level: 100 }, // 名探偵フォウムズ
      { uid: 'debug-ce-9402750', equipId: 9402750, mlb: true, limit: 4, count: 1, level: 100 }, // エアリアル・ドライブ
      { uid: 'debug-ce-9400480', equipId: 9400480, mlb: true, limit: 4, count: 1, level: 100 }, // 黒の聖杯
    ],
    mcs: [{ mcId: 210, level: 10 }], // 決戦用カルデア制服 Lv10
    classBoards: [9], // エクストラⅡ（ビースト Eresh を含む）
    quest: DEBUG_QUEST,
    customWaves: null,
    settings: { ...DEFAULT_SETTINGS, workers: state.settings.workers, timeLimitSec: state.settings.timeLimitSec, exhaustiveLimitMin: state.settings.exhaustiveLimitMin, maxCost: 0 },
  }
}

/** ハワイ 5 騎編成：アーラシュ・アルジュナ〔オルタ〕・オベロン・光のコヤンスカヤ＋サポートの光のコヤンスカヤ */
function hawaii5State(state: AppState): AppState {
  const own = (svtId: number, patch: Partial<ServantEntry> = {}): ServantEntry => ({
    ...newServantEntry(svtId, false, 1, 5),
    uid: `debug-${svtId}`,
    level: 90,
    fou: 1000,
    skills: [10, 10, 10],
    ...patch,
  })
  return {
    ...state,
    owned: [own(201300, { npLevel: 5, fou: 1180 }), own(703300, { npLevel: 2 }), own(2800100), own(604200)],
    supports: [{ ...newServantEntry(604200, true), uid: 'debug-sup-604200' }],
    ces: [
      { uid: 'debug-ce-9402750', equipId: 9402750, mlb: true, limit: 4, count: 1, level: 100 }, // エアリアル・ドライブ
      { uid: 'debug-ce-9400480', equipId: 9400480, mlb: true, limit: 4, count: 1, level: 100 }, // 黒の聖杯
    ],
    mcs: [{ mcId: 210, level: 10 }], // 決戦用カルデア制服 Lv10
    classBoards: [],
    quest: DEBUG_QUEST,
    customWaves: null,
    settings: { ...DEFAULT_SETTINGS, workers: state.settings.workers, timeLimitSec: state.settings.timeLimitSec, exhaustiveLimitMin: state.settings.exhaustiveLimitMin, maxCost: 0 },
  }
}

/** ハワイ 4 騎編成：水着伊吹童子（バーサーカー）・キャストリア・サポートのキャストリア・オベロン */
function hawaii4State(state: AppState): AppState {
  const own = (svtId: number, patch: Partial<ServantEntry> = {}): ServantEntry => ({
    ...newServantEntry(svtId, false, 1, 5),
    uid: `debug-${svtId}`,
    level: 90,
    fou: 1000,
    skills: [10, 10, 10],
    ...patch,
  })
  return {
    ...state,
    owned: [
      own(704300, { level: 100, npLevel: 1, fou: 1320, grand: true }),
      own(504500),
      own(2800100),
    ],
    supports: [{ ...newServantEntry(504500, true), uid: 'debug-sup-504500' }],
    // 黒の聖杯（完凸・最大レベル）
    ces: [{ uid: 'debug-ce-9400480', equipId: 9400480, mlb: true, limit: 4, count: 1, level: 100 }],
    // 決戦用カルデア制服 Lv10
    mcs: [{ mcId: 210, level: 10 }],
    // バーサーカーのクラススコア
    classBoards: [7],
    quest: DEBUG_QUEST,
    customWaves: null,
    settings: { ...DEFAULT_SETTINGS, workers: state.settings.workers, timeLimitSec: state.settings.timeLimitSec, exhaustiveLimitMin: state.settings.exhaustiveLimitMin, maxCost: 0 },
  }
}

const OLGA = 4000100
/** オルガマリーの第一・第二再臨のスキル（S2 は NP を最大まで増やす。S3 は七騎士特攻） */
const OLGA_FIRST_FORM = { 1: 2516650, 2: 2517450, 3: 2518650 }
/** イベント礼装「いざ、尋常に川中島！？」 */
const KAWANAKAJIMA = 9409690

/** 青城山の 2 編成。通常カードだけのウェーブがある（BQA・BAB）ので、その探索とクリティカルを許可する */
function gunmaState(state: AppState, variant: 1 | 2): AppState {
  const own = (svtId: number, rarity: number, patch: Partial<ServantEntry> = {}): ServantEntry => ({
    ...newServantEntry(svtId, false, 1, rarity),
    uid: `debug-${svtId}`,
    fou: 1000,
    skills: [10, 10, 10],
    ...patch,
  })
  const olga = (npLevel: number, appends: ServantEntry['appends']) => own(OLGA, 5, { npLevel, appends, skillIds: OLGA_FIRST_FORM })
  const lv = variant === 1 ? 20 : 100
  const limit = variant === 1 ? 0 : 4
  return {
    ...state,
    owned:
      variant === 1
        ? [olga(1, [0, 10, 0, 0, 0]), own(501900, 5)]
        : [olga(5, [10, 10, 0, 10, 10]), own(2501200, 4, { skills: [1, 10, 1] }), own(2300200, 5, { skills: [1, 1, 10] })],
    supports: variant === 1 ? [{ ...newServantEntry(604200, true), uid: 'debug-sup-604200' }] : [],
    ces: [{ uid: 'debug-ce-kawanakajima', equipId: KAWANAKAJIMA, mlb: variant === 2, limit, count: 1, level: lv }],
    mcs: [{ mcId: variant === 1 ? 40 : 1, level: 10 }], // アトラス院制服 / 魔術礼装・カルデア
    classBoards: variant === 1 ? [9] : [], // エクストラⅡ（U-オルガマリー）
    quest: GUNMA_QUEST,
    customWaves: null,
    settings: {
      ...DEFAULT_SETTINGS,
      workers: state.settings.workers,
      timeLimitSec: state.settings.timeLimitSec,
      exhaustiveLimitMin: state.settings.exhaustiveLimitMin,
      maxCost: 0,
      allowPunch: true,
      allowCrit: true,
      allowBrave: true,
      allowCardWave: true,
    },
  }
}

/** プリセットの状態。ユーザーの設定は、並列数と制限時間だけ引き継ぐ */
export function debugPresetState(state: AppState, n: number): AppState {
  if (n === 10) return gunmaState(state, 1)
  if (n === 11) return gunmaState(state, 2)
  if (n === 9) return mix5State(state)
  if (n === 8) return post5State(state)
  if (n === 7) return santa4State(state)
  if (n === 6) return hawaii6State(state)
  if (n === 5) return hawaii5State(state)
  if (n === 4) return hawaii4State(state)
  const owned = DEBUG_SERVANTS.slice(0, n).map((s) => ({
    ...newServantEntry(s.svtId, false, s.npLevel, 5),
    uid: `debug-${s.svtId}`,
    level: s.level,
    fou: s.fou,
    skills: [10, 10, 10] as ServantEntry['skills'],
    appends: [0, 10, 0, 0, 0] as ServantEntry['appends'],
  }))
  return {
    ...state,
    owned,
    supports: [],
    // 礼装・マスター礼装なし
    ces: [],
    mcs: [],
    classBoards: [],
    quest: DEBUG_QUEST,
    customWaves: null,
    settings: { ...DEFAULT_SETTINGS, workers: state.settings.workers, timeLimitSec: state.settings.timeLimitSec, exhaustiveLimitMin: state.settings.exhaustiveLimitMin, maxCost: 0 },
  }
}

/** 掲示板の投稿「混沌・悪 5 積み 3t 周回」（ゴッホ・シエル・道満＋水着BB）。ゴッホ・道満のアペンド 2 は Lv10（ゴッホのは投稿に無いが、無いと 1w で宝具を撃てない） */
function post5State(state: AppState): AppState {
  const own = (svtId: number, skills: ServantEntry['skills'], appends: ServantEntry['appends'] = [0, 0, 0, 0, 0]): ServantEntry => ({
    ...newServantEntry(svtId, false, 1, 5),
    uid: `debug-${svtId}`,
    level: 90,
    fou: 1000,
    skills,
    appends,
  })
  return {
    ...state,
    owned: [
      own(2500600, [10, 10, 10], [0, 10, 0, 0, 0]), // ヴァン・ゴッホ
      own(2300900, [1, 1, 1]), // 謎の代行者C.I.E.L
      own(1001000, [10, 10, 10], [0, 10, 0, 0, 0]), // 蘆屋道満
      own(2300600, [10, 10, 10]), // ＢＢドバイ
    ],
    supports: [],
    ces: [{ uid: 'debug-ce-9401640', equipId: 9401640, mlb: true, limit: 4, count: 1, level: 100 }], // ゴールデン相撲
    mcs: [{ mcId: 20, level: 10 }], // カルデア戦闘服
    classBoards: [],
    quest: DEBUG_QUEST,
    customWaves: null,
    settings: {
      ...DEFAULT_SETTINGS,
      workers: state.settings.workers,
      timeLimitSec: state.settings.timeLimitSec,
      exhaustiveLimitMin: state.settings.exhaustiveLimitMin,
      maxCost: 0,
      allowPunch: true,
      allowCrit: true,
      allowOrderChange: true,
      allowInstantDeath: true,
    },
  }
}

/** カーマ・リリス・ロウヒ＋バニヤン・オベロン。礼装（黒の聖杯・カレイドスコープ各 5 枚）とマスター礼装 3 種を持たせ、仮想礼装は設定どおり ON */
function mix5State(state: AppState): AppState {
  const base = debugPresetState(state, 3)
  const extra = (svtId: number, rarity: number): ServantEntry => ({
    ...newServantEntry(svtId, false, 1, rarity),
    uid: `debug-${svtId}`,
    level: 90,
    fou: 1000,
    skills: [10, 10, 10],
  })
  return {
    ...base,
    owned: [...base.owned, extra(702800, 5), extra(2800100, 5)],
    ces: [
      { uid: 'debug-ce-9400480', equipId: 9400480, mlb: true, limit: 4, count: 5, level: 100 }, // 黒の聖杯
      { uid: 'debug-ce-9400340', equipId: 9400340, mlb: true, limit: 4, count: 5, level: 100 }, // カレイドスコープ
    ],
    mcs: [{ mcId: 440, level: 10 }, { mcId: 30, level: 10 }, { mcId: 110, level: 10 }], // ノーマル・魔術協会制服（30）・極地用カルデア制服
    settings: { ...base.settings, virtualCe: true },
  }
}
