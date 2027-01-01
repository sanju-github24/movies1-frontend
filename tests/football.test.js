import test from "node:test";
import assert from "node:assert/strict";
import {
  espnFootballCenterLink,
  matchFootballToFixture,
  splitFootballGoalsBySide,
} from "../src/utils/footballHelpers.js";

test("matchFootballToFixture matches clubs strictly and guards gender leagues", () => {
  const payload = {
    live: [{
      gameId: "401879660",
      isLive: true,
      isFinished: false,
      league: { name: "English League Championship" },
      home: { id: "391", name: "Millwall", shortName: "Millwall", abbreviation: "MIL" },
      away: { id: "380", name: "Wolverhampton Wanderers", shortName: "Wolves", abbreviation: "WOL" },
    }],
    recent: [{
      gameId: "401900111",
      isLive: false,
      isFinished: true,
      league: { name: "Australian A-League Women" },
      home: { id: "10", name: "Sydney FC Women", abbreviation: "SYD" },
      away: { id: "11", name: "Melbourne City Women", abbreviation: "MCY" },
    }],
    upcoming: [],
  };

  assert.equal(matchFootballToFixture("Millwall vs Wolves", payload)?.gameId, "401879660");
  assert.equal(matchFootballToFixture("Wolverhampton Wanderers v MIL", payload)?.gameId, "401879660");
  assert.equal(matchFootballToFixture("Millwall Women vs Wolves Women", payload), null);
  assert.equal(matchFootballToFixture("Sydney vs Melbourne City", payload), null);
  assert.equal(matchFootballToFixture("Sydney Women vs Melbourne City Women", payload)?.gameId, "401900111");
});

test("espnFootballCenterLink and splitFootballGoalsBySide build clean match routes and goal lists", () => {
  const link = espnFootballCenterLink({
    gameId: "401879660",
    league: { name: "English League Championship" },
    home: { name: "Millwall", abbreviation: "MIL" },
    away: { name: "Wolverhampton Wanderers", abbreviation: "WOL" },
  });
  assert.match(link, /^\/match-center\/[A-Za-z0-9_-]+$/);

  const grouped = splitFootballGoalsBySide([
    { side: "home", teamId: "391", label: "Mathis Servais 15'" },
    { side: "away", teamId: "380", label: "Cunha 44'" },
  ], "391", "380");
  assert.equal(grouped.home.length, 1);
  assert.equal(grouped.away.length, 1);
});
