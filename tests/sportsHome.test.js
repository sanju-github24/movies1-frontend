import test from "node:test";
import assert from "node:assert/strict";
import {
  detectSportKey,
  normalizeCricbuzzToMatch,
  normalizeFootballToMatch,
  normalizeNbaToMatch,
  normalizeStreamEntryToMatch,
  dedupeMatches,
  buildMatchKeySet,
  excludeMatchesByKeys,
  filterMatchList,
  buildAvailableSportTabs,
} from "../src/utils/sportsNormalize.js";
import {
  parseSportsTimeMs,
  formatMatchDateTimeLocal,
  formatStartsInWithin3h,
} from "../src/utils/sportsTime.js";
import { buildIcsContent, toggleMatchReminder, loadReminders } from "../src/utils/matchReminders.js";

test("detectSportKey maps tournament/league hints accurately", () => {
  assert.equal(detectSportKey("Big Bash League T20"), "cricket");
  assert.equal(detectSportKey("English Premier League"), "football");
  assert.equal(detectSportKey("NBA Regular Season"), "basketball");
  assert.equal(detectSportKey("ATP Tour Finals"), "tennis");
  assert.equal(detectSportKey("Formula 1 GP"), "other");
});

test("dedupeMatches merges live stream entry with live Cricbuzz/Football/NBA scores into one record", () => {
  const cb = {
    matchId: "12345",
    seriesName: "Ashes 2026",
    matchDesc: "3rd Test",
    isLive: true,
    team1: { name: "Australia", shortName: "AUS", innings: [{ runs: 312, wickets: 6, overs: "88.2" }] },
    team2: { name: "England", shortName: "ENG", innings: [] },
    status: "Australia lead by 64 runs",
  };
  const streamEntry = {
    label: "Willow",
    poster: "https://example.com/p.jpg",
    item: { id: "w1", name: "Australia vs England", category: "Cricket" },
    sources: [{ label: "WILLOW - ALT", src: "https://example.com/live.m3u8" }],
  };

  const sNorm = normalizeStreamEntryToMatch(streamEntry, {
    isLive: true,
    cricbuzzData: { live: [cb], recent: [], upcoming: [] },
  });
  const cNorm = normalizeCricbuzzToMatch(cb, "live", [], []);
  const deduped = dedupeMatches([sNorm, cNorm]);

  assert.equal(deduped.length, 1);
  assert.equal(deduped[0].canWatch, true);
  assert.equal(deduped[0].home.score, "312/6");
  assert.equal(deduped[0].sources.length, 1);
});

test("excludeMatchesByKeys removes live duplicates from non-live Football and NBA lists", () => {
  const fbLive = normalizeFootballToMatch(
    {
      gameId: "9001",
      league: { name: "Premier League" },
      home: { name: "Arsenal", abbreviation: "ARS", score: "2" },
      away: { name: "Chelsea", abbreviation: "CHE", score: "1" },
      status: { shortDetail: "67'" },
    },
    "live"
  );
  const fbDup = normalizeFootballToMatch(
    {
      gameId: "9001",
      league: { name: "Premier League" },
      home: { name: "Arsenal", abbreviation: "ARS", score: "2" },
      away: { name: "Chelsea", abbreviation: "CHE", score: "1" },
      status: { shortDetail: "67'" },
    },
    "finished"
  );
  const fbOther = normalizeFootballToMatch(
    {
      gameId: "9002",
      league: { name: "La Liga" },
      home: { name: "Barcelona", abbreviation: "BAR" },
      away: { name: "Sevilla", abbreviation: "SEV" },
      date: "2027-01-03T18:00:00Z",
      status: { shortDetail: "Tomorrow" },
    },
    "upcoming"
  );
  const nbaDone = normalizeNbaToMatch(
    {
      gameId: "4001",
      away: { name: "Boston Celtics", abbreviation: "BOS", score: "110" },
      home: { name: "Miami Heat", abbreviation: "MIA", score: "102" },
      status: { shortDetail: "Final" },
    },
    "finished"
  );

  const liveKeys = buildMatchKeySet([fbLive]);
  const nonLiveFb = excludeMatchesByKeys([fbDup, fbOther], liveKeys);
  assert.equal(nonLiveFb.length, 1);
  assert.equal(nonLiveFb[0].id, "fb-9002");
  assert.equal(nbaDone.home.winner, true);
});

