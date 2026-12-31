// 概念礼装の並び（お気に入り → レアリティごと〔イベント礼装は小さな枠〕 → 絆礼装）と、レア・効果の絞り込み。
// 礼装タブと礼装を選ぶポップアップで共通。
import type { ReactNode } from 'react'
import type { EquipSummary } from '../../data/atlas'
import type { Effect } from '../../engine/types'
import { FilterChips } from '../servants/ServantGrid'

export type Tag = 'startNp' | 'npDmg' | 'atk' | 'buster' | 'arts' | 'quick' | 'npGain' | 'crit' | 'power'

export const TAG_LABEL: [Tag, ReactNode][] = [
  ['startNp', '開始時NP'],
  ['npDmg', '宝具威力'],
  ['atk', '攻撃力'],
  ['buster', <span className="c-b">Buster</span>],
  ['arts', <span className="c-a">Arts</span>],
  ['quick', <span className="c-q">Quick</span>],
  ['npGain', 'NP獲得量'],
  ['crit', 'クリティカル'],
  ['power', '特攻・威力'],
]

export function tagsOf(effects: Effect[]): Set<Tag> {
  const tags = new Set<Tag>()
  for (const e of effects) {
    if (e.kind === 'gainNp') tags.add('startNp')
    if (e.kind !== 'buff') continue
    switch (e.buffType) {
      case 'upNpdamage':
        tags.add('npDmg')
        break
      case 'upAtk':
        tags.add('atk')
        break
      case 'upCommandall':
      case 'upCommandatk':
        if (e.cond.self.includes(4002)) tags.add('buster')
        if (e.cond.self.includes(4001)) tags.add('arts')
        if (e.cond.self.includes(4003)) tags.add('quick')
        break
      case 'upDropnp':
        tags.add('npGain')
        break
      case 'upCriticaldamage':
        tags.add('crit')
        break
      case 'upDamage':
      case 'upDamageIndividuality':
      case 'upDamageIndividualityActiveonly':
      case 'addDamage':
        tags.add('power')
        break
    }
  }
  return tags
}

const BOND = '絆礼装'

export interface Group {
  key: string
  label: string
  list: CeInfo[]
  /** 開け閉めできる枠（最初は閉じている） */
  foldable: boolean
  /** レアリティの枠の中の小さな枠 */
  sub?: boolean
}

export interface CeInfo {
  equip: EquipSummary
  tags: Set<Tag>
  useful: boolean
}

/** 図鑑番号順の一覧を枠に分ける */
export function groupCes(list: CeInfo[], favIds: number[], ownedSvts: Set<number>): Group[] {
  const byRarity = new Map<number, { main: CeInfo[]; event: CeInfo[] }>()
  const bond: CeInfo[] = []
  for (const c of list) {
    if (c.equip.bond) {
      bond.push(c)
      continue
    }
    const g = byRarity.get(c.equip.rarity) ?? { main: [], event: [] }
    ;(c.equip.event ? g.event : g.main).push(c)
    byRarity.set(c.equip.rarity, g)
  }
  const out: Group[] = []
  // お気に入りは一番上に別枠で並べる（下のレアリティの枠にも残す）
  const favs = list.filter((c) => favIds.includes(c.equip.id))
  if (favs.length) out.push({ key: 'fav', label: 'お気に入り', list: favs, foldable: false })
  for (const [r, g] of [...byRarity.entries()].sort((a, b) => b[0] - a[0])) {
    const label = '★'.repeat(r)
    if (g.main.length) out.push({ key: `r${r}`, label, list: g.main, foldable: false })
    // イベント礼装はレアリティごとに小さな枠にまとめて閉じておく
    if (g.event.length) out.push({ key: `r${r}-event`, label: `${label} イベント礼装`, list: g.event, foldable: true, sub: true })
  }
  // 絆礼装は別枠でまとめ、所持サーヴァントのものを先に並べる（sort は安定なので、それ以外の順は保たれる）
  const owns = (c: CeInfo) => (c.equip.bondOwner !== undefined && ownedSvts.has(c.equip.bondOwner) ? 1 : 0)
  if (bond.length) out.push({ key: 'bond', label: BOND, list: [...bond].sort((a, b) => owns(b) - owns(a)), foldable: true })
  return out
}

export function CeFilterTable({ rarities, onRarities, tags, onTags, single }: { rarities: number[]; onRarities: (v: number[]) => void; tags: Tag[]; onTags: (v: Tag[]) => void; single?: boolean }) {
  return (
    <table className="filter-table">
      <tbody>
        <tr>
          <th>レア</th>
          <td>
            <FilterChips single={single} options={[5, 4, 3, 2, 1].map((r) => [r, `★${r}`])} value={rarities} onChange={onRarities} />
          </td>
        </tr>
        <tr>
          <th>効果</th>
          <td>
            <FilterChips single={single} options={TAG_LABEL} value={tags} onChange={onTags} />
          </td>
        </tr>
      </tbody>
    </table>
  )
}
