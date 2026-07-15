import { CITIES, findCityById } from "./src/cities.js";
import {
  TIME_POLICIES,
  calculateDaylightTimes,
  calculateYearImpact,
  formatClockMinutes,
} from "./src/daylight.js";

const MODEL_YEAR = 2027;
const DEFAULT_CITY_ID = "seattle";
const CHART_START_MINUTES = 3 * 60;
const CHART_END_MINUTES = 24 * 60;
const MONTH_LABEL = new Intl.DateTimeFormat("en-US", { month: "short", timeZone: "UTC" });
const DATE_LABEL = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

const citySelect = document.querySelector("[data-city-select]");
const locationTitle = document.querySelector("[data-location-title]");
const locationNote = document.querySelector("[data-location-note]");
const resultHeadline = document.querySelector("[data-result-headline]");
const resultSummary = document.querySelector("[data-result-summary]");
const scenarioGrid = document.querySelector("[data-scenario-grid]");
const monthlyChart = document.querySelector("[data-monthly-chart]");
const shareButton = document.querySelector("[data-share-button]");
const shareStatus = document.querySelector("[data-share-status]");

const policyDetails = [
  {
    policy: TIME_POLICIES.CURRENT,
    title: "Current clock changes",
    badge: "Today",
    className: "current",
    description: "Standard time in winter, daylight time in summer.",
  },
  {
    policy: TIME_POLICIES.PERMANENT_DST,
    title: "Permanent daylight time",
    badge: "House proposal",
    className: "daylight",
    description: "Winter clocks stay one hour later where seasonal DST is observed.",
  },
  {
    policy: TIME_POLICIES.PERMANENT_STANDARD,
    title: "Permanent standard time",
    badge: "Alternative",
    className: "standard",
    description: "Summer clocks stay one hour earlier with no seasonal change.",
  },
];

function populateCityOptions(selectedCityId) {
  citySelect.replaceChildren();
  for (const city of CITIES) {
    const option = document.createElement("option");
    option.value = city.id;
    option.textContent = `${city.name}, ${city.stateCode}`;
    option.selected = city.id === selectedCityId;
    citySelect.append(option);
  }
}

function formatDate(dateUtc) {
  return DATE_LABEL.format(dateUtc);
}

function formatCountDelta(currentCount, comparisonCount) {
  const difference = comparisonCount - currentCount;
  if (difference === 0) return "No change";
  return `${difference > 0 ? "+" : ""}${difference} days`;
}

function scenarioCard(city, detail) {
  const impact = calculateYearImpact(city, MODEL_YEAR, detail.policy);
  return `
    <article class="scenario-card ${detail.className}">
      <div class="scenario-heading">
        <span class="scenario-badge">${detail.badge}</span>
        <h3>${detail.title}</h3>
        <p>${detail.description}</p>
      </div>
      <dl class="scenario-metrics">
        <div>
          <dt>Latest sunrise</dt>
          <dd>${formatClockMinutes(impact.latestSunriseClockMinutes)}</dd>
          <small>${formatDate(impact.latestSunriseDateUtc)}</small>
        </div>
        <div>
          <dt>Earliest sunset</dt>
          <dd>${formatClockMinutes(impact.earliestSunsetClockMinutes)}</dd>
          <small>${formatDate(impact.earliestSunsetDateUtc)}</small>
        </div>
        <div>
          <dt>Sunrise after 8 AM</dt>
          <dd>${impact.daysWithSunriseAfterEight}</dd>
          <small>days in ${MODEL_YEAR}</small>
        </div>
        <div>
          <dt>Clock changes</dt>
          <dd>${impact.clockChanges}</dd>
          <small>per year</small>
        </div>
      </dl>
    </article>
  `;
}

function chartPosition(clockMinutes) {
  const chartRangeMinutes = CHART_END_MINUTES - CHART_START_MINUTES;
  const clampedMinutes = Math.min(CHART_END_MINUTES, Math.max(CHART_START_MINUTES, clockMinutes));
  return ((clampedMinutes - CHART_START_MINUTES) / chartRangeMinutes) * 100;
}

function daylightBar(times, className, label) {
  const leftPercent = chartPosition(times.sunriseClockMinutes);
  const rightPercent = chartPosition(times.sunsetClockMinutes);
  const widthPercent = Math.max(1.5, rightPercent - leftPercent);
  const readableTimes = `${formatClockMinutes(times.sunriseClockMinutes)}–${formatClockMinutes(times.sunsetClockMinutes)}`;
  return `
    <div class="chart-policy-row">
      <span class="chart-policy-label">${label}</span>
      <div class="day-track" aria-label="${label}: ${readableTimes}">
        <span class="daylight-bar ${className}" style="left:${leftPercent}%;width:${widthPercent}%">
          <span>${readableTimes}</span>
        </span>
      </div>
    </div>
  `;
}

