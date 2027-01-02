// Atlas のデータから計算に使う項目だけを残して軽くする。
// ブラウザ（API から直接取得する場合）と、ビルド時のデータ生成スクリプトの両方で使う。
import type {
  BasicServant,
  NiceClassBoard,
  NiceEquip,
  NiceFunction,
  NiceMysticCode,
  NiceServant,
  NiceSkill,
  Trait,
  NiceQuestPhase,
  NiceWarQuest,
  QuestEnemy,
} from './atlasTypes'

/** コマンドコード：刻印したカードに付く効果のうち、ダメージ・NP・スターに関わるものだけを残す */
export interface CommandCodeSummary {
  id: number
  collectionNo: number
  name: string
  rarity: number
  face?: string
  detail: string
  buffs: { buffType: string; value: number; op: number[]; self: number[] }[]
  pierce?: boolean
  /** 攻撃時に発動する効果（呼び先スキルの中身。データ生成時に付ける） */
  onAttack?: { phase: 'before' | 'after'; functions: NiceFunction[] }[]
}

interface NiceCommandCode {
  id: number
  collectionNo: number
  name: string
  rarity: number
  extraAssets?: { faces?: { cc?: Record<string, string> } }
  skills: NiceSkill[]
}

const CODE_BUFFS: Record<string, string> = {
  upDamage: 'upDamage',
  upDamageIndividuality: 'upDamageIndividuality',
  upDamageIndividualityActiveonly: 'upDamageIndividualityActiveonly',
  addDamage: 'addDamage',
  upCriticaldamage: 'upCriticaldamage',
  upCriticalpoint: 'upDropstar',
  upDropnp: 'upDropnp',
}

export function slimCommandCode(c: NiceCommandCode): CommandCodeSummary {
  const buffs: CommandCodeSummary['buffs'] = []
  let pierce = false
  const skill = c.skills[0]
  for (const f of skill?.functions ?? []) {
    for (const b of f.buffs ?? []) {
      if (b.type === 'pierceDefence') pierce = true
      const type = CODE_BUFFS[b.type]
      const value = (f.svals?.[0] as { Value?: number } | undefined)?.Value
      if (type && typeof value === 'number') buffs.push({ buffType: type, value, op: b.ckOpIndv.map((t) => t.id), self: b.ckSelfIndv.map((t) => t.id) })
    }
  }
  return {
    id: c.id,
    collectionNo: c.collectionNo,
    name: c.name,
    rarity: c.rarity,
    face: c.extraAssets?.faces?.cc?.[String(c.id)],
    detail: skill?.detail ?? '',
    buffs,
    ...(pierce ? { pierce } : {}),
  }
}

export interface EquipSummary {
  id: number
  collectionNo: number
  name: string
  rarity: number
  atkBase: number
  atkMax: number
  hpBase?: number
  hpMax?: number
  /** 最大レベル */
  lvMax?: number
  /**
   * レベルごとの ATK（Lv1 から）。同梱データでは表の番号（atkTable）だけを持ち、
   * 読み込み時に共通の表（ce_atk_tables.json）から付け直す（同じ配列を共有する）
   */
  atkGrowth?: number[]
  atkTable?: number
  /** 編成コスト（古いキャッシュには無い） */
  cost?: number
  skills: NiceSkill[]
  face?: string
  /** 絆礼装 */
  bond?: boolean
  /** アイコンを同梱している（data/JP/ce/<id>.jpg。読み込み時に face を付け替える） */
  localIcon?: boolean
  /** イベント礼装（イベントのガチャ・報酬の礼装） */
  event?: boolean
  /** 絆礼装の持ち主のサーヴァント ID */
  bondOwner?: number
}

export interface MysticCodeSummary {
  id: number
  name: string
  icon?: string
  maxLv: number
  skills: NiceSkill[]
}

export interface ClassBoardSummary {
  id: number
  name: string
  icon?: string
  classes: { classId: number; className: string }[]
  squares: { id: number; skillType: string; targetSkill: NiceSkill }[]
}

/** 戦闘に関係しない（イベントドロップ・経験値など）function は落とす */
const NON_BATTLE_FUNC = /^(eventDrop|eventPoint|eventFortification|friendPoint|userEquipExp|expUp|servantFriendship|qpDrop|qpUp|enemyEncount|classDrop|addBattlePoint|none$)/

const slimTrait = (t: Trait): Trait => ({ id: t.id, name: t.name, ...(t.negative ? { negative: true } : {}) })

