// Visit tracker for the /admin dashboard.
// Sends one "view" per browser tab session, then updates time-on-page and scroll depth.
// Tag your links with ?ref=<where> (e.g. ?ref=instagram) so every visit is attributed.
(function () {
  "use strict";

  var ENDPOINT = "/api/track";

  function storage(kind) {
    try {
      var s = window[kind];
      s.setItem("__vf", "1");
      s.removeItem("__vf");
      return s;
    } catch (e) {
      return null;
    }
  }
  var ls = storage("localStorage");
  var ss = storage("sessionStorage");

  // The admin dashboard sets this so the owner's own visits are not counted.
  if ((ls && ls.getItem("vf_notrack") === "1") || navigator.webdriver) return;

  function randomId() {
    var bytes = new Uint8Array(12);
    (window.crypto || window.msCrypto).getRandomValues(bytes);
    var out = "";
    for (var i = 0; i < bytes.length; i++) out += (bytes[i] % 36).toString(36);
    return out;
  }

  // Anonymous ID that stays the same on this device, so repeat visits can be recognised.
  var vid = (ls && ls.getItem("vf_vid")) || randomId();
  if (ls) ls.setItem("vf_vid", vid);
  window.vfVisitorId = vid;

  function send(payload, beacon) {
    var body = JSON.stringify(payload);
    try {
      if (beacon && navigator.sendBeacon && navigator.sendBeacon(ENDPOINT, body)) return;
      fetch(ENDPOINT, {
        method: "POST",
        keepalive: true,
        headers: { "Content-Type": "text/plain" },
        body: body,
      }).catch(function () {});
    } catch (e) {}
  }

  // Read the tracking tag, then remove it from the address bar so shared links stay clean.
  var url = new URL(location.href);
  var params = url.searchParams;
  var tag = params.get("ref") || params.get("src") || params.get("utm_source") || "";
  var campaign = params.get("utm_campaign") || "";
  var fbclid = params.has("fbclid");
  ["ref", "src", "utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term", "fbclid", "igshid", "igsh"].forEach(
    function (k) {
      params.delete(k);
    }
  );
  var query = params.toString();
  try {
    history.replaceState(history.state, "", url.pathname + (query ? "?" + query : "") + url.hash);
  } catch (e) {}

  // One visit per tab session: a reload continues the same visit instead of logging a new one.
  var visitId = ss && ss.getItem("vf_visit");
  if (!visitId) {
    visitId = randomId();
    if (ss) ss.setItem("vf_visit", visitId);
    var tz = "";
    try {
      tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "";
    } catch (e) {}
    send({
      type: "view",
      vid: vid,
      visitId: visitId,
      path: location.pathname,
      ref: document.referrer,
      src: tag,
      campaign: campaign,
      fbclid: fbclid,
      lang: navigator.language || "",
      screen: screen.width + "x" + screen.height,
      tz: tz,
    });
  }

  // Engagement: foreground time (seconds) and deepest scroll (%), summed across reloads.
  var activeSeconds = Number((ss && ss.getItem("vf_dur")) || 0);
  var maxScroll = Number((ss && ss.getItem("vf_scroll")) || 0);
  var shownAt = document.visibilityState === "visible" ? Date.now() : 0;

  function measureScroll() {
    var doc = document.documentElement;
    var height = Math.max(doc.scrollHeight, document.body ? document.body.scrollHeight : 0);
    if (height > 0) {
      var pct = Math.min(100, Math.round(((window.scrollY + window.innerHeight) / height) * 100));
      if (pct > maxScroll) maxScroll = pct;
    }
  }
  var scrollQueued = false;
  window.addEventListener(
    "scroll",
    function () {
      if (scrollQueued) return;
      scrollQueued = true;
      requestAnimationFrame(function () {
        scrollQueued = false;
        measureScroll();
      });
    },
    { passive: true }
  );

  function flush() {
    if (shownAt) {
      activeSeconds += (Date.now() - shownAt) / 1000;
      shownAt = 0;
    }
    measureScroll();
    if (ss) {
      ss.setItem("vf_dur", String(activeSeconds));
      ss.setItem("vf_scroll", String(maxScroll));
    }
    send({ type: "leave", visitId: visitId, duration: Math.round(activeSeconds), scroll: maxScroll }, true);
  }

  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "hidden") flush();
    else if (!shownAt) shownAt = Date.now();
  });
  window.addEventListener("pagehide", function () {
    if (shownAt) flush();
  });
})();
