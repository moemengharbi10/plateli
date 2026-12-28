// PLATELI V5 · delivery time estimate (ETA) when an order leaves with the rider.
//
// With GOOGLE_MAPS_API_KEY (server side only, never sent to the browser):
//   1. destination: the customer's shared position when it is precise enough, otherwise the address geocoded by the
//      Geocoding API (biased to Tunisia), otherwise the delivery zone geocoded (a wider window then);
//   2. route from the departure point (Barista's • Les Jardins de Carthage) with the Routes API, computeRoutes:
//      travel mode TWO_WHEELER (motorcycles: supported in Tunisia, in beta at Google) with live traffic;
//      if Google gives no two-wheeler route, DRIVE (car) with live traffic, and the estimate says so;
//   3. window = route duration + time to park and hand over (ETA_HANDOFF_MIN), widened by ETA_WINDOW_MIN,
//      more when the destination is only approximate. The customer sees a window, never a false precision.
// Without a key, or when Google does not answer: no estimate is made up. The admin picks the window when the rider
// leaves (prefilled with the zone's estimate if the owner set one), and the customer sees it as « estimation de l'équipe ».
import crypto from "node:crypto";

const E = (k) => String(process.env[k] ?? "").trim();
const num = (k, d, lo, hi) => { const n = Number(E(k)); return Number.isFinite(n) && E(k) !== "" ? Math.min(hi, Math.max(lo, n)) : d; };

// Barista's • Les Jardins de Carthage, Tunis (Google Maps place ChIJ--klJOO14hIRkGS1Ua5Qy_A, checked December 2026).
// DELIVERY_ORIGIN_LAT / DELIVERY_ORIGIN_LNG move it without touching the code.
export function origin() {
  const lat = Number(E("DELIVERY_ORIGIN_LAT")), lng = Number(E("DELIVERY_ORIGIN_LNG"));
  const ok = E("DELIVERY_ORIGIN_LAT") && E("DELIVERY_ORIGIN_LNG") && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
  return { lat: ok ? lat : 36.857937, lng: ok ? lng : 10.2996471, label: E("DELIVERY_ORIGIN_LABEL") || "Jardins de Carthage" };
}
export const etaConfigured = () => !!E("GOOGLE_MAPS_API_KEY");
export function etaSettings() {
  const mode = E("ETA_TRAVEL_MODE").toUpperCase() === "DRIVE" ? "DRIVE" : "TWO_WHEELER";
  return { mode, traffic: E("ETA_TRAFFIC") !== "false", handoff: num("ETA_HANDOFF_MIN", 3, 0, 30), width: num("ETA_WINDOW_MIN", 5, 2, 30) };
}
// distance in metres between two points (to check that a position or a geocoded address is plausible)
export function meters(a, b) {
  const R = 6371e3, rad = (d) => (d * Math.PI) / 180;
  const x = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}
export const MAX_KM = 25; // farther than this from the departure point: not one of our delivery areas

async function fetchJson(url, opts = {}, ms = 6000) {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, { ...opts, signal: ctl.signal });
    const j = await r.json().catch(() => null);
    return { status: r.status, j };
  } finally { clearTimeout(t); }
}
// the tests point these at a local fake server; in production they stay Google's own addresses
const GEO_BASE = () => (E("GOOGLE_GEOCODE_API_BASE") || "https://maps.googleapis.com").replace(/\/+$/, "");
const ROUTES_BASE = () => (E("GOOGLE_ROUTES_API_BASE") || "https://routes.googleapis.com").replace(/\/+$/, "");
const scrub = (s) => { const k = E("GOOGLE_MAPS_API_KEY"); return String(s || "").split(k || "\u0000").join("•••").slice(0, 200); };

// Geocoding API: address -> point. Biased to Greater Tunis, limited to Tunisia; the result must be near the departure point.
async function geocode(text, o) {
  const u = new URL(GEO_BASE() + "/maps/api/geocode/json");
  u.searchParams.set("address", text); u.searchParams.set("components", "country:TN"); u.searchParams.set("region", "tn");
  u.searchParams.set("language", "fr"); u.searchParams.set("bounds", "36.70,10.05|37.00,10.45"); u.searchParams.set("key", E("GOOGLE_MAPS_API_KEY"));
  const { j } = await fetchJson(u);
  if (!j || j.status !== "OK" || !j.results?.length) return { error: j ? `Geocoding : ${j.status}${j.error_message ? " · " + scrub(j.error_message) : ""}` : "Geocoding : pas de réponse" };
  const best = j.results[0], loc = best.geometry?.location;
  if (!loc) return { error: "Geocoding : pas de coordonnées" };
  const p = { lat: loc.lat, lng: loc.lng };
  if (meters(o, p) > MAX_KM * 1000) return { error: "Adresse trouvée trop loin de la zone de livraison" };
  const precise = ["ROOFTOP", "RANGE_INTERPOLATED"].includes(best.geometry.location_type) && !best.partial_match;
  return { point: p, precision: precise ? "address" : "approx" };
}