export function slimFunc(f: NiceFunction): NiceFunction {
  return {
    funcId: f.funcId,
    funcType: f.funcType,
    funcTargetType: f.funcTargetType,
    funcTargetTeam: f.funcTargetTeam,
    functvals: (f.functvals ?? []).map(slimTrait),
    ...(f.overWriteTvalsList?.length ? { overWriteTvalsList: f.overWriteTvalsList.map((g) => g.map(slimTrait)) } : {}),
    funcquestTvals: (f.funcquestTvals ?? []).map((t) => ({ id: t.id, name: t.name })),
    buffs: f.buffs.map((b) => ({
      id: b.id,
      name: b.name,
      type: b.type,
      ckSelfIndv: b.ckSelfIndv.map(slimTrait),
      ckOpIndv: b.ckOpIndv.map(slimTrait),
      script: b.script,
      // バフ自身が持つ特性（マイフェアソルジャーの 2873 など。働いている間、持ち主の特性になる）
      vals: (b.vals ?? []).map((t) => ({ id: t.id, name: t.name })),
    })),
    svals: f.svals,
    ...(f.traitVals?.length ? { traitVals: f.traitVals.map((t) => ({ id: t.id, name: t.name })) } : {}),
    svals2: f.svals2,
    svals3: f.svals3,
    svals4: f.svals4,
    svals5: f.svals5,
  }
}

/** スキルの script のうち、使う項目だけ（使用条件と、選択式の選択肢の名前） */
function slimScript(script: NiceSkill['script']): Pick<NiceSkill, 'script'> {
  const select = script?.SelectAddInfo?.at(-1)?.btn?.map((b) => ({ ...(b.name ? { name: b.name } : {}) }))
  const out = {
    ...(script?.NP_HIGHER ? { NP_HIGHER: script.NP_HIGHER } : {}),
    ...(script?.STAR_HIGHER ? { STAR_HIGHER: script.STAR_HIGHER } : {}),
    ...(select ? { SelectAddInfo: [{ btn: select }] } : {}),
  }
  return Object.keys(out).length ? { script: out } : {}
}

export function slimSkill(s: NiceSkill, dropNonBattle = false): NiceSkill {
  return {
    id: s.id,
    num: s.num,
    name: s.name,
    priority: s.priority,
    condQuestId: s.condQuestId,
    condLimitCount: s.condLimitCount,
    coolDown: s.coolDown,
    functions: s.functions.filter((f) => !dropNonBattle || !NON_BATTLE_FUNC.test(f.funcType)).map(slimFunc),
    icon: s.icon,
    ...slimScript(s.script),
    ...(s.branches?.length ? { branches: s.branches } : {}),
    ...(s.actIndividuality?.length ? { actIndividuality: s.actIndividuality.map(slimTrait) } : {}),
  }
}

/** サーヴァントとマスター礼装のスキルは説明文（詳細表示用）も残す */
const withDetail = (x: NiceSkill): NiceSkill => ({ ...slimSkill(x), detail: x.detail })

/** データ元（Atlas）の名前がゲームの表示と違うもの（図鑑番号 → 表示の名前） */
const NAME_OVERRIDE: Record<number, string> = { 486: '松永弾正' }

/** 全体攻撃になる通常カードがあるサーヴァント（スーパー青子）だけ、その内容を残す */
function aoeCardDetails(s: NiceServant): Pick<NiceServant, 'cardDetails'> {
  const all = Object.entries(s.cardDetails ?? {}).filter(([, d]) => d.attackType === 'all')
  if (!all.length) return {}
  return { cardDetails: Object.fromEntries(all.map(([k, d]) => [k, { attackType: d.attackType, damageRate: d.damageRate, attackNpRate: d.attackNpRate, dropStarRate: d.dropStarRate, ...(d.overwriteRates?.some((r) => r.condType === 'TargetNumEqual' && r.condValue === 1 && r.damageRate === 1000) || d.single ? { single: true } : {}) }])) }
}

