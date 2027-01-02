// クエストと編成のデータを読み込み、手順を計算する。
import { useMemo } from 'react'
import { cardModOf } from '../../calc/cardMod'
import { runQuestCalc, type AutoCrit, type QcMember, type QcTurn } from '../../calc/questCalc'
import { getBasicServants, getClassBoards, getCommandCodes, getEnemyHits, getEquips, getMysticCodes, getRelations, getServant } from '../../data/atlas'
import { buildCe, buildMc } from '../../engine/parse/ce'
import { buildUnit } from '../../engine/parse/unit'
import type { QuestSpec } from '../../engine/types'
import { withExtra } from '../../state/classScore'
import { classBoardInputs, loadQuest, toBuild } from '../../state/prepare'
import type { AppState } from '../../state/store'
import { useAsync } from '../shared/common'
import { effectiveKs, normalizeTurns, type Saved, supportsOf, DEFAULT_FIELD_LIMIT } from './saved'
import { virtualToSpec } from './virtualCe'

export function useQuestCalc(saved: Saved, state: AppState, autoCrit: AutoCrit) {
  const questKey = state.customWaves?.length ? `custom:${JSON.stringify(state.customWaves)}` : state.quest ? `${state.quest.questId}:${state.quest.phase}` : ''
  const quest = useAsync(async () => ({ key: questKey, quest: await loadQuest(state) }), [questKey])
  const q: QuestSpec | null = quest.data?.key === questKey ? quest.data.quest : null

  const base = useAsync(async () => {
    const [rel, basics, boards, mcs, equips] = await Promise.all([getRelations(), getBasicServants(), getClassBoards(), getMysticCodes(), getEquips()])
    return { rel, basics: new Map(basics.map((b) => [b.id, b])), boards, mcs, equips: new Map(equips.map((e) => [e.id, e])) }
  }, [])
  const codes = useAsync(getCommandCodes, [])
  const codeList = useMemo(() => codes.data ?? [], [codes.data])
  /** 手順のカードに、騎の札ごとのコマンドコード・カード強化を入れる */
  const withMods = (list: QcTurn[]): QcTurn[] => list.map((t) => {
    const ks = effectiveKs(t.cards)
    return {
      ...t,
      cards: t.cards.map((c, i) => {
        if (c.card === 'np') return c
        const st = saved.members.find((m) => m.entry.uid === c.actor)?.cardSettings?.[`${c.card}${ks[i]}`]
        return { ...c, mod: cardModOf(st, codeList, `${c.actor}:${c.card}${ks[i]}`) }
      }),
    }
  })
  const svtIds = saved.members.map((m) => m.entry.svtId).join(',')
  const svts = useAsync(async () => new Map((await Promise.all(saved.members.map((m) => getServant(m.entry.svtId)))).map((s) => [s.id, s])), [svtIds])

  // 編成を計算用の形にする（サーヴァントのデータが揃うまでは null）
  const members = useMemo((): QcMember[] | null => {
    const d = base.data
    if (!d || !svts.data || saved.members.some((m) => !svts.data!.has(m.entry.svtId))) return null
    // クラススコアは登録した内容に、このタブで足したマスを重ねる
    const boards = classBoardInputs({ ...state, ...withExtra(state, d.boards, saved.classExtra ?? []) }, d.boards)
    return saved.members.map((m) => {
      const b = d.basics.get(m.entry.svtId)
      const spec = buildUnit(m.entry.uid, svts.data!.get(m.entry.svtId)!, toBuild(m.entry, state, b?.collectionNo), supportsOf(saved).includes(m.slot), boards, b?.face)
      const equip = m.ce && !m.ce.virtual ? d.equips.get(m.ce.equipId) : undefined
      const ce = m.ce?.virtual ? virtualToSpec(m.ce.virtual) : equip ? buildCe(equip, m.ce!.mlb, m.ce!.level) : null
      return { uid: m.entry.uid, spec, ce, front: m.slot < 3, manual: m.manual }
    })
  }, [base.data, svts.data, saved.members, state, saved.classExtra])

  const mc = useMemo(() => {
    const found = saved.mc && base.data?.mcs.find((m) => m.id === saved.mc!.mcId)
    return found ? buildMc(found, saved.mc!.level) : null
  }, [base.data, saved.mc])

  const turns = useMemo(() => normalizeTurns(saved.quest === questKey ? saved.turns : [], q?.waves.length ?? 0), [saved.turns, saved.quest, questKey, q])

  const calcOptions = () => ({
    allowPunch: false,
    allowCrit: true,
    allowStar: true,
    starMode: saved.starMode ?? 'expected',
    allowInstantDeath: true,
    allowSupportSwapIn: true,
    allowBenchSkills: !!saved.extended,
    overkillOnKillingHit: state.settings.overkillOnKillingHit,
    randomRate: saved.rate,
  })

  /** 手順を 1 通り計算する（クエストと編成のデータが揃うまでは null） */
  const run =
    q && members && base.data
      ? (list: QcTurn[]) => runQuestCalc(members, mc, { ...q, fieldLimit: saved.fieldLimit ?? DEFAULT_FIELD_LIMIT }, base.data!.rel, calcOptions(), withMods(list), saved.ignoreNp, autoCrit, enemyHits.data)
      : null

  // 通常攻撃を入れた敵のヒット配分（取れなければ 1 ヒットで数える）
  const attackers = useMemo(() => {
    const ids = turns.flatMap((t) => (t.enemyActions ?? []).filter((a) => a.kind === 'attack').map((a) => q?.waves[t.wave]?.[a.enemy]?.svtId))
    return [...new Set(ids.filter((x): x is number => x !== undefined))].sort((a, b) => a - b)
  }, [turns, q])
  const enemyHits = useAsync(
    async () => new Map((await Promise.all(attackers.map(async (id) => [id, await getEnemyHits(id).catch(() => undefined)] as const))).flatMap(([id, h]) => (h ? [[id, h] as const] : []))),
    [attackers.join(',')],
  )

  const results = useMemo(() => {
    return members?.length && run ? run(turns) : null
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, members, mc, base.data, turns, codeList, saved.members, saved.rate, saved.ignoreNp, saved.extended, state.settings.overkillOnKillingHit, saved.starMode, saved.fieldLimit, autoCrit, enemyHits.data])

  return { questKey, q, base, codeList, members, mc, turns, run, results, error: quest.error ?? base.error ?? svts.error }
}
