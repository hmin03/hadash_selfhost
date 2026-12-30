import { describe, expect, it } from "vitest";
import { agendaDaysToShow, buildAgenda, describeWhen, plainText, spanLabel } from "../shared/calendar.js";
import { hourLabel, parseWeatherAlerts, reflowNwsText, upcomingHours, weatherIcon, weatherScene } from "../shared/weather.js";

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
    expect(alerts.map(({ title, severity, expires }) => ({ title, severity, expires }))).toEqual([
      { title: "Tornado Watch", severity: "severe", expires: "2026-12-18T20:00:00-06:00" },
      { title: "Wind Advisory issued", severity: "minor", expires: null },
    ]);
  });

  it("keeps the bulletin fields for the details sheet", () => {
    const [alert] = parseWeatherAlerts({
      state: "1",
      attributes: {
        Alerts: [
          {
            Event: "Winter Storm Warning",
            Headline: "WINTER STORM WARNING IN EFFECT FROM 6 PM SATURDAY",
            Severity: "Moderate",
            Certainty: "Likely",
            Onset: "2026-12-20T18:00:00-06:00",
            Expires: "2026-12-21T06:00:00-06:00",
            Ends: "2026-12-21T12:00:00-06:00",
            AreasAffected: "Lake, IL; Cook, IL",
            Description: "* WHAT...Heavy snow.\n\n* WHERE...Lake County.",
            Instruction: "",
          },
        ],
      },
    });
    expect(alert).toMatchObject({
      title: "Winter Storm Warning",
      headline: "WINTER STORM WARNING IN EFFECT FROM 6 PM SATURDAY",
      certainty: "Likely",
      onset: "2026-12-20T18:00:00-06:00",
      ends: "2026-12-21T12:00:00-06:00",
      areas: "Lake, IL; Cook, IL",
      description: "* WHAT...Heavy snow.\n\n* WHERE...Lake County.",
      instruction: null,
    });
  });

  it("reflows hard-wrapped NWS text into paragraphs", () => {
    expect(reflowNwsText("* WHAT...Snow expected. Total\nsnow accumulations of 4 to 7\ninches.\n\n* WHERE...Lake County.\n")).toEqual([
      "* WHAT...Snow expected. Total snow accumulations of 4 to 7 inches.",
      "* WHERE...Lake County.",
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
  it("groups by day, all-day first, de-duplicated", () => {
    const { days } = buildAgenda(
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
  });

  it("keeps end, location and a plain-text description, filling gaps from duplicates", () => {
    const start = new Date(2026, 11, 18, 15, 30);
    const { days } = buildAgenda(
      {
        "calendar.family": {
          events: [{ start: start.toISOString(), end: new Date(2026, 11, 18, 16, 30).toISOString(), summary: "Soccer" }],
        },
        "calendar.kids": {
          events: [
            {
              start: start.toISOString(),
              summary: "Soccer",
              location: " Field 3, Riverside Park ",
              description: "Bring <b>shin guards</b><br>Snacks: Lee &amp; Sam",
            },
          ],
        },
      },
      now,
      1,
    );
    expect(days[0]?.events).toHaveLength(1);
    expect(days[0]?.events[0]).toMatchObject({
      calendar: "calendar.family",
      end: new Date(2026, 11, 18, 16, 30),
      location: "Field 3, Riverside Park",
      description: "Bring shin guards\nSnacks: Lee & Sam",
    });
  });

  it("leaves location and description empty when the calendar has none", () => {
    const { days } = buildAgenda({ "calendar.x": { events: [{ start: "2026-12-18", summary: "Pajama day" }] } }, now, 1);
    expect(days[0]?.events[0]).toMatchObject({ location: "", description: "", end: null });
  });

  it("shows events that started before today on today", () => {
    const { days } = buildAgenda({ "calendar.x": { events: [{ start: "2026-12-16", summary: "Winter break" }] } }, now, 1);
    expect(days[0]?.events[0]).toMatchObject({ title: "Winter break", allDay: true });
  });

  const family = (...events: Record<string, string>[]) => ({ "calendar.family": { events } });
  const titles = (events: { title: string }[] | undefined) => events?.map((e) => e.title);

  it("lists a multi-day event once, apart from the days", () => {
    const { spans, days } = buildAgenda(
      family(
        { start: "2026-12-19", end: "2026-12-22", summary: "Ski trip" },
        { start: "2026-12-16", end: "2026-12-20", summary: "Winter break" },
        { start: "2026-12-19", end: "2026-12-20", summary: "Pajama day" },
      ),
      now,
      5,
    );
    expect(titles(spans)).toEqual(["Winter break", "Ski trip"]);
    expect(days.map((d) => titles(d.events))).toEqual([[], ["Pajama day"], [], [], []]);
  });

  it("joins one-day entries on back-to-back days, with dates past the look-ahead", () => {
    const day = (d: number) => ({ start: `2026-12-${d}`, end: `2026-12-${d + 1}`, summary: "Camp" });
    const { spans, days } = buildAgenda(family(day(19), day(17), day(18), day(20), day(21), day(24)), now, 2);
    expect(spans).toHaveLength(1);
    expect(spans[0]).toMatchObject({ start: new Date(2026, 11, 17), end: new Date(2026, 11, 22) });
    expect(days.flatMap((d) => d.events)).toEqual([]);
  });

  it("keeps daily timed events and events that only pass midnight under their day", () => {
    const at = (d: number, h: number) => new Date(2026, 11, d, h).toISOString();
    const { spans, days } = buildAgenda(
      family(
        { start: at(18, 15), end: at(18, 16), summary: "Practice" },
        { start: at(19, 15), end: at(19, 16), summary: "Practice" },
        { start: at(19, 20), end: at(20, 1), summary: "Party" },
        { start: at(19, 17), end: at(21, 12), summary: "Cabin" },
      ),
      now,
      3,
    );
    expect(titles(spans)).toEqual(["Cabin"]);
    expect(days.map((d) => titles(d.events))).toEqual([["Practice"], ["Practice", "Party"], []]);
  });

  it("drops events that ended before today or start after the look-ahead", () => {
    const { spans, days } = buildAgenda(
      family(
        { start: "2026-12-10", end: "2026-12-18", summary: "Over" },
        { start: "2026-12-20", end: "2026-12-25", summary: "Later" },
      ),
      now,
      2,
    );
    expect(spans).toEqual([]);
    expect(days.flatMap((d) => d.events)).toEqual([]);
  });

  it("shows a free today only when no multi-day event covers it", () => {
    const shown = (start: string) =>
      agendaDaysToShow(buildAgenda(family({ start, end: "2026-12-23", summary: "Trip" }), now, 5)).length;
    expect(shown("2026-12-17")).toBe(0);
    expect(shown("2026-12-19")).toBe(1);
  });

  it("labels a span with its first and last day", () => {
    expect(spanLabel({ start: new Date(2026, 11, 30), end: new Date(2027, 0, 4) }, "en-US")).toBe("Dec 30 – Jan 3");
    expect(spanLabel({ start: new Date(2026, 11, 19, 17), end: new Date(2026, 11, 21, 12) }, "en-US")).toBe("Dec 19 – Dec 21");
  });
});

describe("plainText", () => {
  it("strips tags and collapses blank lines", () => {
    expect(plainText("<p>One</p><p>Two</p>\n\n\n<a href=\"x\">link</a>")).toBe("One\nTwo\n\nlink");
    expect(plainText(undefined)).toBe("");
  });
});

describe("describeWhen", () => {
  const fmt = (d: Date, o: Intl.DateTimeFormatOptions) => d.toLocaleString("en-US", o);
  const long = (d: Date) => fmt(d, { weekday: "long", month: "long", day: "numeric" });
  const time = (d: Date) => fmt(d, { hour: "numeric", minute: "2-digit" });

  it("gives a time range on one day", () => {
    const start = new Date(2026, 11, 18, 15, 30);
    const end = new Date(2026, 11, 18, 16, 30);
    expect(describeWhen({ start, end, allDay: false }, "en-US")).toBe(`${long(start)} · ${time(start)} – ${time(end)}`);
  });

  it("treats a one-day all-day event as all day, despite the exclusive end", () => {
    const start = new Date(2026, 11, 18);
    expect(describeWhen({ start, end: new Date(2026, 11, 19), allDay: true }, "en-US")).toBe(`${long(start)} · All day`);
  });

  it("names the last day of a multi-day all-day event", () => {
    const text = describeWhen({ start: new Date(2026, 11, 16), end: new Date(2026, 11, 20), allDay: true }, "en-US");
    expect(text).toContain("Dec 16");
    expect(text).toContain("Dec 19");
  });

  it("shows real times for a timed event listed as all-day because it started earlier", () => {
    const start = new Date(2026, 11, 17, 20, 0);
    const end = new Date(2026, 11, 18, 10, 0);
    const text = describeWhen({ start, end, allDay: true }, "en-US");
    expect(text).toContain(time(start));
    expect(text).toContain(time(end));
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

describe("weatherScene", () => {
  it("picks animation layers for each condition", () => {
    expect(weatherScene("sunny", false)).toEqual(["sun"]);
    expect(weatherScene("rainy", false)).toEqual(["clouds", "rain"]);
    expect(weatherScene("pouring", false)).toEqual(["overcast", "heavy"]);
    expect(weatherScene("lightning-rainy", false)).toEqual(["overcast", "flash", "heavy"]);
    expect(weatherScene("snowy-rainy", false)).toEqual(["clouds", "rain", "snow"]);
    expect(weatherScene("fog", false)).toEqual(["fog"]);
  });

  it("swaps the sun for the moon and stars at night", () => {
    expect(weatherScene("partlycloudy", false)).toEqual(["sun", "clouds"]);
    expect(weatherScene("partlycloudy", true)).toEqual(["moon", "stars", "clouds"]);
    expect(weatherScene("clear-night", false)).toEqual(["moon", "stars"]);
  });

  it("animates nothing for unknown or missing conditions", () => {
    expect(weatherScene("unavailable", false)).toEqual([]);
    expect(weatherScene(undefined, false)).toEqual([]);
  });
});
