// 所持サーヴァントの登録と、編成やクエスト計算で使っている値の違い。
import { grandGroup } from './store'
import type { AppState, ServantEntry } from './store'

const skills = (v: number[]) => v.map((x) => x || '-').join('/')
const auto = (v: number | undefined) => (v === undefined ? '自動' : String(v))

/** 比べる項目。show が無いものは「変更あり」とだけ出す */
const FIELDS: { key: keyof ServantEntry; label: string; norm: (e: ServantEntry) => unknown; show?: (e: ServantEntry) => string }[] = [
  { key: 'level', label: 'Lv', norm: (e) => e.level, show: (e) => String(e.level) },
  { key: 'npLevel', label: '宝具Lv', norm: (e) => e.npLevel, show: (e) => String(e.npLevel) },
  { key: 'skills', label: 'スキル', norm: (e) => e.skills, show: (e) => skills(e.skills) },
  { key: 'appends', label: 'アペンド', norm: (e) => e.appends, show: (e) => skills(e.appends) },
  { key: 'fou', label: 'フォウ', norm: (e) => e.fou, show: (e) => String(e.fou) },
  { key: 'grand', label: 'グランド', norm: (e) => !!e.grand, show: (e) => (e.grand ? 'あり' : 'なし') },
  { key: 'bond', label: '絆Lv', norm: (e) => e.bond ?? 0, show: (e) => String(e.bond ?? 0) },
  { key: 'npSeconds', label: '宝具秒数', norm: (e) => e.npSeconds ?? null, show: (e) => auto(e.npSeconds) },
  { key: 'npId', label: '宝具の種類', norm: (e) => e.npId ?? null },
  { key: 'skillIds', label: 'スキルの形態', norm: (e) => Object.entries(e.skillIds ?? {}).sort() },
  { key: 'ceId', label: '概念礼装の指定', norm: (e) => e.ceId ?? null },
  { key: 'cePresetId', label: '概念礼装グループ', norm: (e) => e.cePresetId ?? null },
]

export interface FieldDiff {
  key: keyof ServantEntry
  label: string
  /** 「所持の値 → 今の値」 */
  text: string
}

export interface OwnedDiff {
  own: ServantEntry
  diffs: FieldDiff[]
  /** 違いの内容を表す文字列（同じ内容かの判定に使う） */
  sig: string
}

function compare(own: ServantEntry, entry: ServantEntry): OwnedDiff | null {
  const changed = FIELDS.filter((f) => JSON.stringify(f.norm(own)) !== JSON.stringify(f.norm(entry)))
  if (!changed.length) return null
  return {
    own,
    diffs: changed.map((f) => ({ key: f.key, label: f.label, text: f.show ? `${f.label} ${f.show(own)} → ${f.show(entry)}` : `${f.label}（変更あり）` })),
    sig: JSON.stringify(changed.map((f) => [f.key, f.norm(own), f.norm(entry)])),
  }
}

/** 所持の登録との違い。所持していない・同じなら null（同じ騎を複数登録しているときは、どれかと同じなら null） */
export function diffFromOwned(owned: ServantEntry[], entry: ServantEntry): OwnedDiff | null {
  const same = owned.filter((e) => e.svtId === entry.svtId)
  if (!same.length || same.some((e) => !compare(e, entry))) return null
  return compare(same[0], entry)
}

/** 違う項目だけを取り出す */
export const changedValues = (entry: ServantEntry, d: OwnedDiff): Partial<ServantEntry> => Object.fromEntries(d.diffs.map((f) => [f.key, entry[f.key]]))

/** 違う項目を所持の値に戻す（uid などはそのまま） */
export const resetToOwned = (entry: ServantEntry, d: OwnedDiff): ServantEntry => ({ ...entry, ...changedValues(d.own, d) })

/** 所持の登録を、使っている値で更新する。グランドはクラス枠ごとに 1 騎（basics でクラスを引く） */
export function updateOwned(s: AppState, entry: ServantEntry, d: OwnedDiff, basics?: Map<number, { className: string }>): AppState {
  const patch = changedValues(entry, d)
  const groupOf = (id: number) => {
    const c = basics?.get(id)?.className
    return c === undefined ? undefined : grandGroup(c)
  }
  const group = groupOf(d.own.svtId)
  return {
    ...s,
    owned: s.owned.map((e) => (e.uid === d.own.uid ? { ...e, ...patch } : patch.grand && e.grand && group !== undefined && groupOf(e.svtId) === group ? { ...e, grand: false } : e)),
  }
}
