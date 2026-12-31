/** 「地点 / クエスト名」。地点名の無いクエストは名前だけ */
export const questTitle = (q: { spotName: string; name: string }) => (q.spotName ? `${q.spotName} / ${q.name}` : q.name)
