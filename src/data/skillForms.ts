/** 霊基（姿）でスキル・宝具・顔が変わるサーヴァントの姿 */
export interface SkillForm {
  label: string
  /** スキル番号 → スキル ID */
  skills: Record<number, number>
  /** この姿の宝具（段階で宝具が変わる騎）。指定があると宝具は選べない */
  np?: number
  /** この姿の顔画像 */
  face?: string
}

const face = (id: number) => `https://static.atlasacademy.io/JP/Faces/f_${id}.png`

/**
 * 霊基（姿）でスキルが入れ替わるサーヴァント。先頭が既定。ほかのサーヴァントは常に強化後のスキルを使う
 * （マシュは優先度の最も高いスキルが通常の姿でないので、既定もここで決める）
 */
export const SKILL_FORMS: Record<number, SkillForm[]> = {
  800100: [
    { label: '現在（聖剣装填前）', skills: { 1: 2476450, 2: 2550, 3: 133550 }, face: face(8001900) },
    { label: 'オルテナウス', skills: { 1: 744450, 2: 460250, 3: 2162350 }, face: face(8001500) },
  ],
  4000100: [
    { label: '第三再臨', skills: { 1: 2512650, 2: 2513450, 3: 2514650 }, face: face(40001002) },
    { label: '第一・第二再臨', skills: { 1: 2516650, 2: 2517450, 3: 2518650 }, face: face(40001000) },
  ],
  // プトレマイオス・メリュジーヌは、戦闘中にスキル 3 でもう一方の姿に変わる
  205000: [
    { label: '第一・第二段階', skills: { 3: 2281650 }, np: 205001, face: face(2050000) },
    { label: '第三段階', skills: { 3: 2281675 }, np: 205002, face: face(2050002) },
  ],
  304800: [
    { label: '第一・第二段階', skills: { 3: 888550 }, np: 304801, face: face(3048000) },
    { label: '第三段階', skills: { 3: 888575 }, np: 304802, face: face(3048002) },
  ],
}

/** 選んでいる姿の番号（保存しているのはスキル ID なので、全部一致するもの。無ければ既定） */
/** 顔をサイト内の画像に差し替える（同梱データがあるとき。scripts/fetch-data.ts が全再臨の顔を同梱する） */
export function useBundledFormFaces(): void {
  for (const form of Object.values(SKILL_FORMS).flat())
    if (form.face) form.face = form.face.replace(/^https:\/\/static\.atlasacademy\.io\/JP\/Faces\/(.+)\.png$/, 'data/JP/face/$1.jpg')
}

export function formIndex(svtId: number, skillIds?: Record<number, number>): number {
  const at = SKILL_FORMS[svtId]?.findIndex((f) => Object.entries(f.skills).every(([n, id]) => skillIds?.[Number(n)] === id)) ?? -1
  return Math.max(0, at)
}

export const formOf = (svtId: number, skillIds?: Record<number, number>): SkillForm | undefined => SKILL_FORMS[svtId]?.[formIndex(svtId, skillIds)]
