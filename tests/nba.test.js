import test from "node:test";
import assert from "node:assert/strict";
import { espnNbaCenterLink, matchNbaToFixture } from "../src/utils/nbaHelpers.js";

test("matchNbaToFixture matches Cricfy Basketball JSON names accurately and guards against mismatches", () => {
  const payload = {
    live: [
      {
        gameId: "401910236",
        league: { name: "NBA" },
        home: { id: "8", name: "Detroit Pistons", shortName: "Pistons", abbreviation: "DET" },
        away: { id: "19", name: "Orlando Magic", shortName: "Magic", abbreviation: "ORL" },
        isLive: true,
        isFinished: false,
      },
    ],
    upcoming: [
      {
        gameId: "401910235",
        league: { name: "NBA" },
        home: { id: "27", name: "Washington Wizards", shortName: "Wizards", abbreviation: "WSH" },
        away: { id: "24", name: "San Antonio Spurs", shortName: "Spurs", abbreviation: "SA" },
        isLive: false,
        isFinished: false,
        isUpcoming: true,
      },
    ],
    recent: [],
  };

  assert.equal(matchNbaToFixture({ name: "Pistons vs Magic", category: "Basketball" }, payload)?.gameId, "401910236");
  assert.equal(matchNbaToFixture({ name: "Wizards vs Spurs", category: "Basketball" }, payload)?.gameId, "401910235");
  assert.equal(matchNbaToFixture("Wolverhampton vs Arsenal", payload), null);
  assert.equal(matchNbaToFixture("Spurs vs Arsenal", payload), null);
  assert.equal(matchNbaToFixture("Pistons vs Magic Women", payload), null);
});

test("espnNbaCenterLink generates clean NBA /match-center route", () => {
  const url = espnNbaCenterLink({
    gameId: "401910236",
    league: { name: "NBA" },
    away: { name: "Orlando Magic", abbreviation: "ORL" },
    home: { name: "Detroit Pistons", abbreviation: "DET" },
  });
  assert.ok(url.startsWith("/match-center/"));
});
