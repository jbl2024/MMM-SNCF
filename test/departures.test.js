"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {
  formatSncfTime,
  normalizeDepartures,
  parseSncfDate
} = require("../lib/departures");

test("formate les dates compactes SNCF", () => {
  assert.equal(formatSncfTime("20260730T081500"), "08:15");
  assert.equal(formatSncfTime("invalide"), "--:--");
  assert.equal(parseSncfDate("20260730T081500"), Date.UTC(2026, 6, 30, 8, 15));
});

test("normalise un train à l'heure et un train retardé", () => {
  const departures = normalizeDepartures(
    {
      departures: [
        {
          display_informations: { direction: "Lyon Part Dieu", links: [] },
          stop_date_time: {
            base_departure_date_time: "20260730T081500",
            departure_date_time: "20260730T081500"
          }
        },
        {
          display_informations: {
            direction: "Ambérieu-en-Bugey",
            links: [{ type: "disruption" }]
          },
          stop_date_time: {
            base_departure_date_time: "20260730T083000",
            departure_date_time: "20260730T084200"
          }
        }
      ]
    },
    6
  );

  assert.deepEqual(
    departures.map(({ direction, time, baseTime, delayMinutes, status }) => ({
      direction,
      time,
      baseTime,
      delayMinutes,
      status
    })),
    [
      {
        direction: "Lyon Part Dieu",
        time: "08:15",
        baseTime: "08:15",
        delayMinutes: 0,
        status: "onTime"
      },
      {
        direction: "Ambérieu-en-Bugey",
        time: "08:42",
        baseTime: "08:30",
        delayMinutes: 12,
        status: "delayed"
      }
    ]
  );
});

test("limite le nombre de départs et détecte une suppression", () => {
  const departures = normalizeDepartures(
    {
      departures: [
        {
          display_informations: {
            direction: "Lyon",
            description: "Train supprimé"
          },
          stop_date_time: {
            departure_date_time: "20260730T090000"
          }
        },
        {
          display_informations: { direction: "Genève" },
          stop_date_time: {
            departure_date_time: "20260730T100000"
          }
        }
      ]
    },
    1
  );

  assert.equal(departures.length, 1);
  assert.equal(departures[0].status, "cancelled");
});

function incidentPayload(effect, options = {}) {
  return {
    departures: [{
      display_informations: { direction: "Lyon", links: [{ type: "disruption", id: "incident" }] },
      stop_date_time: { departure_date_time: "20261206T161600", base_departure_date_time: "20261206T161600" }
    }],
    disruptions: [{ id: "incident", severity: { effect }, impacted_objects: [{ impacted_stops: [{ stop_point: { name: "Lyon" }, stop_time_effect: "unchanged", departure_status: "unchanged", arrival_status: "unchanged" }] }], ...options }]
  };
}

test("ignore le faux signal UNKNOWN_EFFECT avec horaires inchangés", () => {
  const [departure] = normalizeDepartures(incidentPayload("UNKNOWN_EFFECT"));
  assert.equal(departure.status, "onTime");
  assert.deepEqual(departure.disruptionDetails, []);
});

test("conserve messages, cause et arrêts modifiés de la perturbation liée", () => {
  const payload = incidentPayload("REDUCED_SERVICE", {
    messages: [{ text: "Travaux sur la ligne" }], cause: "Travaux",
    impacted_objects: [{ impacted_stops: [{ stop_point: { name: "Lyon" }, stop_time_effect: "deleted" }] }]
  });
  payload.disruptions.push({ id: "autre", severity: { effect: "NO_SERVICE" } });
  const [departure] = normalizeDepartures(payload);
  assert.equal(departure.status, "delayed");
  assert.deepEqual(departure.disruptionDetails, ["Desserte réduite", "Travaux sur la ligne", "Travaux", "Lyon : non desservi"]);
});

test("détecte une suppression par effet et ignore les incidents passés", () => {
  assert.equal(normalizeDepartures(incidentPayload("NO_SERVICE"))[0].status, "cancelled");
  assert.equal(normalizeDepartures(incidentPayload("NO_SERVICE", { status: "past" }))[0].status, "onTime");
});

test("conserve une information sans effet connu et les liens au niveau horaire", () => {
  const payload = incidentPayload("UNKNOWN_EFFECT", { messages: [{ text: "Information voyageurs" }] });
  payload.departures[0].stop_date_time.links = payload.departures[0].display_informations.links;
  payload.departures[0].display_informations.links = [];
  assert.deepEqual(normalizeDepartures(payload)[0].disruptionDetails, ["Information voyageurs"]);
});
