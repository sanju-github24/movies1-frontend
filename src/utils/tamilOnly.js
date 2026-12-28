const TAMIL_ONLY_CODE = /^ta(?:m|mil)?$/i;

/** Returns true only when the title's original language and known tracks are strictly Tamil. */
export function isTamilOnlyTitle({ original = "", languages = [] } = {}) {
  const orig = String(original || "").trim();
  const list = (Array.isArray(languages)
    ? languages
    : String(languages || "").split(/[,/|·+]+/))
    .map((l) => String(l || "").trim())
    .filter(Boolean);

  if (orig && !TAMIL_ONLY_CODE.test(orig)) return false;
  if (list.length > 0 && !list.every((l) => TAMIL_ONLY_CODE.test(l))) return false;
  return Boolean(TAMIL_ONLY_CODE.test(orig) || (list.length > 0 && list.every((l) => TAMIL_ONLY_CODE.test(l))));
}
