/** AppMedia 内をサーヴァント名で検索する URL（記事の URL は持たない） */
export function appmediaSearchUrl(name: string): string {
  return `https://appmedia.jp/?s=${encodeURIComponent(`${name} FGO`)}`
}
