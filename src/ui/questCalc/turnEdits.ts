// 手順（ターンごとのスキルとカード）を書き換える操作。
import type { QcSkill, QcTurn, QcTurnResult } from '../../calc/questCalc'
import type { Saved } from './saved'

type Actor = string | 'mc'

/** turn ターン目以前で、そのスキルを最後に使った手順（取り消せなければ null） */
export function findUse(turns: QcTurn[], turn: number, actor: Actor, slot: number, sameWaveOnly: boolean): { turn: number; skill: number } | null {
  for (let k = turn; k >= 0; k--) {
    const skill = turns[k].skills.findLastIndex((s) => s.actor === actor && s.slot === slot)
    if (skill >= 0) return sameWaveOnly && turns[k].wave !== turns[turn].wave ? null : { turn: k, skill }
  }
  return null
}

/**
 * i ターン目にスキルを足した手順を返す。
 * run を渡すと（「このターンで使う」）、CT で使えなくなる分の使用（前のターン）と、
 * これを足したことで使えなくなる使用（後のターン）を手順から消す。
 */
export function addSkill(
  turns: QcTurn[],
  i: number,
  apply: (t: QcTurn) => QcTurn,
  actor: Actor,
  slot: number,
  run: ((turns: QcTurn[]) => QcTurnResult[]) | null,
): QcTurn[] {
  const before = turns[i].skills
  const withNew = apply(turns[i])
  let list = turns.map((t, k) => (k === i ? withNew : t))
  const added = withNew.skills.find((s) => !before.includes(s))
  if (!run || !added) return list
  const same = (s: QcSkill) => s.actor === actor && s.slot === slot
  const without = () => list.map((t, k) => (k === i ? { ...t, skills: t.skills.filter((s) => s !== added) } : t))
  const drop = (k: number, gone: QcSkill) => (list = list.map((t, n) => (n === k ? { ...t, skills: t.skills.filter((s) => s !== gone) } : t)))
  // CT が残っていれば、直前の使用を消す
  for (;;) {
    const r = run(without())[i]
    if (!((actor === 'mc' ? r.mcCooldowns[slot] : r.cooldowns[actor]?.[slot]) > 0)) break
    const k = list.findLastIndex((t, n) => n < i && t.skills.some(same))
    if (k < 0) break
    drop(k, list[k].skills.findLast(same)!)
  }
  // 後のターンで、この使用のせいで使えなくなったものを消す
  for (;;) {
    const old = without()
    const failed = new Set(run(old).flatMap((r, k) => old[k].skills.filter((_, n) => r.skillErrors[n])))
    const result = run(list)
    const k = list.findIndex((t, n) => n > i && t.skills.some((s, m) => same(s) && result[n].skillErrors[m] && !failed.has(s)))
    if (k < 0) break
    drop(k, list[k].skills.find((s, m) => same(s) && result[k].skillErrors[m] && !failed.has(s))!)
  }
  return list
}

/** i ターン目の手順の index 番目（スキルかカード）を、別のターンへ移す */
export function moveStep(turns: QcTurn[], i: number, kind: 'skills' | 'cards', index: number, toId: string): QcTurn[] {
  const to = turns.find((t) => t.id === toId)
  const from = turns[i]
  if (!to) return turns
  if (kind === 'cards') {
    if (to.cards.length >= 3) return turns
    const card = from.cards[index]
    return turns.map((t) => (t === from ? { ...t, cards: t.cards.filter((_, k) => k !== index) } : t === to ? { ...t, cards: [...t.cards, card] } : t))
  }
  const skill = { ...from.skills[index], enemy: to.target }
  return turns.map((t) => (t === from ? { ...t, skills: t.skills.filter((_, k) => k !== index) } : t === to ? { ...t, skills: [...t.skills, skill] } : t))
}

/** 騎の札（key は buster0 など）のコマンドコード・カード強化を入れる（setting が無ければ消す） */
export function withCardSetting(saved: Saved, uid: string, key: string, setting: NonNullable<Saved['members'][number]['cardSettings']>[string] | null | undefined): Saved {
  return {
    ...saved,
    members: saved.members.map((m) => {
      if (m.entry.uid !== uid) return m
      const rest = { ...m.cardSettings }
      if (setting) rest[key] = setting
      else delete rest[key]
      return { ...m, cardSettings: rest }
    }),
  }
}