function monthlyRow(city, monthIndex) {
  const dateUtc = new Date(Date.UTC(MODEL_YEAR, monthIndex, 15));
  const current = calculateDaylightTimes(city, dateUtc, TIME_POLICIES.CURRENT);
  const permanentDst = calculateDaylightTimes(city, dateUtc, TIME_POLICIES.PERMANENT_DST);
  return `
    <div class="month-row">
      <strong>${MONTH_LABEL.format(dateUtc)}</strong>
      <div class="month-bars">
        ${daylightBar(current, "current", "Current")}
        ${daylightBar(permanentDst, "daylight", "Permanent DST")}
      </div>
    </div>
  `;
}

function resultMessage(city, currentImpact, permanentDstImpact) {
  if (!city.observesSeasonalDst) {
    return {
      headline: `${city.name} already avoids seasonal clock changes.`,
      summary: "This opt-out model keeps the city on its current standard offset, so the House proposal produces no simulated clock shift here.",
    };
  }

  const darkerMorningDays = permanentDstImpact.morningsDarkAtSevenThirty - currentImpact.morningsDarkAtSevenThirty;
  const brighterEveningDays = permanentDstImpact.eveningsLightAtFiveThirty - currentImpact.eveningsLightAtFiveThirty;
  const latestSunrise = formatClockMinutes(permanentDstImpact.latestSunriseClockMinutes);
  return {
    headline: `Permanent daylight time would push the latest sunrise to ${latestSunrise}.`,
    summary: `${formatCountDelta(currentImpact.morningsDarkAtSevenThirty, permanentDstImpact.morningsDarkAtSevenThirty)} with sunrise after 7:30 AM, and ${formatCountDelta(currentImpact.eveningsLightAtFiveThirty, permanentDstImpact.eveningsLightAtFiveThirty)} with daylight after 5:30 PM. The total daylight does not change.`,
  };
}

function updateUrl(city) {
  const url = new URL(window.location.href);
  url.searchParams.set("city", city.id);
  window.history.replaceState({}, "", url);
}

function renderCity(city) {
  const currentImpact = calculateYearImpact(city, MODEL_YEAR, TIME_POLICIES.CURRENT);
  const permanentDstImpact = calculateYearImpact(city, MODEL_YEAR, TIME_POLICIES.PERMANENT_DST);
  const message = resultMessage(city, currentImpact, permanentDstImpact);

  locationTitle.textContent = `${city.name}, ${city.stateCode}`;
  locationNote.textContent = city.observesSeasonalDst
    ? `Representative ${MODEL_YEAR} solar times at the city center.`
    : "This city currently does not observe seasonal daylight saving time.";
  resultHeadline.textContent = message.headline;
  resultSummary.textContent = message.summary;
  scenarioGrid.innerHTML = policyDetails.map((detail) => scenarioCard(city, detail)).join("");
  monthlyChart.innerHTML = Array.from({ length: 12 }, (_, monthIndex) => monthlyRow(city, monthIndex)).join("");
  updateUrl(city);
}

async function copyText(text) {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }

  const textArea = document.createElement("textarea");
  textArea.value = text;
  textArea.setAttribute("readonly", "");
  textArea.style.position = "fixed";
  textArea.style.opacity = "0";
  document.body.append(textArea);
  textArea.select();
  document.execCommand("copy");
  textArea.remove();
}

async function shareCurrentResult() {
  const city = findCityById(citySelect.value);
  const shareUrl = new URL(window.location.href);
  shareUrl.searchParams.set("city", city.id);
  const permanentImpact = calculateYearImpact(city, MODEL_YEAR, TIME_POLICIES.PERMANENT_DST);
  const text = `${city.name}'s latest sunrise under permanent daylight time would be ${formatClockMinutes(permanentImpact.latestSunriseClockMinutes)}. See the full comparison:`;

  try {
    if (navigator.share) {
      await navigator.share({ title: "Permanent DST impact", text, url: shareUrl.toString() });
      shareStatus.textContent = "Share sheet opened.";
    } else {
      await copyText(`${text} ${shareUrl}`);
      shareStatus.textContent = "Result link copied.";
    }
  } catch (error) {
    if (error.name !== "AbortError") {
      shareStatus.textContent = "Could not share. Copy the page URL instead.";
    }
  }
}

const requestedCityId = new URLSearchParams(window.location.search).get("city");
const initialCity = findCityById(requestedCityId) ?? findCityById(DEFAULT_CITY_ID);
populateCityOptions(initialCity.id);
renderCity(initialCity);

citySelect.addEventListener("change", () => {
  const city = findCityById(citySelect.value);
  if (city) renderCity(city);
});
shareButton.addEventListener("click", shareCurrentResult);
