// ランキングに使うデータを読み込み、全サーヴァントの宝具ダメージを計算する。
import { useEffect, useMemo, useState } from 'react'
import { ATTACKER, rankNp, type RankInput, type RankResult } from '../../calc/npRanking'
import type { QcMember } from '../../calc/questCalc'
import { getBasicServants, getClassBoards, getEquips, getMysticCodes, getRelations, getServant } from '../../data/atlas'
import type { BasicServant, NiceServant } from '../../data/atlasTypes'
import type { EquipSummary } from '../../data/slim'
import { buildCe, buildMc } from '../../engine/parse/ce'
import { buildUnit } from '../../engine/parse/unit'
import type { UnitSpec } from '../../engine/types'
import { classBoardInputs, loadQuest, toBuild } from '../../state/prepare'
import { newServantEntry, type AppState, type ServantEntry } from '../../state/store'
import type { SavedCe } from '../questCalc/saved'
import { virtualToSpec } from '../questCalc/virtualCe'
import { classKey, useAsync } from '../shared/common'
import { DEFAULT_OC, type PartyColor, type PartyKey, type RankParty, type RankTab } from './saved'

const CHUNK = 24

const toCeSpec = (ce: SavedCe | null, equips: Map<number, EquipSummary>) => {
  if (ce?.virtual) return virtualToSpec(ce.virtual)
  const equip = ce ? equips.get(ce.equipId) : undefined
  return equip ? buildCe(equip, ce!.mlb, ce!.level) : null
}

export interface RankRow extends RankResult {
  b: BasicServant
  spec: UnitSpec
  owned: boolean
}

/** 全サーヴァントの詳しいデータ（初回は数が多いので、読み込んだ数を出す） */
function useAllServants(basics: BasicServant[] | undefined) {
  const [state, setState] = useState<{ svts?: Map<number, NiceServant>; done: number }>({ done: 0 })
  useEffect(() => {
    if (!basics) return
    let alive = true
    void (async () => {
      const map = new Map<number, NiceServant>()
      for (let i = 0; i < basics.length && alive; i += CHUNK) {
        // 読めない騎は、ランキングから外す
        const list = await Promise.all(basics.slice(i, i + CHUNK).map((b) => getServant(b.id).catch(() => null)))
        for (const s of list) if (s) map.set(s.id, s)
        if (alive) setState({ done: Math.min(i + CHUNK, basics.length) })
      }
      if (alive) setState({ svts: map, done: basics.length })
    })()
    return () => {
      alive = false
    }
  }, [basics])
  return state
}

