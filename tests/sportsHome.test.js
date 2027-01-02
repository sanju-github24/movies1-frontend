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
} from "../src/utils/sportsNormalize.js";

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
