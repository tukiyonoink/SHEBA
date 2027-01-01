// サイトに同梱する画像のうち、画面のコードに URL を直接書くもの。
// データ生成スクリプト（node）からも読むので、依存は増やさない。

/** クラスアイコン（Atlas の金枠アイコン）の ID */
export const CLASS_ICON_ID: Record<string, number> = {
  saber: 1,
  archer: 2,
  lancer: 3,
  rider: 4,
  caster: 5,
  assassin: 6,
  berserker: 7,
  shielder: 8,
  ruler: 9,
  alterEgo: 10,
  avenger: 11,
  moonCancer: 23,
  foreigner: 25,
  pretender: 28,
  beast: 33,
}

const STATIC = 'https://static.atlasacademy.io/JP/'

export const classIconUrl = (id: number) => `${STATIC}ClassIcons/class3_${id}.png`
/** この値を足した番号は、スキルではなく状態（バフ）のアイコン */
export const BUFF_ICON = 100000
export const skillIconUrl = (n: number) =>
  n >= BUFF_ICON ? `${STATIC}BuffIcons/bufficon_${n - BUFF_ICON}.png` : `${STATIC}SkillIcons/skill_${String(n).padStart(5, '0')}.png`
export const ATK_FOU_IMAGE = `${STATIC}Faces/f_96704000.png`

/** 同梱した画像の置き場所（サイト内の相対パス。scripts/face-refs.ts の assetStore が置く） */
export const bundledAsset = (url: string) => url.replace(STATIC, 'data/JP/asset/')
