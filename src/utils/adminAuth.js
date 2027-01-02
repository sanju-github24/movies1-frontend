export const ADMIN_EMAILS = ["sanjusanjay0444@gmail.com"];

export function isAdminEmail(email) {
  const clean = String(email || "").trim().toLowerCase();
  return Boolean(clean && ADMIN_EMAILS.includes(clean));
}

export function resolveActiveEmail({ session = null, userData = null } = {}) {
  return String(session?.user?.email || userData?.email || "").trim().toLowerCase();
}

export function isAdminAccess({ session = null, userData = null, isLoggedIn = false, isAdmin = false } = {}) {
  if (isAdminEmail(session?.user?.email)) return true;
  if (isAdminEmail(userData?.email)) return true;
  if (Boolean(isLoggedIn) && Boolean(isAdmin || userData?.isAdmin)) return true;
  return false;
}