test("filterMatchList and buildAvailableSportTabs filter by sport, status, and today accurately", () => {
  const nowMs = Date.UTC(2027, 0, 2, 10, 0, 0);
  const items = [
    { id: "c1", sport: "cricket", status: "live", startMs: nowMs - 3600_000 },
    { id: "f1", sport: "football", status: "upcoming", startMs: nowMs + 7200_000 },
    { id: "f2", sport: "football", status: "ft", startMs: nowMs - 86400_000 },
    { id: "b1", sport: "basketball", status: "live", startMs: nowMs - 1000_000 },
  ];

  const tabs = buildAvailableSportTabs(items);
  assert.deepEqual(
    tabs.map((t) => `${t.id}:${t.live}`),
    ["all:2", "cricket:1", "football:0", "basketball:1"]
  );
  assert.deepEqual(
    filterMatchList(items, { sport: "football", status: "upcoming", nowMs }).map((x) => x.id),
    ["f1"]
  );
  assert.deepEqual(
    filterMatchList(items, { sport: "all", status: "finished", nowMs }).map((x) => x.id),
    ["f2"]
  );
});

test("sportsTime converts EST to viewer timezone and formats Today/Tomorrow/Starts in cleanly", () => {
  // 2027-01-02T05:30:00Z == 11:00 AM IST on Jan 2
  const nowMs = Date.UTC(2027, 0, 2, 5, 30, 0);
  // 2027-01-02T08:15:00Z == 1:45 PM IST on Jan 2
  const todayIso = "2027-01-02T08:15:00Z";
  assert.equal(
    formatMatchDateTimeLocal(todayIso, { nowMs, timeZone: "Asia/Kolkata" }),
    "Today, 1:45 PM"
  );

  // "1/2 - 10:00 PM EST" == 2027-01-03T03:00:00Z == 8:30 AM IST on Jan 3 (Tomorrow in IST)
  const estStr = "1/2 - 10:00 PM EST";
  const parsedEst = parseSportsTimeMs(estStr, nowMs);
  assert.equal(parsedEst, Date.UTC(2027, 0, 3, 3, 0, 0));
  assert.equal(
    formatMatchDateTimeLocal(parsedEst, { nowMs, timeZone: "Asia/Kolkata" }),
    "Tomorrow, 8:30 AM"
  );

  // Later date: 2027-01-05T03:00:00Z -> "Tue 5 Jan, 8:30 AM"
  const tueStr = "2027-01-05T03:00:00Z";
  assert.equal(
    formatMatchDateTimeLocal(tueStr, { nowMs, timeZone: "Asia/Kolkata" }),
    "Tue 5 Jan, 8:30 AM"
  );

  // Starts within 3 hours: +2h 14m
  assert.equal(formatStartsInWithin3h(nowMs + (2 * 60 + 14) * 60_000, nowMs), "Starts in 2h 14m");
  assert.equal(formatStartsInWithin3h(nowMs + 4 * 3600_000, nowMs), "");
});

test("matchReminders builds valid .ics calendar invite and routes APK AnchorNative vs cleanup cleanly", async () => {
  const ics = buildIcsContent({
    id: "m-101",
    title: "India vs Australia",
    startMs: Date.UTC(2027, 0, 3, 8, 30, 0),
    competition: "Border-Gavaskar Trophy",
    venue: "Sydney Cricket Ground",
  });
  assert.match(ics, /BEGIN:VCALENDAR/);
  assert.match(ics, /SUMMARY:India vs Australia/);
  assert.match(ics, /TRIGGER:-PT15M/);

  let nativeArgs = null;
  globalThis.window = {
    AnchorNative: {
      scheduleReminder: (id, title, ms) => { nativeArgs = { id, title, ms }; },
    },
  };
  const added = await toggleMatchReminder({
    id: "cb-99",
    home: { name: "India" },
    away: { name: "England" },
    startMs: 1800000000000,
  }, {});
  assert.equal(added.action, "added");
  assert.equal(added.method, "apk");
  assert.equal(nativeArgs.id, "cb-99");
  assert.equal(nativeArgs.title, "India vs England");

  const removed = await toggleMatchReminder({ id: "cb-99" }, added.nextMap);
  assert.equal(removed.action, "removed");
  assert.equal(Object.keys(removed.nextMap).length, 0);
  assert.deepEqual(loadReminders(), {});
  delete globalThis.window;
});
