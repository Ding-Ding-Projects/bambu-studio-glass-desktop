// The sign-in page's behaviour: read the state every few seconds, show the matching section, and send the three
// actions with the header the server requires. Text from Tailscale is always set as text, never as markup.
(function () {
  "use strict";
  var sections = ["loading", "ready", "waiting", "joined", "failed"];
  var busy = false;

  function show(id) {
    sections.forEach(function (s) { document.getElementById(s).hidden = s !== id; });
  }

  function steps(stage) {
    var cls = {
      ready: ["on", "", ""],
      waiting: ["done", "on", ""],
      joined: ["done", "done", "on"],
      failed: ["done", "bad", ""]
    }[stage] || ["", "", ""];
    ["s1", "s2", "s3"].forEach(function (id, i) {
      var li = document.getElementById(id);
      li.className = cls[i];
      if (cls[i] === "on") li.setAttribute("aria-current", "step"); else li.removeAttribute("aria-current");
    });
  }

  function render(st) {
    steps(st.stage);
    show(st.stage);
    if (st.stage === "waiting") {
      var link = document.getElementById("openLink");
      var box = document.getElementById("authUrl");
      if (st.authUrl && /^https:\/\//.test(st.authUrl)) {
        box.textContent = st.authUrl;
        link.href = st.authUrl;
        link.hidden = false;
      } else {
        box.textContent = "Waiting for Tailscale to give a link…";
        link.hidden = true;
      }
    } else if (st.stage === "joined") {
      document.getElementById("tailnet").textContent = st.tailnet || "—";
      document.getElementById("address").textContent = st.address || "—";
      var dl = document.getElementById("facts");
      Array.prototype.slice.call(dl.querySelectorAll(".link")).forEach(function (n) { n.remove(); });
      (st.links || []).forEach(function (l) {
        if (!/^https?:\/\//.test(l.url)) return;
        var div = document.createElement("div"); div.className = "link";
        var dt = document.createElement("dt"); dt.textContent = l.label;
        var dd = document.createElement("dd");
        var a = document.createElement("a"); a.href = l.url; a.textContent = l.url; a.target = "_blank"; a.rel = "noopener noreferrer";
        dd.appendChild(a); div.appendChild(dt); div.appendChild(dd); dl.appendChild(div);
      });
      if (!st.links || st.links.length === 0) {
        var none = document.createElement("div"); none.className = "link";
        var t = document.createElement("dt"); t.textContent = "Links to " + st.appName;
        var d = document.createElement("dd"); d.className = "mute"; d.textContent = "Not answering yet; checked again in a moment.";
        none.appendChild(t); none.appendChild(d); dl.appendChild(none);
      }
    } else if (st.stage === "failed") {
      document.getElementById("reason").textContent = st.reason || "Tailscale did not say why.";
    }
  }

  function refresh() {
    fetch("/api/state", { cache: "no-store" })
      .then(function (r) { return r.json(); })
      .then(render)
      .catch(function () { render({ stage: "failed", reason: "This page lost contact with the device. It keeps trying." }); });
  }

  function act(name) {
    if (busy) return;
    busy = true;
    var buttons = document.querySelectorAll("[data-act]");
    buttons.forEach(function (b) { b.disabled = true; });
    fetch("/api/" + name, { method: "POST", headers: { "X-Sign-In-Page": "1" } })
      .then(function (r) { if (!r.ok) return r.text().then(function (t) { throw new Error(t); }); })
      .catch(function (e) { render({ stage: "failed", reason: String(e.message || e) }); })
      .then(function () { busy = false; buttons.forEach(function (b) { b.disabled = false; }); refresh(); });
  }

  document.addEventListener("click", function (e) {
    var b = e.target.closest("[data-act]");
    if (!b) return;
    var c = b.getAttribute("data-confirm");
    if (c && !window.confirm(c)) return;
    act(b.getAttribute("data-act"));
  });

  refresh();
  setInterval(function () { if (!document.hidden) refresh(); }, 2500);
})();
