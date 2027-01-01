// ランキングに使うデータを読み込み、全サーヴァントの宝具ダメージを計算する。
import { useEffect, useMemo, useState } from 'react'
import { ATTACKER, rankNp, type RankResult } from '../../calc/npRanking'
import type { QcMember } from '../../calc/questCalc'
import { getBasicServants, getClassBoards, getEquips, getMysticCodes, getRelations, getServant } from '../../data/atlas'
import type { BasicServant, NiceServant } from '../../data/atlasTypes'
import type { EquipSummary } from '../../data/slim'
import { buildCe, buildMc } from '../../engine/parse/ce'
import { buildUnit } from '../../engine/parse/unit'
import type { SkillSpec, UnitSpec } from '../../engine/types'
import { classBoardInputs, loadQuest, toBuild } from '../../state/prepare'
import { defaultNpLevel } from '../../state/seed'
import { newServantEntry, type AppState, type ServantEntry } from '../../state/store'
import type { SavedCe } from '../questCalc/saved'
import { virtualToSpec } from '../questCalc/virtualCe'
import { classKey, useAsync } from '../shared/common'
import type { RankTab } from './saved'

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

  /** ランキングする騎（所持は登録した育成、ほかは追加するときの既定） */
  const attackers = useMemo(() => {
    if (!d || !svts || !boards) return null
    return d.list.flatMap((b) => {
      const svt = svts.get(b.id)
      if (!svt) return []
      const entry: ServantEntry = owned.get(b.id) ?? newServantEntry(b.id, false, defaultNpLevel(b, view.addDefaults), b.rarity)
      return [{ b, spec: buildUnit(ATTACKER, svt, toBuild(entry, view, b.collectionNo), false, boards, b.face) }]
    })
  }, [d, svts, boards, owned, view.addDefaults, view.settings.defaultNpSeconds]) // eslint-disable-line react-hooks/exhaustive-deps

  /** 味方（枠の順） */
  const helpers = useMemo((): QcMember[] | null => {
    if (!d || !svts || !boards) return null
    return [...saved.members]
      .sort((a, b) => a.slot - b.slot)
      .flatMap((m) => {
        const svt = svts.get(m.entry.svtId)
        const b = d.basics.get(m.entry.svtId)
        if (!svt) return []
        const spec = buildUnit(m.entry.uid, svt, toBuild(m.entry, view, b?.collectionNo), saved.supports.includes(m.slot), boards, b?.face)
        return [{ uid: m.entry.uid, spec, ce: toCeSpec(m.ce, d.equips), manual: m.manual }]
      })
  }, [d, svts, boards, saved.members, saved.supports, view.settings.defaultNpSeconds]) // eslint-disable-line react-hooks/exhaustive-deps

  const mc = useMemo(() => {
    const found = saved.mc && d?.mcs.find((m) => m.id === saved.mc!.mcId)
    return found ? buildMc(found, saved.mc!.level) : null
  }, [d, saved.mc])
  const mcSkills: SkillSpec[] = mc?.skills ?? []

  const wave = quest ? Math.min(saved.wave, quest.waves.length - 1) : 0
  const target = quest ? Math.min(saved.target, quest.waves[wave].length - 1) : 0
  const { rarities, classes, ownedOnly, cards, ranges } = saved.filter

  const computed = useMemo((): RankRow[] | null => {
    if (!quest || !attackers || !helpers || !d) return null
    const input = {
      helpers: helpers.map((member) => ({ member, sel: saved.sel[member.uid] ?? {} })),
      mc,
      mcSel: saved.mcSel,
      quest,
      wave,
      target,
      rel: d.rel,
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
      },
    }
    const ce = toCeSpec(saved.ce, d.equips)
    return attackers
      .filter(({ b }) => (!rarities.length || rarities.includes(b.rarity)) && (!classes.length || classes.includes(classKey(b.className))) && (!ownedOnly || owned.has(b.id)))
      .flatMap(({ b, spec }) => {
        const r = rankNp(input, spec, ce, saved.self[b.id] ?? { off: saved.selfOff })
        return r ? [{ ...r, b, spec, owned: owned.has(b.id) }] : []
      })
  }, [quest, attackers, helpers, d, mc, saved.sel, saved.mcSel, saved.self, saved.selfOff, saved.ce, wave, target, rate, rarities, classes, ownedOnly, owned, view.settings.overkillOnKillingHit])

  const rows = useMemo(
    () =>
      computed
        ?.filter((r) => (!cards.length || cards.includes(r.card)) && (!ranges.length || ranges.includes(r.np.aoe ? 'all' : 'one')))
        .sort((a, b) => b[saved.sort] - a[saved.sort] || a.b.collectionNo - b.b.collectionNo) ?? null,
    [computed, cards, ranges, saved.sort],
  )

  return { questKey, quest, wave, target, base: d, helpers, mcSkills, rows, progress: { done: all.done, total: d?.list.length ?? 0 }, error: loaded.error ?? base.error }
}
