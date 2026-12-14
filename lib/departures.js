"use strict";

function formatSncfTime(value) {
  if (typeof value !== "string" || value.length < 13) {
    return "--:--";
  }

  return `${value.slice(9, 11)}:${value.slice(11, 13)}`;
}

function parseSncfDate(value) {
  if (typeof value !== "string" || !/^\d{8}T\d{6}$/.test(value)) {
    return null;
  }

  return Date.UTC(
    Number(value.slice(0, 4)),
    Number(value.slice(4, 6)) - 1,
    Number(value.slice(6, 8)),
    Number(value.slice(9, 11)),
    Number(value.slice(11, 13)),
    Number(value.slice(13, 15))
  );
}

const EFFECT_LABELS = {
  NO_SERVICE: "Train supprimé",
  SIGNIFICANT_DELAYS: "Retards annoncés sur le trajet",
  REDUCED_SERVICE: "Desserte réduite",
  MODIFIED_SERVICE: "Desserte modifiée",
  DETOUR: "Itinéraire dévié",
  OTHER_EFFECT: "Circulation modifiée",
  STOP_MOVED: "Arrêt déplacé"
};

function disruptionDetails(departure, disruptions) {
  const ids = new Set([
    ...(departure?.display_informations?.links || []),
    ...(departure?.stop_date_time?.links || []),
    ...(departure?.links || [])
  ].filter((link) => link?.type === "disruption").map((link) => link.id));
  // An added trip is available service, not an adverse disruption.
  return disruptions.filter((item) => ids.has(item.id) && item.status !== "past" &&
    item.severity?.effect !== "ADDITIONAL_SERVICE")
    .map((item) => {
      const stops = (item.impacted_objects || []).flatMap((object) => object.impacted_stops || []);
      const changed = stops.filter((stop) =>
        [stop.stop_time_effect, stop.departure_status, stop.arrival_status]
          .some((value) => value && value !== "unchanged"));
      const messages = (item.messages || []).map((message) => message.text).filter(Boolean);
      const effect = item.severity?.effect;
      const serviceChanges = changed.filter((stop) =>
        [stop.stop_time_effect, stop.departure_status, stop.arrival_status]
          .some((value) => ["deleted", "added", "modified"].includes(value)));
      const details = [
        ...messages,
        item.cause,
        ...stops.map((stop) => stop.cause),
        ...serviceChanges.map((stop) => {
          const name = stop.stop_point?.name || "Arrêt";
          const status = [stop.stop_time_effect, stop.departure_status, stop.arrival_status]
            .find((value) => ["deleted", "added", "modified"].includes(value));
          const label = { deleted: "non desservi", added: "ajouté", delayed: "retardé" }[status] || "modifié";
          return `${name} : ${label}${stop.cause ? ` (${stop.cause})` : ""}`;
        })
      ].filter(Boolean);
      const relevant = Boolean(EFFECT_LABELS[effect] || changed.length || details.length);
      // Delay and cancellation are already displayed in the status column.
      const label = ["SIGNIFICANT_DELAYS", "NO_SERVICE"].includes(effect)
        ? null : EFFECT_LABELS[effect];
      return { effect, relevant, texts: [...new Set([label, ...details].filter(Boolean))] };
    }).filter((item) => item.relevant);
}

function isCancelled(departure) {
  const text = [
    departure?.display_informations?.description,
    departure?.display_informations?.additional_informations,
    departure?.stop_date_time?.additional_informations
  ]
    .flat()
    .filter(Boolean)
    .join(" ")
    .toLowerCase();

  return text.includes("supprim") || text.includes("cancel");
}

function normalizeDeparture(departure, index, disruptions = []) {
  const stopDateTime = departure?.stop_date_time || {};
  const actual = stopDateTime.departure_date_time;
  const base = stopDateTime.base_departure_date_time || actual;
  const actualDate = parseSncfDate(actual);
  const baseDate = parseSncfDate(base);
  const delayMinutes =
    actualDate !== null && baseDate !== null
      ? Math.round((actualDate - baseDate) / 60000)
      : 0;
  const incidents = disruptionDetails(departure, disruptions);
  const cancelled = isCancelled(departure) || incidents.some((item) => item.effect === "NO_SERVICE");
  const disrupted = incidents.length > 0;

  return {
    id:
      departure?.links?.find((link) => link?.type === "vehicle_journey")?.id ||
      `${actual || "departure"}-${index}`,
    direction: departure?.display_informations?.direction || "Destination inconnue",
    time: formatSncfTime(actual),
    baseTime: formatSncfTime(base),
    delayMinutes,
    disruptionDetails: [...new Set(incidents.flatMap((item) => item.texts))],
    status: cancelled
      ? "cancelled"
      : delayMinutes > 0 || disrupted
        ? "delayed"
        : "onTime"
  };
}

function normalizeDepartures(payload, count) {
  if (!payload || !Array.isArray(payload.departures)) {
    throw new Error("La réponse SNCF ne contient pas de départs.");
  }

  const limit = Number.isInteger(count) && count > 0 ? count : 6;
  return payload.departures.slice(0, limit).map((departure, index) =>
    normalizeDeparture(departure, index, payload.disruptions || [])
  );
}

module.exports = {
  formatSncfTime,
  normalizeDeparture,
  normalizeDepartures,
  parseSncfDate
};
