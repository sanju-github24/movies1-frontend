import test from "node:test";
import assert from "node:assert/strict";
import {
  cricbuzzMatchCenterLink,
  matchCricbuzzToFixture,
  deriveSeriesFromMatches,
  joinSeriesWithStreams,
  matchStreamEntryToCricbuzz,
  isCricketEntry,
  matchHighlightsForCricbuzzMatch,
  matchHighlightsForSeries,
  extractSeriesCardMeta,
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

  assert.equal(matchStreamEntryToCricbuzz(series[0].matches[0], streams)?.name, "Central Stags vs Canterbury");
  assert.equal(isCricketEntry({ category: "Cricket", event: "Big Bash League", name: "SYT vs PRS" }), true);
  assert.equal(isCricketEntry({ category: "Football", event: "EPL", name: "Arsenal vs Chelsea" }), false);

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

test("matchHighlightsForCricbuzzMatch and matchHighlightsForSeries match MovieBox highlights cleanly", () => {
  const highlights = [
    { subjectId: "1", title: "Brisbane Heat v Adelaide Strikers | Match 15 Highlights | #BBL16", releaseDate: "2026-12-28" },
    { subjectId: "2", title: "Final-over drama: Heat v Strikers", releaseDate: "2026-12-28" },
    { subjectId: "3", title: "Bedingham heroics leave England facing record chase | SAvENG D3 Centurion", releaseDate: "2026-12-28" },
    { subjectId: "4", title: "Overlooking Rajat Patidar reflects inconsistency in selection: Ambati Rayudu", releaseDate: "2026-12-28" },
  ];

  const bblMatch15 = {
    matchId: "167560",
    seriesName: "Big Bash League 2026-27",
    matchDesc: "15th Match",
    matchFormat: "T20",
    startDate: Date.parse("2026-12-28T08:00:00Z"),
    team1: { name: "Brisbane Heat", shortName: "BRH" },
    team2: { name: "Adelaide Strikers", shortName: "ADS" },
  };
  const bblMatch20 = {
    ...bblMatch15,
    matchId: "167599",
    matchDesc: "20th Match",
  };
  const saEngMatch = {
    matchId: "170001",
    seriesName: "England tour of South Africa, 2026-27",
    matchDesc: "2nd Test",
    matchFormat: "TEST",
    startDate: Date.parse("2026-12-26T08:00:00Z"),
    team1: { name: "South Africa", shortName: "RSA" },
    team2: { name: "England", shortName: "ENG" },
  };

  assert.equal(matchHighlightsForCricbuzzMatch(bblMatch15, highlights).length, 2);
  assert.equal(matchHighlightsForCricbuzzMatch(bblMatch20, highlights).some((x) => x.subjectId === "1"), false);
  assert.equal(matchHighlightsForCricbuzzMatch(saEngMatch, highlights)[0]?.subjectId, "3");
  const serHits = matchHighlightsForSeries({ seriesName: "Big Bash League 2026-27", matches: [bblMatch15] }, highlights);
  assert.equal(serHits.length, 2);
  assert.equal(serHits.some((x) => x.subjectId === "4"), false);

  const bilateralMeta = extractSeriesCardMeta({
    seriesName: "Zimbabwe tour of India, 2027",
    isTournament: false,
    upcomingCount: 3,
    featuredTeams: [{ name: "India", shortName: "IND" }, { name: "Zimbabwe", shortName: "ZIM" }],
  });
  assert.equal(bilateralMeta.isBilateral, true);
  assert.equal(bilateralMeta.team1.shortName, "IND");
  assert.equal(bilateralMeta.team2.shortName, "ZIM");

  const tourneyMeta = extractSeriesCardMeta({
    seriesName: "Big Bash League 2026-27",
    isTournament: true,
    upcomingCount: 24,
  });
  assert.equal(tourneyMeta.isBilateral, false);
  assert.equal(tourneyMeta.emblem, "BBL");
});