export function slimServant(s: NiceServant): NiceServant {
  return {
    id: s.id,
    collectionNo: s.collectionNo,
    name: NAME_OVERRIDE[s.collectionNo] ?? s.name,
    className: s.className,
    rarity: s.rarity,
    attribute: s.attribute,
    traits: s.traits.map((t) => ({ id: t.id, name: t.name })),
    cards: s.cards,
    hitsDistribution: s.hitsDistribution,
    atkGrowth: s.atkGrowth,
    hpGrowth: s.hpGrowth,
    lvMax: s.lvMax,
    ...(typeof s.starGen === 'number' ? { starGen: s.starGen } : {}),
    ...(typeof s.starAbsorb === 'number' ? { starAbsorb: s.starAbsorb } : {}),
    cost: s.cost,
    ...aoeCardDetails(s),
    ...(s.transform ? { transform: slimServant(s.transform) } : {}),
    ...(s.face ? { face: s.face } : {}),
    skills: s.skills.map(withDetail),
    classPassive: s.classPassive.map(withDetail),
    extraPassive: eventPassives(s.extraPassive),
    appendPassive: s.appendPassive.map((a) => ({ num: a.num, skill: withDetail(a.skill) })),
    noblePhantasms: s.noblePhantasms.filter(isRealNp).map((np) => ({
      id: np.id,
      num: np.num,
      name: np.name,
      detail: np.detail,
      card: np.card,
      priority: np.priority,
      npDistribution: np.npDistribution,
      npGain: np.npGain,
      functions: np.functions.map(slimFunc),
      effectFlags: np.effectFlags,
    })),
  }
}

/** イベント特攻：追加パッシブのうち、クエストの条件つきで戦闘に関係する効果があるもの */
function eventPassives(list: NiceServant['extraPassive']): NiceServant['extraPassive'] {
  return (list ?? []).flatMap((p) => {
    const functions = p.functions.filter((f) => f.funcquestTvals?.length && !NON_BATTLE_FUNC.test(f.funcType))
    if (!functions.length) return []
    const extraPassive = p.extraPassive.map((x) => ({ num: x.num, priority: x.priority, ...(x.condFriendshipRank ? { condFriendshipRank: x.condFriendshipRank } : {}), ...(x.eventId ? { eventId: x.eventId } : {}) }))
    return [{ ...withDetail({ ...p, functions }), extraPassive }]
  })
}

/**
 * 名前が「？？？」で効果も無い宝具は、伏せ字表示用の枠なので除く。
 * 宮本伊織はこの枠の優先度が本物より高く、残すと宝具が何も起きなくなる。
 */
export const isRealNp = (np: { name: string; functions: unknown[] }) => !(np.name === '？？？' && np.functions.length === 0)

export function isPlayableServant(s: { collectionNo: number; type: string }) {
  return s.collectionNo > 0 && (s.type === 'normal' || s.type === 'heroine')
}

export function slimBasicServant(s: BasicServant, nice?: NiceServant, pool = false, flags: { fp?: boolean; junrei?: boolean } = {}): BasicServant {
  const out: BasicServant = {
    id: s.id,
    collectionNo: s.collectionNo,
    name: NAME_OVERRIDE[s.collectionNo] ?? s.name,
    className: s.className,
    classId: s.classId,
    attribute: s.attribute,
    rarity: s.rarity,
    face: s.face,
    type: s.type,
  }
  if (pool) out.pool = true
  if (flags.fp) out.fp = true
  if (flags.junrei) out.junrei = true
  if (nice) {
    const cardMap: Record<string, 'arts' | 'buster' | 'quick'> = { '1': 'arts', '2': 'buster', '3': 'quick' }
    const np = nice.noblePhantasms
      .filter((n) => isRealNp(n) && cardMap[n.card])
      .sort((a, b) => b.priority - a.priority || b.id - a.id)[0]
    if (np) {
      out.npCard = cardMap[np.card]
      const dmg = np.functions.find((f) => f.funcType.startsWith('damageNp'))
      out.npTarget = !dmg ? 'support' : dmg.funcTargetType === 'enemyAll' ? 'all' : 'one'
    }
    const letter: Record<string, string> = { '1': 'A', '2': 'B', '3': 'Q' }
    out.deck = nice.cards
      .map((c) => letter[c] ?? '')
      .sort((a, b) => 'BAQ'.indexOf(a) - 'BAQ'.indexOf(b))
      .join('')
  }
  return out
}

export function slimEquip(e: NiceEquip): EquipSummary {
  return {
    id: e.id,
    collectionNo: e.collectionNo,
    name: e.name,
    rarity: e.rarity,
    atkBase: e.atkBase,
    atkMax: e.atkMax,
    hpBase: e.hpBase,
    hpMax: e.hpMax,
    lvMax: e.lvMax,
    ...(e.atkGrowth ? { atkGrowth: e.atkGrowth } : {}),
    cost: e.cost,
    skills: e.skills.map((s) => slimSkill(s, true)),
    face: e.extraAssets?.faces?.equip ? Object.values(e.extraAssets.faces.equip)[0] : undefined,
    ...(e.flag === 'svtEquipFriendShip' ? { bond: true } : {}),
    ...(e.flag === 'svtEquipEvent' || e.flag === 'svtEquipEventReward' ? { event: true } : {}),
    ...(e.bondEquipOwner ? { bondOwner: e.bondEquipOwner } : {}),
  }
}

