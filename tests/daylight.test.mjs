import test from "node:test";
import assert from "node:assert/strict";

import {
  TIME_POLICIES,
  calculateDaylightTimes,
  calculateYearImpact,
  formatClockMinutes,
  isUsDaylightSavingDate,
  offsetMinutesForPolicy,
} from "../src/daylight.js";

const NEW_YORK = {
  id: "new-york",
  name: "New York",
  latitudeDegrees: 40.7128,
  longitudeDegrees: -74.006,
  standardOffsetMinutes: -300,
  observesSeasonalDst: true,
};

const PHOENIX = {
  id: "phoenix",
  name: "Phoenix",
  latitudeDegrees: 33.4484,
  longitudeDegrees: -112.074,
  standardOffsetMinutes: -420,
  observesSeasonalDst: false,
};

function assertMinutesNear(actualMinutes, expectedMinutes, toleranceMinutes = 10) {
  assert.ok(
    Math.abs(actualMinutes - expectedMinutes) <= toleranceMinutes,
    `expected ${actualMinutes} to be within ${toleranceMinutes} minutes of ${expectedMinutes}`,
  );
}

test("uses the 2027 US DST boundaries for representative daily calculations", () => {
  assert.equal(isUsDaylightSavingDate(new Date(Date.UTC(2027, 2, 13))), false);
  assert.equal(isUsDaylightSavingDate(new Date(Date.UTC(2027, 2, 14))), true);
  assert.equal(isUsDaylightSavingDate(new Date(Date.UTC(2027, 10, 6))), true);
  assert.equal(isUsDaylightSavingDate(new Date(Date.UTC(2027, 10, 7))), false);
});

test("applies seasonal, permanent daylight, and permanent standard offsets", () => {
  const januaryDate = new Date(Date.UTC(2027, 0, 15));
  const julyDate = new Date(Date.UTC(2027, 6, 15));

  assert.equal(offsetMinutesForPolicy(NEW_YORK, januaryDate, TIME_POLICIES.CURRENT), -300);
  assert.equal(offsetMinutesForPolicy(NEW_YORK, julyDate, TIME_POLICIES.CURRENT), -240);
  assert.equal(offsetMinutesForPolicy(NEW_YORK, januaryDate, TIME_POLICIES.PERMANENT_DST), -240);
  assert.equal(offsetMinutesForPolicy(NEW_YORK, julyDate, TIME_POLICIES.PERMANENT_STANDARD), -300);
});

test("keeps existing non-DST locations unchanged in the opt-out scenario", () => {
  const januaryDate = new Date(Date.UTC(2027, 0, 15));

  assert.equal(
    offsetMinutesForPolicy(PHOENIX, januaryDate, TIME_POLICIES.CURRENT),
    offsetMinutesForPolicy(PHOENIX, januaryDate, TIME_POLICIES.PERMANENT_DST),
  );
});

test("calculates representative New York winter sunrise and sunset", () => {
  const januaryDate = new Date(Date.UTC(2027, 0, 15));
  const current = calculateDaylightTimes(NEW_YORK, januaryDate, TIME_POLICIES.CURRENT);
  const permanentDst = calculateDaylightTimes(NEW_YORK, januaryDate, TIME_POLICIES.PERMANENT_DST);

  assertMinutesNear(current.sunriseClockMinutes, 7 * 60 + 17);
  assertMinutesNear(current.sunsetClockMinutes, 16 * 60 + 52);
  assert.equal(permanentDst.sunriseClockMinutes - current.sunriseClockMinutes, 60);
  assert.equal(permanentDst.sunsetClockMinutes - current.sunsetClockMinutes, 60);
  assert.equal(permanentDst.daylightMinutes, current.daylightMinutes);
});

test("summarizes annual morning and evening impacts without changing daylight", () => {
  const current = calculateYearImpact(NEW_YORK, 2027, TIME_POLICIES.CURRENT);
  const permanentDst = calculateYearImpact(NEW_YORK, 2027, TIME_POLICIES.PERMANENT_DST);

  assert.equal(current.clockChanges, 2);
  assert.equal(permanentDst.clockChanges, 0);
  assert.ok(permanentDst.daysWithSunriseAfterEight > current.daysWithSunriseAfterEight);
  assert.ok(permanentDst.daysWithSunsetAfterSix > current.daysWithSunsetAfterSix);
  assert.equal(permanentDst.totalDaylightMinutes, current.totalDaylightMinutes);
});

test("formats clock minutes without Date timezone side effects", () => {
  assert.equal(formatClockMinutes(0), "12:00 AM");
  assert.equal(formatClockMinutes(8 * 60 + 5), "8:05 AM");
  assert.equal(formatClockMinutes(12 * 60), "12:00 PM");
  assert.equal(formatClockMinutes(23 * 60 + 59), "11:59 PM");
});
