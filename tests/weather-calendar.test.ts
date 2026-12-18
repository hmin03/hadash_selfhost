import { describe, expect, it } from "vitest";
import { buildAgenda } from "../shared/calendar.js";
import { hourLabel, parseWeatherAlerts, upcomingHours, weatherIcon } from "../shared/weather.js";

describe("parseWeatherAlerts", () => {
  it("reads the nws_alerts Alerts list and drops duplicates", () => {
    const alerts = parseWeatherAlerts({
      state: "2",
      attributes: {
        Alerts: [
          { Event: "Tornado Watch", Severity: "Severe", Expires: "2026-12-18T20:00:00-06:00" },
          { Event: "Tornado Watch", Severity: "Severe" },
          { Headline: "Wind Advisory issued", Severity: "Minor" },
        ],
      },
    });
    expect(alerts).toEqual([
      { title: "Tornado Watch", severity: "severe", expires: "2026-12-18T20:00:00-06:00" },
      { title: "Wind Advisory issued", severity: "minor", expires: null },
    ]);
  });

  it("is empty for no alerts or a missing sensor", () => {
    expect(parseWeatherAlerts({ state: "0", attributes: { Alerts: [] } })).toEqual([]);
    expect(parseWeatherAlerts(undefined)).toEqual([]);
  });

  it("maps conditions to icons", () => {
    expect(weatherIcon("lightning-rainy")).toBe("storm");
    expect(weatherIcon("clear-night")).toBe("moon");
    expect(weatherIcon(undefined)).toBe("cloud");
  });
});

describe("buildAgenda", () => {
  const now = new Date(2026, 11, 18, 9, 0);
  it("groups by day, keeps titles only, all-day first, de-duplicated", () => {
    const days = buildAgenda(
      {
        "calendar.family": {
          events: [
            { start: new Date(2026, 11, 18, 15, 30).toISOString(), summary: "Soccer", description: "secret" },
            { start: "2026-12-18", end: "2026-12-19", summary: "Last day of school" },
            { start: new Date(2026, 11, 20, 10, 0).toISOString(), summary: "Grandma visit" },
          ],
        },
        "calendar.kids": {
          events: [{ start: new Date(2026, 11, 18, 15, 30).toISOString(), summary: "Soccer" }],
        },
      },
      now,
      3,
    );
    expect(days).toHaveLength(3);
    expect(days[0]?.events.map((e) => e.title)).toEqual(["Last day of school", "Soccer"]);
    expect(days[0]?.events[0]?.allDay).toBe(true);
    expect(days[1]?.events).toEqual([]);
    expect(days[2]?.events.map((e) => e.title)).toEqual(["Grandma visit"]);
    expect(JSON.stringify(days)).not.toContain("secret");
  });

  it("shows events that started before today on today", () => {
    const days = buildAgenda({ "calendar.x": { events: [{ start: "2026-12-16", summary: "Winter break" }] } }, now, 1);
    expect(days[0]?.events[0]).toMatchObject({ title: "Winter break", allDay: true });
  });
});

describe("upcomingHours", () => {
  const hour = (h: number) => ({ datetime: new Date(2026, 11, 18, h).toISOString(), temperature: 50 + h });
  const forecast = [hour(13), hour(14), hour(15), hour(16), hour(17), hour(18)];

  it("starts at the current hour and drops hours already past", () => {
    const now = new Date(2026, 11, 18, 14, 40);
    expect(upcomingHours(forecast, now, 3).map((h) => h.temperature)).toEqual([64, 65, 66]);
    expect(hourLabel(forecast[1].datetime, now)).toBe("Now");
    expect(hourLabel(forecast[2].datetime, now)).not.toBe("Now");
  });

  it("is empty when the entity has no hourly forecast", () => {
    expect(upcomingHours([], new Date(), 6)).toEqual([]);
  });
});