export function slimMysticCode(m: NiceMysticCode): MysticCodeSummary {
  return {
    id: m.id,
    name: m.name,
    // 服だけのアイコン（無ければマスターの顔）
    icon: m.extraAssets?.item?.male ?? m.extraAssets?.masterFace?.male,
    maxLv: m.maxLv,
    skills: m.skills.map(withDetail),
  }
}

export function slimClassBoard(b: NiceClassBoard): ClassBoardSummary {
  return {
    id: b.id,
    name: b.name,
    icon: b.icon,
    classes: b.classes.map((c) => ({ classId: c.classId, className: c.className })),
    squares: b.squares
      .filter((sq) => sq.skillType === 'passive' && sq.targetSkill)
      .map((sq) => ({ id: sq.id, skillType: sq.skillType, targetSkill: slimSkill(sq.targetSkill!) })),
  }
}

export interface NiceWarFull {
  id: number
  name: string
  longName: string
  banner?: string | null
  eventId: number
  spots: {
    name: string
    /** 地点の画像 */
    image?: string
    quests: { id: number; name: string; type: string; phases: number[]; recommendLv?: string; openedAt?: number; closedAt?: number }[]
  }[]
}

export interface FreeQuestWar {
  id: number
  name: string
  banner?: string
  quests: { id: number; name: string; spotName: string; phases: number[]; recommendLv?: string; image?: string }[]
}

/** フリークエストを含む章だけを、バナー画像とクエスト一覧つきで抜き出す */
export function slimFreeQuestWars(wars: NiceWarFull[]): FreeQuestWar[] {
  const out: FreeQuestWar[] = []
  for (const w of wars) {
    // 期間限定イベントの章（ID が大きい）は除く
    if (w.id >= 1000) continue
    const quests = w.spots.flatMap((s) =>
      s.quests.filter((q) => q.type === 'free').map((q) => ({ id: q.id, name: q.name, spotName: s.name, phases: q.phases, recommendLv: q.recommendLv, image: s.image })),
    )
    if (!quests.length) continue
    out.push({ id: w.id, name: w.longName.replace(/\n/g, ' '), banner: w.banner ?? undefined, quests })
  }
  out.push(...trainingWars(wars))
  return out
}

/** 修練場・種火クエストの章 ID（画面では「修練場・種火」の部にまとめる） */
export const TRAINING_WAR_IDS = { training: 9001, embers: 9002 } as const

const TIERS = ['初級', '中級', '上級', '超級', '極級']

/**
 * 曜日クエスト（章 1002）のうち、今も開催中の「日替り」のものだけから、
 * 修練場（クラスごと）と種火（編成ごと）を抜き出す。期間限定の復刻は含めない。
 * 並びは、元の順（クラス・編成ごと）で、その中を初級→極級にする。
 */
export function trainingWars(wars: NiceWarFull[], nowSec = Date.now() / 1000): FreeQuestWar[] {
  const daily = wars.find((w) => w.id === 1002)
  if (!daily) return []
  type Q = FreeQuestWar['quests'][number]
  const training: Q[] = []
  const embers: Q[] = []
  for (const sp of daily.spots)
    for (const q of sp.quests) {
      if (q.openedAt === undefined || q.closedAt === undefined || q.openedAt > nowSec || q.closedAt < nowSec) continue
      const m = q.name.match(/^日替り (.+?) ?(初級|中級|上級|超級|極級)$/)
      if (!m) continue
      const entry = (group: string, spotName: string): Q => ({ id: q.id, name: `${group} ${m[2]}`, spotName, phases: q.phases, image: sp.image })
      if (m[1].endsWith('修練場')) training.push(entry(m[1].replace(/の?修練場/, ''), '修練場'))
      else if (m[1].startsWith('種火集め')) embers.push(entry(m[1].replace('種火集め', ''), '種火集め'))
    }
  const tier = (q: Q) => TIERS.findIndex((t) => q.name.endsWith(t))
  const group = (q: Q) => q.name.split(' ')[0]
  const arrange = (l: Q[]) => {
    const first = new Map<string, number>()
    l.forEach((q, i) => first.has(group(q)) || first.set(group(q), i))
    return l.sort((a, b) => first.get(group(a))! - first.get(group(b))! || tier(a) - tier(b))
  }
  const out: FreeQuestWar[] = []
  if (training.length) out.push({ id: TRAINING_WAR_IDS.training, name: '修練場', quests: arrange(training) })
  if (embers.length) out.push({ id: TRAINING_WAR_IDS.embers, name: '種火', quests: arrange(embers) })
  return out
}

