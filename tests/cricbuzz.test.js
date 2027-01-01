import test from "node:test";
import assert from "node:assert/strict";
import {
  cricbuzzMatchCenterLink,
  matchCricbuzzToFixture,
  parseRecentOverBalls,
} from "../src/utils/cricbuzzHelpers.js";

test("matchCricbuzzToFixture matches stream titles to live and completed Cricbuzz fixtures", () => {
  const payload = {
    live: [{
      matchId: "169787",
      seriesName: "India Women tour of South Africa 2026",
      isLive: true,
      isFinished: false,
      team1: { name: "India Women", shortName: "INDW" },
      team2: { name: "South Africa Women", shortName: "RSAW" },
    }],
    recent: [{
      matchId: "167571",
      seriesName: "Big Bash League 2026-27",
      isLive: false,
      isFinished: true,
      team1: { name: "Hobart Hurricanes", shortName: "HBH" },
      team2: { name: "Brisbane Heat", shortName: "BRH" },
    }],
    upcoming: [],
  };

  assert.equal(matchCricbuzzToFixture("India Women vs South Africa Women (3rd T20I)", payload)?.matchId, "169787");
  assert.equal(matchCricbuzzToFixture("Hobart Hurricanes vs Brisbane Heat", payload)?.matchId, "167571");
  assert.equal(matchCricbuzzToFixture("BRH vs HBH", payload)?.matchId, "167571");
  assert.equal(matchCricbuzzToFixture("Arsenal vs Chelsea", payload), null);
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
