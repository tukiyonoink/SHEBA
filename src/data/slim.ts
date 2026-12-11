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
} from './atlasTypes'

export interface EquipSummary {
  id: number
  collectionNo: number
  name: string
  rarity: number
  atkBase: number
  atkMax: number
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

export function slimFunc(f: NiceFunction): NiceFunction {
  return {
    funcId: f.funcId,
    funcType: f.funcType,
    funcTargetType: f.funcTargetType,
    funcTargetTeam: f.funcTargetTeam,
    functvals: (f.functvals ?? []).map((t) => ({ id: t.id, name: t.name })),
    funcquestTvals: (f.funcquestTvals ?? []).map((t) => ({ id: t.id, name: t.name })),
    buffs: f.buffs.map((b) => ({
      id: b.id,
      name: b.name,
      type: b.type,
      ckSelfIndv: b.ckSelfIndv.map((t) => ({ id: t.id, name: t.name })),
      ckOpIndv: b.ckOpIndv.map((t) => ({ id: t.id, name: t.name })),
      script: b.script,
    })),
    svals: f.svals,
    svals2: f.svals2,
    svals3: f.svals3,
    svals4: f.svals4,
    svals5: f.svals5,
  }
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
  }
}

/** サーヴァントのスキルだけ説明文（詳細表示用）を残す */
const withDetail = (x: NiceSkill): NiceSkill => ({ ...slimSkill(x), detail: x.detail })

export function slimServant(s: NiceServant): NiceServant {
  return {
    id: s.id,
    collectionNo: s.collectionNo,
    name: s.name,
    className: s.className,
    rarity: s.rarity,
    attribute: s.attribute,
    traits: s.traits.map((t) => ({ id: t.id, name: t.name })),
    cards: s.cards,
    hitsDistribution: s.hitsDistribution,
    atkGrowth: s.atkGrowth,
    hpGrowth: s.hpGrowth,
    lvMax: s.lvMax,
    cost: s.cost,
    skills: s.skills.map(withDetail),
    classPassive: s.classPassive.map(withDetail),
    appendPassive: s.appendPassive.map((a) => ({ num: a.num, skill: withDetail(a.skill) })),
    noblePhantasms: s.noblePhantasms.map((np) => ({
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

export function isPlayableServant(s: { collectionNo: number; type: string }) {
  return s.collectionNo > 0 && (s.type === 'normal' || s.type === 'heroine')
}

export function slimBasicServant(s: BasicServant, nice?: NiceServant, pool = false): BasicServant {
  const out: BasicServant = {
    id: s.id,
    collectionNo: s.collectionNo,
    name: s.name,
    className: s.className,
    classId: s.classId,
    attribute: s.attribute,
    rarity: s.rarity,
    face: s.face,
    type: s.type,
  }
  if (pool) out.pool = true
  if (nice) {
    const cardMap: Record<string, 'arts' | 'buster' | 'quick'> = { '1': 'arts', '2': 'buster', '3': 'quick' }
    const np = [...nice.noblePhantasms]
      .filter((n) => cardMap[n.card])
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
    skills: m.skills.map((s) => slimSkill(s)),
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
  spots: { name: string; quests: { id: number; name: string; type: string; phases: number[] }[] }[]
}

export interface FreeQuestWar {
  id: number
  name: string
  banner?: string
  quests: { id: number; name: string; spotName: string; phases: number[] }[]
}

/** フリークエストを含む章だけを、バナー画像とクエスト一覧つきで抜き出す */
export function slimFreeQuestWars(wars: NiceWarFull[]): FreeQuestWar[] {
  const out: FreeQuestWar[] = []
  for (const w of wars) {
    // 期間限定イベントの章（ID が大きい）は除く
    if (w.id >= 1000) continue
    const quests = w.spots.flatMap((s) =>
      s.quests.filter((q) => q.type === 'free').map((q) => ({ id: q.id, name: q.name, spotName: s.name, phases: q.phases })),
    )
    if (!quests.length) continue
    out.push({ id: w.id, name: w.longName.replace(/\n/g, ' '), banner: w.banner ?? undefined, quests })
  }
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