export interface EventWar {
  id: number
  name: string
  banner?: string
  eventId: number
  /** イベントの開始日時（UNIX 秒） */
  startedAt: number
}

/** 奏章の章か（難易度の表記を出すのは、イベントと奏章だけ） */
export const isOrdealCall = (warId: number) => warId >= 400 && warId < 500

/** 周回しない再挑戦用のクエスト（リコレクション・スーパーリコレクション・リプレイ）。クエストを選ぶ画面と選択欄では隠す */
export const isRetryQuest = (name: string) => /リコレクションクエスト|リプレイ|：Re\s*$/.test(name)

/** 一番 HP の高い敵の顔（奏章のクエストの画像に使う）。顔が無ければ undefined */
export function strongestFace(stages: { enemies: { deck: string; hp: number; svt: { face?: string } }[] }[]): string | undefined {
  const enemies = stages.flatMap((s) => s.enemies).filter((e) => (e.deck === 'enemy' || e.deck === 'shift') && e.svt.face)
  return enemies.sort((a, b) => b.hp - a.hp)[0]?.svt.face
}

/** ドロップに出るもの。id はアイテムかサーヴァント（種火・フォウ・礼装）の ID */
export interface DropItem {
  name: string
  icon: string
  /** 種火のレアリティ */
  ember?: number
  qp?: boolean
}

/** クエストを選ぶ画面で出すもの：一番 HP の高い敵の顔（奏章だけ）と、ドロップする物の ID（多い順） */
export interface QuestInfo {
  face?: string
  drops?: number[]
}

export function slimItems(
  items: { id: number; name: string; type: string; icon: string }[],
  svts: { id: number; name: string; type: string; rarity: number; face: string }[],
): Record<number, DropItem> {
  const out: Record<number, DropItem> = {}
  for (const i of items) out[i.id] = { name: i.name, icon: i.icon, ...(i.type === 'qp' || i.type === 'questRewardQp' ? { qp: true } : {}) }
  for (const s of svts)
    if (['combineMaterial', 'statusUp', 'servantEquip'].includes(s.type))
      out[s.id] = { name: s.name, icon: s.face, ...(s.type === 'combineMaterial' ? { ember: s.rarity } : {}) }
  return out
}

/** 選ぶ画面の報酬の記載：QP と星 3 以下の種火は出さない。同じ物はまとめて、落ちる数の多い順 */
export function mainDrops(drops: { objectId: number; dropExpected: number }[], items: Record<number, DropItem>): number[] {
  const sum = new Map<number, number>()
  for (const d of drops) sum.set(d.objectId, (sum.get(d.objectId) ?? 0) + d.dropExpected)
  return [...sum]
    .filter(([id]) => items[id] && !items[id].qp && !(items[id].ember && items[id].ember! <= 3))
    .sort((a, b) => b[1] - a[1])
    .map(([id]) => id)
}

/** 冠位戴冠戦・冠位名代戦の章（名前で見分ける）。クエストの無いまとめ用の章は除く */
export const isGrandWar = (longName: string) => /冠位(戴冠|名代)戦/.test(longName)

export interface GrandWar {
  id: number
  name: string
  banner?: string
}

export function slimGrandWars(wars: { id: number; longName: string; banner?: string | null; spots?: { quests: unknown[] }[] }[]): GrandWar[] {
  return wars
    .filter((w) => isGrandWar(w.longName) && (!w.spots || w.spots.some((s) => s.quests.length)))
    .map((w) => ({ id: w.id, name: w.longName.replace(/\n/g, ' '), banner: w.banner ?? undefined }))
    .sort((a, b) => a.id - b.id)
}

