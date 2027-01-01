import test from "node:test";
import assert from "node:assert/strict";
import {
  cricbuzzMatchCenterLink,
  matchCricbuzzToFixture,
  deriveSeriesFromMatches,
  joinSeriesWithStreams,
  parseRecentOverBalls,
} from "../src/utils/cricbuzzHelpers.js";

test("matchCricbuzzToFixture matches stream titles strictly without gender, team, format, or ordinal mismatches", () => {
  const payload = {
    live: [{
      matchId: "169787",
      seriesName: "India Women tour of South Africa 2026",
      matchDesc: "3rd T20I",
      matchFormat: "T20",
      isLive: true,
      isFinished: false,
      team1: { name: "India Women", shortName: "INDW" },
      team2: { name: "South Africa Women", shortName: "RSAW" },
    }],
    recent: [{
      matchId: "167571",
      seriesName: "Big Bash League 2026-27",
      matchDesc: "20th Match",
      matchFormat: "T20",
      isLive: false,
      isFinished: true,
      team1: { name: "Hobart Hurricanes", shortName: "HBH" },
      team2: { name: "Brisbane Heat", shortName: "BRH" },
    }],
    upcoming: [{
      matchId: "175881",
      seriesName: "Super Smash 2026-27",
      matchDesc: "7th Match",
      matchFormat: "T20",
      isLive: false,
      isFinished: false,
      isUpcoming: true,
      startDate: Date.now() + 8 * 3600_000,
      team1: { name: "Central Stags", shortName: "CEN" },
      team2: { name: "Canterbury", shortName: "CNTBRY" },
    }],
  };

  assert.equal(matchCricbuzzToFixture("India Women vs South Africa Women (3rd T20I)", payload)?.matchId, "169787");
  assert.equal(matchCricbuzzToFixture("India vs South Africa", payload), null); // never mismatch Men -> Women
  assert.equal(matchCricbuzzToFixture("Hobart Hurricanes vs Brisbane Heat", payload)?.matchId, "167571");
  assert.equal(matchCricbuzzToFixture("BRH vs HBH", payload)?.matchId, "167571");
  assert.equal(matchCricbuzzToFixture("CEN vs CNTBRY", payload)?.matchId, "175881");
  assert.equal(matchCricbuzzToFixture("Central Stags vs Canterbury (1st Test)", payload), null); // format conflict
  assert.equal(matchCricbuzzToFixture("Arsenal vs Chelsea", payload), null);
});

test("joinSeriesWithStreams joins matching JSON streams and keeps unmatched scheduled series matches", () => {
  const now = Date.now();
  const series = [{
    seriesId: "13347",
    seriesName: "Super Smash 2026-27",
    category: "League",
    liveCount: 1,
    upcomingCount: 1,
    recentCount: 0,
    matches: [
      {
        matchId: "175881",
        seriesId: "13347",
        seriesName: "Super Smash 2026-27",
        matchDesc: "7th Match",
        matchFormat: "T20",
        isLive: true,
        startDate: now - 3600_000,
        team1: { name: "Central Stags", shortName: "CEN" },
        team2: { name: "Canterbury", shortName: "CNTBRY" },
      },
      {
        matchId: "175885",
        seriesId: "13347",
        seriesName: "Super Smash 2026-27",
        matchDesc: "8th Match",
        matchFormat: "T20",
        isLive: false,
        isUpcoming: true,
        startDate: now + 5 * 24 * 3600_000,
        team1: { name: "Central Stags", shortName: "CEN" },
        team2: { name: "Canterbury", shortName: "CNTBRY" },
      },
    ],
  }];

  const streams = [
    { name: "Central Stags vs Canterbury", event: "Super Smash", startMs: now - 3600_000, sources: [{ name: "WILLOW" }] },
    { name: "India vs South Africa", event: "ODI Series", startMs: now, sources: [{ name: "WILLOW" }] },
  ];

  const joined = joinSeriesWithStreams(series, streams);
  assert.equal(joined.length, 1);
  assert.equal(joined[0].playableCount, 1);
  assert.equal(joined[0].matches[0].hasStream, true);
  assert.equal(joined[0].matches[0].streamItem.name, "Central Stags vs Canterbury");
  // Same two teams 5 days later must NOT attach today's stream
  assert.equal(joined[0].matches[1].hasStream, false);
  assert.equal(joined[0].matches[1].streamItem, null);

  const fallbackGrouped = deriveSeriesFromMatches({
    live: [],
    upcoming: [],
    recent: [{ matchId: "167571", seriesId: "12731", seriesName: "Big Bash League 2026-27", isFinished: true }],
  });
  assert.equal(fallbackGrouped.length, 1);
  assert.equal(fallbackGrouped[0].seriesName, "Big Bash League 2026-27");
});

test("cricbuzzMatchCenterLink builds valid /match-center hash link and parseRecentOverBalls parses over strips", () => {
  const link = cricbuzzMatchCenterLink({
    matchId: "167571",
    seriesName: "Big Bash League 2026-27",
    team1: { name: "Hobart Hurricanes", shortName: "HBH" },
    team2: { name: "Brisbane Heat", shortName: "BRH" },
  });
  assert.match(link, /^\/match-center\/[A-Za-z0-9_-]+$/);

  const tokens = parseRecentOverBalls("... 6 2 | 1 W 6", 18);
  assert.deepEqual(
    tokens.map((t) => `${t.kind}:${t.label}`),
    ["ball:6", "ball:2", "sep:18", "ball:1", "ball:W", "ball:6"],
  );
});
