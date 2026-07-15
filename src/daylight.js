const DEGREES_TO_RADIANS = Math.PI / 180;
const MINUTES_PER_DAY = 24 * 60;
const MILLISECONDS_PER_DAY = 24 * 60 * 60 * 1000;
const OFFICIAL_SUNRISE_ZENITH_DEGREES = 90.833;

export const TIME_POLICIES = Object.freeze({
  CURRENT: "current",
  PERMANENT_DST: "permanent-dst",
  PERMANENT_STANDARD: "permanent-standard",
});

function normalizeDegrees(degrees) {
  return ((degrees % 360) + 360) % 360;
}

function normalizeHours(hours) {
  return ((hours % 24) + 24) % 24;
}

function normalizeClockMinutes(minutes) {
  return ((Math.round(minutes) % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
}

function dayOfYear(dateUtc) {
  const yearStartUtc = Date.UTC(dateUtc.getUTCFullYear(), 0, 0);
  return Math.floor((dateUtc.getTime() - yearStartUtc) / MILLISECONDS_PER_DAY);
}

function nthSundayDayOfMonth(year, monthIndex, occurrence) {
  const firstWeekday = new Date(Date.UTC(year, monthIndex, 1)).getUTCDay();
  const firstSunday = 1 + ((7 - firstWeekday) % 7);
  return firstSunday + (occurrence - 1) * 7;
}

export function isUsDaylightSavingDate(dateUtc) {
  const year = dateUtc.getUTCFullYear();
  const dateNumber = Date.UTC(year, dateUtc.getUTCMonth(), dateUtc.getUTCDate());
  const startNumber = Date.UTC(year, 2, nthSundayDayOfMonth(year, 2, 2));
  const endNumber = Date.UTC(year, 10, nthSundayDayOfMonth(year, 10, 1));
  return dateNumber >= startNumber && dateNumber < endNumber;
}

export function offsetMinutesForPolicy(city, dateUtc, policy) {
  if (!city.observesSeasonalDst) {
    return city.standardOffsetMinutes;
  }

  if (policy === TIME_POLICIES.PERMANENT_DST) {
    return city.standardOffsetMinutes + 60;
  }

  if (policy === TIME_POLICIES.PERMANENT_STANDARD) {
    return city.standardOffsetMinutes;
  }

  if (policy !== TIME_POLICIES.CURRENT) {
    throw new RangeError(`Unknown time policy: ${policy}`);
  }

  return city.standardOffsetMinutes + (isUsDaylightSavingDate(dateUtc) ? 60 : 0);
}

function calculateSolarEventUtcMinutes(city, dateUtc, isSunrise) {
  const longitudeHour = city.longitudeDegrees / 15;
  const approximateHour = isSunrise ? 6 : 18;
  const approximateTime = dayOfYear(dateUtc) + (approximateHour - longitudeHour) / 24;
  const meanAnomalyDegrees = 0.9856 * approximateTime - 3.289;
  const trueLongitudeDegrees = normalizeDegrees(
    meanAnomalyDegrees
      + 1.916 * Math.sin(meanAnomalyDegrees * DEGREES_TO_RADIANS)
      + 0.02 * Math.sin(2 * meanAnomalyDegrees * DEGREES_TO_RADIANS)
      + 282.634,
  );

  let rightAscensionDegrees = normalizeDegrees(
    Math.atan(0.91764 * Math.tan(trueLongitudeDegrees * DEGREES_TO_RADIANS))
      / DEGREES_TO_RADIANS,
  );
  const longitudeQuadrant = Math.floor(trueLongitudeDegrees / 90) * 90;
  const rightAscensionQuadrant = Math.floor(rightAscensionDegrees / 90) * 90;
  rightAscensionDegrees += longitudeQuadrant - rightAscensionQuadrant;
  const rightAscensionHours = rightAscensionDegrees / 15;

  const sinDeclination = 0.39782 * Math.sin(trueLongitudeDegrees * DEGREES_TO_RADIANS);
  const cosDeclination = Math.cos(Math.asin(sinDeclination));
  const latitudeRadians = city.latitudeDegrees * DEGREES_TO_RADIANS;
  const cosHourAngle = (
    Math.cos(OFFICIAL_SUNRISE_ZENITH_DEGREES * DEGREES_TO_RADIANS)
      - sinDeclination * Math.sin(latitudeRadians)
  ) / (cosDeclination * Math.cos(latitudeRadians));

  if (cosHourAngle > 1 || cosHourAngle < -1) {
    return null;
  }

  let hourAngleDegrees = Math.acos(cosHourAngle) / DEGREES_TO_RADIANS;
  if (isSunrise) {
    hourAngleDegrees = 360 - hourAngleDegrees;
  }

  const localMeanTimeHours = hourAngleDegrees / 15
    + rightAscensionHours
    - 0.06571 * approximateTime
    - 6.622;
  return normalizeHours(localMeanTimeHours - longitudeHour) * 60;
}

export function calculateDaylightTimes(city, dateUtc, policy) {
  const sunriseUtcMinutes = calculateSolarEventUtcMinutes(city, dateUtc, true);
  const sunsetUtcMinutes = calculateSolarEventUtcMinutes(city, dateUtc, false);
  const offsetMinutes = offsetMinutesForPolicy(city, dateUtc, policy);

  if (sunriseUtcMinutes === null || sunsetUtcMinutes === null) {
    return {
      sunriseClockMinutes: null,
      sunsetClockMinutes: null,
      daylightMinutes: null,
      offsetMinutes,
    };
  }

  let daylightMinutes = sunsetUtcMinutes - sunriseUtcMinutes;
  if (daylightMinutes < 0) {
    daylightMinutes += MINUTES_PER_DAY;
  }

  return {
    sunriseClockMinutes: normalizeClockMinutes(sunriseUtcMinutes + offsetMinutes),
    sunsetClockMinutes: normalizeClockMinutes(sunsetUtcMinutes + offsetMinutes),
    daylightMinutes: Math.round(daylightMinutes),
    offsetMinutes,
  };
}

export function calculateYearImpact(city, year, policy) {
  const yearStart = Date.UTC(year, 0, 1);
  const nextYearStart = Date.UTC(year + 1, 0, 1);
  const dailyTimes = [];

  for (let timestamp = yearStart; timestamp < nextYearStart; timestamp += MILLISECONDS_PER_DAY) {
    const dateUtc = new Date(timestamp);
    const times = calculateDaylightTimes(city, dateUtc, policy);
    if (times.sunriseClockMinutes !== null && times.sunsetClockMinutes !== null) {
      dailyTimes.push({ dateUtc, ...times });
    }
  }

  const latestSunrise = dailyTimes.reduce(
    (latest, day) => day.sunriseClockMinutes > latest.sunriseClockMinutes ? day : latest,
  );
  const earliestSunset = dailyTimes.reduce(
    (earliest, day) => day.sunsetClockMinutes < earliest.sunsetClockMinutes ? day : earliest,
  );

  return {
    clockChanges: city.observesSeasonalDst && policy === TIME_POLICIES.CURRENT ? 2 : 0,
    daysWithSunriseAfterEight: dailyTimes.filter((day) => day.sunriseClockMinutes >= 8 * 60).length,
    daysWithSunsetAfterSix: dailyTimes.filter((day) => day.sunsetClockMinutes >= 18 * 60).length,
    morningsDarkAtSevenThirty: dailyTimes.filter((day) => day.sunriseClockMinutes > 7 * 60 + 30).length,
    eveningsLightAtFiveThirty: dailyTimes.filter((day) => day.sunsetClockMinutes > 17 * 60 + 30).length,
    latestSunriseClockMinutes: latestSunrise.sunriseClockMinutes,
    latestSunriseDateUtc: latestSunrise.dateUtc,
    earliestSunsetClockMinutes: earliestSunset.sunsetClockMinutes,
    earliestSunsetDateUtc: earliestSunset.dateUtc,
    totalDaylightMinutes: dailyTimes.reduce((total, day) => total + day.daylightMinutes, 0),
  };
}

export function formatClockMinutes(clockMinutes) {
  if (clockMinutes === null || !Number.isFinite(clockMinutes)) {
    return "—";
  }

  const normalizedMinutes = normalizeClockMinutes(clockMinutes);
  const hour24 = Math.floor(normalizedMinutes / 60);
  const minutes = normalizedMinutes % 60;
  const suffix = hour24 >= 12 ? "PM" : "AM";
  const hour12 = hour24 % 12 || 12;
  return `${hour12}:${String(minutes).padStart(2, "0")} ${suffix}`;
}