/** イベントの章を、バナー画像つきで新しい順に並べる */
export function slimEventWars(
  wars: { id: number; longName: string; banner?: string | null; eventId: number }[],
  events: { id: number; startedAt: number }[],
): EventWar[] {
  const start = new Map(events.map((e) => [e.id, e.startedAt]))
  return wars
    .filter((w) => w.eventId && start.has(w.eventId) && w.longName.trim())
    .map((w) => ({
      id: w.id,
      name: w.longName.replace(/\n/g, ' '),
      banner: w.banner ?? undefined,
      eventId: w.eventId,
      startedAt: start.get(w.eventId)!,
    }))
    .sort((a, b) => b.startedAt - a.startedAt || b.id - a.id)
}

const atLevel = <T,>(list: T[], level: number): T[] => (list?.length ? [list[Math.min(level, list.length) - 1]] : [])
type EnemySkills = NonNullable<QuestEnemy['skills']>
function slimEnemySkills(s: QuestEnemy['skills']): EnemySkills | undefined {
  if (!s) return undefined
  const out: EnemySkills = {}
  for (const n of [1, 2, 3] as const) {
    const skill = s[`skill${n}`]
    if (!skill) continue
    // 使うレベルの値だけ残す（残した値がレベル 1 になる）
    const level = s[`skillLv${n}`] || 1
    const slim = slimSkill(skill)
    out[`skill${n}`] = { ...slim, coolDown: atLevel(slim.coolDown, level), functions: slim.functions.map((f) => ({ ...f, svals: atLevel(f.svals, level) })), detail: skill.detail }
    out[`skillLv${n}`] = 1
  }
  return Object.keys(out).length ? out : undefined
}
function slimEnemyNp(n: QuestEnemy['noblePhantasm']): QuestEnemy['noblePhantasm'] {
  const np = n?.noblePhantasm
  if (!np?.name) return undefined
  const level = n!.noblePhantasmLv || 1
  return { noblePhantasmLv: 1, noblePhantasm: { name: np.name, card: np.card, npDistribution: np.npDistribution, functions: np.functions.map(slimFunc).map((f) => ({ ...f, svals: atLevel(f.svals, level) })) } }
}

/** クエストの詳細のうち、使う項目だけ（アプリと同梱データの生成で共通） */
export function slimQuestPhase(q: NiceQuestPhase): NiceQuestPhase {
  return {
    id: q.id,
    name: q.name,
    phase: q.phase,
    warLongName: q.warLongName,
    warId: q.warId,
    recommendLv: q.recommendLv,
    consumeType: q.consumeType,
    consume: q.consume,
    consumeItem: q.consumeItem?.map((c) => ({ item: { id: c.item.id, name: c.item.name, icon: c.item.icon }, amount: c.amount })),
    bond: q.bond,
    exp: q.exp,
    gifts: q.gifts?.map((g) => ({ type: g.type, objectId: g.objectId, num: g.num })),
    drops: q.drops?.map((d) => ({ type: d.type, objectId: d.objectId, num: d.num, dropExpected: d.dropExpected, runs: d.runs })),
    spotName: q.spotName,
    individuality: q.individuality,
    phaseIndividuality: q.phaseIndividuality,
    stages: q.stages.map((st) => ({
      wave: st.wave,
      enemyFieldPosCount: st.enemyFieldPosCount,
      enemies: st.enemies.map((e) => ({
        deck: e.deck,
        deckId: e.deckId,
        name: e.name,
        hp: e.hp,
        deathRate: e.deathRate,
        lv: e.lv,
        roleType: e.roleType,
        svt: { id: e.svt.id, name: e.svt.name, className: e.svt.className, attribute: e.svt.attribute, face: e.svt.face },
        traits: e.traits,
        serverMod: e.serverMod,
        atk: e.atk,
        chargeTurn: e.chargeTurn,
        skills: slimEnemySkills(e.skills),
        noblePhantasm: slimEnemyNp(e.noblePhantasm),
        classPassive: {
          classPassive: (e.classPassive?.classPassive ?? []).map((s) => slimSkill(s)),
          addPassive: (e.classPassive?.addPassive ?? []).map((s) => slimSkill(s)),
        },
      })),
    })),
  } satisfies NiceQuestPhase
}

/** 章のクエスト一覧（アプリと同梱データの生成で共通） */
export function slimWarQuests(war: { spots: { name: string; image?: string; quests: NiceWarQuest[] }[] }): NiceWarQuest[] {
  return war.spots.flatMap((spot) =>
    spot.quests.map((q) => ({
      id: q.id,
      name: q.name,
      type: q.type,
      afterClear: q.afterClear,
      phases: q.phases,
      phasesWithEnemies: q.phasesWithEnemies,
      spotName: spot.name,
      image: spot.image,
      recommendLv: q.recommendLv,
    })),
  )
}
