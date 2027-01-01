// 概念礼装の並び（お気に入り → レアリティごと〔イベント礼装は小さな枠〕 → 絆礼装）と、レア・効果の絞り込み。
// 礼装タブと礼装を選ぶポップアップで共通。
import type { ReactNode } from 'react'
import { FilterChips } from '../servants/ServantGrid'
import type { Tag } from './ceList'

const TAG_LABEL: [Tag, ReactNode][] = [
  ['startNp', '開始時NP'],
  ['npDmg', '宝具威力'],
  ['atk', '攻撃力'],
  ['buster', <span key="Buster" className="c-b">Buster</span>],
  ['arts', <span key="Arts" className="c-a">Arts</span>],
  ['quick', <span key="Quick" className="c-q">Quick</span>],
  ['npGain', 'NP獲得量'],
  ['crit', 'クリティカル'],
  ['power', '特攻・威力'],
]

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