export function useRanking(saved: RankTab, view: AppState, rate: number) {
  const questKey = view.customWaves?.length ? `custom:${JSON.stringify(view.customWaves)}` : view.quest ? `${view.quest.questId}:${view.quest.phase}` : ''
  const loaded = useAsync(async () => ({ key: questKey, quest: await loadQuest(view) }), [questKey])
  const quest = loaded.data?.key === questKey ? loaded.data.quest : null
  const base = useAsync(async () => {
    const [rel, basics, boards, mcs, equips] = await Promise.all([getRelations(), getBasicServants(), getClassBoards(), getMysticCodes(), getEquips()])
    return { rel, list: basics, basics: new Map(basics.map((b) => [b.id, b])), boards, mcs, equips: new Map(equips.map((e) => [e.id, e])) }
  }, [])
  const all = useAllServants(base.data?.list)
  const d = base.data
  const svts = all.svts

  const owned = useMemo(() => new Map(view.owned.map((e) => [e.svtId, e])), [view.owned])
  // クラススコアと育成の登録は、クエストを変えても同じ
  const boards = useMemo(() => d && classBoardInputs(view, d.boards), [d, view.classBoards, view.classLocked]) // eslint-disable-line react-hooks/exhaustive-deps

  const { npLv, ownedNp } = saved
  /** ランキングする騎（所持は登録した育成、ほかは追加するときの既定。宝具レベルはこのタブの指定） */
  const attackers = useMemo(() => {
    if (!d || !svts || !boards) return null
    return d.list.flatMap((b) => {
      const svt = svts.get(b.id)
      if (!svt) return []
      const mine = owned.get(b.id)
      const np = b.junrei ? npLv.npJunrei : b.rarity >= 5 ? npLv.np5 : b.rarity === 4 ? npLv.np4 : npLv.npLow
      const entry: ServantEntry = mine ? (ownedNp ? mine : { ...mine, npLevel: np }) : newServantEntry(b.id, false, np, b.rarity)
      return [{ b, spec: buildUnit(ATTACKER, svt, toBuild(entry, view, b.collectionNo), false, boards, b.face) }]
    })
  }, [d, svts, boards, owned, npLv, ownedNp, view.settings.defaultNpSeconds]) // eslint-disable-line react-hooks/exhaustive-deps

  /** 編成（共通か色ごと）ごとの、味方（枠の順）・マスター礼装・対象の礼装 */
  const parties = useMemo(() => {
    if (!d || !svts || !boards) return null
    const build = (p: RankParty) => {
      const helpers = [...p.members]
        .sort((a, b) => a.slot - b.slot)
        .flatMap((m): QcMember[] => {
          const svt = svts.get(m.entry.svtId)
          const b = d.basics.get(m.entry.svtId)
          if (!svt) return []
          const spec = buildUnit(m.entry.uid, svt, toBuild(m.entry, view, b?.collectionNo), p.supports.includes(m.slot), boards, b?.face)
          return [{ uid: m.entry.uid, spec, ce: toCeSpec(m.ce, d.equips), manual: m.manual }]
        })
      const found = p.mc && d.mcs.find((m) => m.id === p.mc!.mcId)
      return { helpers, mc: found ? buildMc(found, p.mc!.level) : null, ce: toCeSpec(p.ce, d.equips), sel: p.sel, mcSel: p.mcSel }
    }
    return Object.fromEntries(Object.entries(saved.parties).map(([key, p]) => [key, build(p!)])) as Partial<Record<PartyKey, ReturnType<typeof build>>>
  }, [d, svts, boards, saved.parties, view.settings.defaultNpSeconds]) // eslint-disable-line react-hooks/exhaustive-deps

  // 狙う敵（指定が無ければ、全ウェーブでいちばん HP の高い敵）
  let wave = 0
  let target = 0
  if (quest) {
    const picked = saved.target && quest.waves[saved.target.wave]?.[saved.target.index]
    if (picked) ({ wave, index: target } = saved.target!)
    else {
      let hp = -1
      quest.waves.forEach((list, w) => list.forEach((e, i) => {
        if (e.hp > hp) [hp, wave, target] = [e.hp, w, i]
      }))
    }
  }
  const { rarities, classes, ownedOnly, cards, ranges } = saved.filter

  const computed = useMemo((): RankRow[] | null => {
    if (!quest || !attackers || !parties || !d) return null
    const shared = {
      quest,
      wave,
      target,
      rel: d.rel,
      crit: saved.crit,
      by: saved.sort,
      opts: {
        allowPunch: false,
        allowCrit: true,
        allowStar: true,
        starMode: 'expected' as const,
        // ダメージを比べるので、即死は見ない
        allowInstantDeath: false,
        allowSupportSwapIn: true,
        allowBenchSkills: true,
        overkillOnKillingHit: view.settings.overkillOnKillingHit,
        randomRate: rate,
        minOc: saved.oc ?? DEFAULT_OC,
      },
    }
    /** 宝具と殴りの、それぞれの出し方（指定が「なし」のほうは除く） */
    const ways = [
      ...(saved.npCards !== 'none' ? [{ np: true, cards: Number(saved.npCards), prefix: '' as const }] : []),
      ...(saved.hitCards ? [{ np: false, cards: saved.hitCards, prefix: saved.split ? ('hit:' as const) : ('' as const) }] : []),
    ]
    return attackers
      .filter(({ b }) => (!rarities.length || rarities.includes(b.rarity)) && (!classes.length || classes.includes(classKey(b.className))) && (!ownedOnly || owned.has(b.id)))
      .flatMap(({ b, spec }) => {
        const results = ways.flatMap((way) => {
          const calc = (color: PartyColor) => {
            const p = parties[`${way.prefix}${saved.mode === 'color' ? color : 'all'}`] ?? parties[saved.mode === 'color' ? color : 'all']!
            const input: RankInput = { ...shared, np: way.np, cards: way.cards, helpers: p.helpers.map((member) => ({ member, sel: p.sel[member.uid] ?? {} })), mc: p.mc, mcSel: p.mcSel }
            return rankNp(input, spec, p.ce, saved.self[b.id] ?? { off: saved.selfOff })
          }
          let r = calc(spec.np.card)
          // スキルで宝具の色が変わる騎は、変わった色の編成で計算し直す
          if (r && saved.mode === 'color' && r.card !== spec.np.card) r = calc(r.card)
          return r ? [r] : []
        })
        // 宝具と殴りは、高いほうを載せる
        const best = results.sort((a, b) => b[saved.sort] - a[saved.sort])[0]
        return best ? [{ ...best, b, spec, owned: owned.has(b.id) }] : []
      })
  }, [quest, attackers, parties, d, saved.mode, saved.split, saved.self, saved.selfOff, saved.npCards, saved.hitCards, saved.crit, saved.oc, saved.sort, wave, target, rate, rarities, classes, ownedOnly, owned, view.settings.overkillOnKillingHit])

  const rows = useMemo(
    () =>
      computed
        ?.filter((r) => (!cards.length || cards.includes(r.card)) && (!ranges.length || ranges.includes(r.np.aoe ? 'all' : 'one')))
        .sort((a, b) => b[saved.sort] - a[saved.sort] || a.b.collectionNo - b.b.collectionNo) ?? null,
    [computed, cards, ranges, saved.sort],
  )

  return { questKey, quest, wave, target, base: d, parties, rows, progress: { done: all.done, total: d?.list.length ?? 0 }, error: loaded.error ?? base.error }
}