// Routes API computeRoutes: duration with live traffic. Returns null when Google has no route for this mode.
async function route(o, d, mode, traffic) {
  const body = { origin: { location: { latLng: { latitude: o.lat, longitude: o.lng } } }, destination: { location: { latLng: { latitude: d.lat, longitude: d.lng } } }, travelMode: mode, languageCode: "fr", regionCode: "TN", units: "METRIC" };
  if (traffic) body.routingPreference = "TRAFFIC_AWARE";
  const { status, j } = await fetchJson(ROUTES_BASE() + "/directions/v2:computeRoutes", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Goog-Api-Key": E("GOOGLE_MAPS_API_KEY"), "X-Goog-FieldMask": "routes.duration,routes.staticDuration,routes.distanceMeters" },
    body: JSON.stringify(body),
  });
  if (status !== 200) return { error: `Routes ${status}${j?.error?.message ? " · " + scrub(j.error.message) : ""}` };
  const r = j?.routes?.[0];
  if (!r || !r.duration) return null;
  return { durationS: parseInt(r.duration, 10), staticS: r.staticDuration ? parseInt(r.staticDuration, 10) : null, distanceM: r.distanceMeters || 0 };
}

// The estimate for one order. Never throws: { ok:false, reason } when no trustworthy estimate could be made.
export async function estimate(order) {
  const o = origin(), cfg = etaSettings();
  if (!etaConfigured()) return { ok: false, reason: "Google Maps n'est pas configuré (GOOGLE_MAPS_API_KEY)." };
  try {
    // 1. where to
    let dest = null, precision = "", why = [];
    if (order.geo && order.geo.acc <= 250) { dest = { lat: order.geo.lat, lng: order.geo.lng }; precision = "gps"; }
    if (!dest && order.addr) {
      const g = await geocode(`${order.addr}, ${order.zone?.name || ""}, Tunis, Tunisie`, o);
      if (g.point) { dest = g.point; precision = g.precision; } else why.push(g.error);
    }
    if (!dest && order.zone?.name) {
      const g = await geocode(`${order.zone.name.split("/")[0].trim()}, Tunis, Tunisie`, o);
      if (g.point) { dest = g.point; precision = "zone"; } else why.push(g.error);
    }
    if (!dest) return { ok: false, reason: why.filter(Boolean).join(" · ") || "Destination introuvable." };
    // 2. the route: motorcycle first, then car
    let mode = cfg.mode, r = await route(o, dest, mode, cfg.traffic);
    if (mode === "TWO_WHEELER" && (!r || r.error)) { if (r?.error) why.push(r.error); mode = "DRIVE"; r = await route(o, dest, mode, cfg.traffic); }
    if (!r || r.error) return { ok: false, reason: [...why, r?.error || "Aucun itinéraire trouvé."].join(" · ") };
    // 3. the window
    const drive = Math.max(1, Math.ceil(r.durationS / 60));
    const extra = precision === "zone" ? 10 : precision === "approx" ? 5 : 0;
    const min = drive + cfg.handoff, max = min + cfg.width + extra;
    return { ok: true, src: "google", mode, traffic: cfg.traffic, precision, min, max, driveMin: drive, distanceM: r.distanceM, at: Date.now(),
      key: crypto.createHash("sha256").update(`${dest.lat.toFixed(4)},${dest.lng.toFixed(4)}|${mode}`).digest("base64url").slice(0, 12) };
  } catch (e) {
    return { ok: false, reason: e && e.name === "AbortError" ? "Google Maps ne répond pas (délai dépassé)." : "Erreur Google Maps : " + scrub(e && e.message) };
  }
}

// What the customer may see (never the coordinates, the provider error or the raw duration).
export function publicEta(eta, dispatchedAt) {
  if (!eta || !dispatchedAt) return null;
  return { src: eta.src, mode: eta.mode || null, precision: eta.precision || null, from: dispatchedAt + eta.min * 60e3, to: dispatchedAt + eta.max * 60e3, min: eta.min, max: eta.max };
}
