// 밝음 · 어두움 — 운영체제 설정(prefers-color-scheme)을 따른다(테마 변수는 html[data-theme]에 걸림 · 데모 A와 같은 테마)
const dark = matchMedia("(prefers-color-scheme: dark)")
const apply = () =>
  (document.documentElement.dataset.theme = dark.matches ? "dark" : "light")
apply()
dark.addEventListener("change", apply)
