import test from "node:test";
import assert from "node:assert/strict";
import { isAdminEmail, isAdminAccess, resolveActiveEmail } from "../src/utils/adminAuth.js";

test("isAdminAccess authorizes Google OAuth admin login without Supabase password session", () => {
  const googleAdmin = { _id: "u1", email: "Sanjusanjay0444@gmail.com", hasGoogle: true, isAdmin: true };
  assert.equal(isAdminEmail("Sanjusanjay0444@gmail.com"), true);
  assert.equal(isAdminEmail("someone@gmail.com"), false);

  // Google login (AppContext userData + isLoggedIn) works when Supabase session is null
  assert.equal(isAdminAccess({ session: null, userData: googleAdmin, isLoggedIn: true, isAdmin: false }), true);
  assert.equal(isAdminAccess({ session: null, userData: { email: "sanjusanjay0444@gmail.com" }, isLoggedIn: false, isAdmin: false }), true);
  assert.equal(resolveActiveEmail({ session: null, userData: googleAdmin }), "sanjusanjay0444@gmail.com");

  // Password/Supabase session also continues working
  assert.equal(isAdminAccess({ session: { user: { email: "sanjusanjay0444@gmail.com" } }, userData: null }), true);

  // Non-admin Google user stays blocked from admin panel
  assert.equal(isAdminAccess({ session: null, userData: { email: "viewer@gmail.com" }, isLoggedIn: true, isAdmin: false }), false);
});
