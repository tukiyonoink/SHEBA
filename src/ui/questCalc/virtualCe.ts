import type { CeSpec, Effect } from '../../engine/types'
import { virtualCeSpec } from '../../search/virtualCe'
import type { VirtualCe } from './saved'

export const BOOST_LABEL: Record<string, string> = { upAtk: '攻撃力アップ', upCommandall: 'カード性能アップ', upNpdamage: '宝具威力アップ' }
export const VIRTUAL_LABEL = { np: 'NPのみ', atk: 'ATKのみ', both: 'NPとATKのみ', free: '自由' } as const
/** 仮想礼装を計算用の礼装にする（自由は、ATK・開始時 NP に加えて攻撃力・カード性能・宝具威力アップを持つ） */
export function virtualToSpec(v: VirtualCe): CeSpec {
  const base = virtualCeSpec(v.kind === 'free' ? 'both' : v.kind, v.kind === 'np' ? 0 : v.atk, v.kind === 'atk' ? 0 : Math.round(v.np * 100))
  if (v.kind !== 'free') return base
  const buff = (buffType: string, pct?: number): Effect[] => pct
    ? [{ kind: 'buff', target: 'self', buffType, label: BOOST_LABEL[buffType], passive: { kind: 'ce' }, value: Math.round(pct * 10), turn: -1, count: -1, rate: 1000, cond: { self: [], selfAnd: false, op: [], opAnd: false, holder: [], holderNegative: false }, targetTraits: [] }]
    : []
  return {
    ...base,
    key: `${base.key}:${v.atkUp ?? 0}:${v.cardUp ?? 0}:${v.npUp ?? 0}`,
    name: '仮想礼装（自由）',
    effects: [...base.effects, ...buff('upAtk', v.atkUp), ...buff('upCommandall', v.cardUp), ...buff('upNpdamage', v.npUp)],
  }
}
