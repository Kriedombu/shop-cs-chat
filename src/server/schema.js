// 뜰 때 만드는 스키마. 표는 그 기능을 만드는 순서에서 더한다(B2 데이터 모델 문서가 기준)
// boot: 이 파일을 채운 세대 하나만 — 「채우기 두 번」을 DB에서도 막는다(id = 1 하나뿐)

export const SCHEMA = `
CREATE TABLE boot (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  generation TEXT NOT NULL,
  filled_at TEXT NOT NULL
);
CREATE TABLE tenant (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL
);
`
