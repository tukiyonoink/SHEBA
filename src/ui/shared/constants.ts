// クラス・属性の表示名と並び順。

export const CLASS_LABEL: Record<string, string> = {
  saber: 'セイバー',
  archer: 'アーチャー',
  lancer: 'ランサー',
  rider: 'ライダー',
  caster: 'キャスター',
  assassin: 'アサシン',
  berserker: 'バーサーカー',
  shielder: 'シールダー',
  ruler: 'ルーラー',
  alterEgo: 'アルターエゴ',
  avenger: 'アヴェンジャー',
  moonCancer: 'ムーンキャンサー',
  foreigner: 'フォーリナー',
  pretender: 'プリテンダー',
  beast: 'ビースト',
}

/** クラスの表示順 */
export const CLASS_ORDER = [
  'saber',
  'archer',
  'lancer',
  'rider',
  'caster',
  'assassin',
  'berserker',
  'shielder',
  'ruler',
  'avenger',
  'alterEgo',
  'moonCancer',
  'foreigner',
  'pretender',
  'beast',
]

/** 一覧でのクラス分け。ビースト系の別クラス（beastEresh・unBeastOlgaMarie）はビーストに入れる */
export const classKey = (className: string) => (/beast/i.test(className) ? 'beast' : CLASS_ORDER.includes(className) ? className : 'other')

export const ATTRIBUTE_LABEL: Record<string, string> = {
  human: '人',
  sky: '天',
  earth: '地',
  star: '星',
  beast: '獣',
}
