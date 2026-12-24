// IAS.collab — live multi-user editing for the studio (plain JS, editor only).
//
// Needs the Article Studio server (server-collab.js). Without it (static
// hosting, file://) nothing changes: the Share button only explains that.
//
// How it syncs
//   * The project is mapped to flat "records" (IAS.collabModel, served by the
//     server at /api/collab/model.js): one per 3D object, camera path, text
//     slide and article section (by a stable uid), plus single values (effects,
//     sky, annotations, ...). Stable uids: data-ias-uid on scene entities and
//     slide rows, .uid on camera recordings and sections.
//   * After every local undo step (IAS.history "change") the live project is
//     diffed against the last shared state; the field-level ops go to the
//     server, which numbers and rebroadcasts them. Object drags stream at ~15 Hz.
//   * Remote ops are applied through the narrowest path: transforms are written
//     onto the live entities, slide text/frames into the slide row, sections
//     into the section list, anything else through a partial restoreScene.
//     Local edits not yet acknowledged win over remote ones (so every client
//     converges on the server order). Last writer wins per field; text is not
//     merged character by character (soft "X is editing" locks instead).
//   * Undo/redo in a session undo only your own changes.
//
// Public: IAS.collab = { open(), start(projectId, token), leave(), state, openComments(), openHistory() }
(function () {
  "use strict";
  var IAS = (window.IAS = window.IAS || {});
  if (IAS.collab) return;

  // ───────────────────────── helpers ─────────────────────────
  var COLORS = ["#D6452F", "#2E8C99", "#C99A2E", "#6B4FA0", "#3E7D4F", "#B8371F", "#1F6E79", "#9C5B8E"];
  var ROLE_LABEL = { owner: "Owner", writer: "Writer", "3d-editor": "3D editor", reviewer: "Reviewer" };
  var ROLE_DESC = {
    owner: "The project's creator or an admin: edits everything, invites people and sets their roles.",
    writer: "Edits text: camera stops, sections, titles, captions.",
    "3d-editor": "Edits scene objects, camera paths, effects and the timeline.",
    reviewer: "Read-only; can add comments.",
  };
  var ROLE_HELP = {
    reviewer: "Reviewers can comment only",
    writer: "Writers can edit text only (camera stops, sections, titles, captions)",
    "3d-editor": "3D editors can edit the scene, camera paths, effects and timeline only",
  };
  var LOCK_HELP =
    "Soft lock: text is not merged character by character. The last saved version of a field wins, so wait until they are done or talk to them first.";
  var SERVER_MSG = "Working together needs the studio running on your office computer. Here it does not.";
  var VEC = { position: 1, rotation: 1, scale: 1 };
  var TEXT_REGIONS =
    '#scroll-panel, #article-structure-panel, #article-section-modal, [id="3d-section-modal"], #audio-section-modal, #hotspot-section-modal, #video-section-modal, #add-slide-modal, .text-input-row, .ias-tl-clip';
  var SCENE_REGIONS =
    "#scene-elements-panel, #effects-panel, #capture-panel, #camera-panel, .transform-controls, #camera-draw-modal, #recording-name-modal, #backgroundChange";
  var SHARED_REGIONS = "#hotspots-panel, #videos-panel, #audio-panel, #annotation-modal, #hotspot-modal, #add-video-modal";
  var INTERACTIVE = "input, textarea, select, button, [contenteditable], .ql-editor, .ql-toolbar, label, a, .ias-tl-clip, .transform-icon, [role=button]";

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  function toast(msg, opts) {
    if (IAS.toast) return IAS.toast(msg, opts);
    console.log("[collab]", msg);
  }
  function sm() { return window.sceneManagerInstance || null; }
  function sceneEl() { return document.querySelector("a-scene"); }
  function initials(name) {
    var p = String(name || "?").trim().split(/\s+/);
    return ((p[0] || "?").charAt(0) + (p.length > 1 ? p[p.length - 1].charAt(0) : "")).toUpperCase();
  }
  function randId(n) {
    var a = new Uint8Array(n || 12);
    (window.crypto || {}).getRandomValues ? crypto.getRandomValues(a) : a.forEach(function (_, i) { a[i] = Math.random() * 256; });
    return Array.prototype.map.call(a, function (b) { return ("0" + b.toString(16)).slice(-2); }).join("");
  }
  function newUid(p) { return (p || "u") + randId(5); }
  function fmtTime(t) {
    var d = new Date(t);
    var s = Math.round((Date.now() - t) / 1000);
    if (s < 45) return "just now";
    if (s < 3600) return Math.round(s / 60) + " min ago";
    var today = new Date().toDateString() === d.toDateString();
    return today ? d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : d.toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
  }
  function articleSections() {
    try { return typeof articleStructure !== "undefined" ? articleStructure : null; } catch (e) { return null; } // eslint-disable-line no-undef
  }
  function recorder() {
    var e = document.querySelector("[camera-movement-recorder]");
    return e && e.components && e.components["camera-movement-recorder"];
  }
  function animator() {
    var e = document.querySelector("[scroll-animator]");
    return e && e.components && e.components["scroll-animator"];
  }

  // identity (name + colour remembered in this browser)
  function me() {
    var u = null;
    try { u = JSON.parse(lsGet("ias.collab.user") || "null"); } catch (e) {}
    if (!u || typeof u.id !== "string" || u.id.length < 16) {
      u = { id: "u" + randId(16), name: "", color: COLORS[Math.floor(Math.random() * COLORS.length)] };
      lsSet("ias.collab.user", JSON.stringify(u));
    }
    // logged in (ias-auth.js): the server uses the account name; show it too
    if (IAS.auth && IAS.auth.user && IAS.auth.user.name) u.name = IAS.auth.user.name;
    return u;
  }
  function saveMe(patch) {
    var u = Object.assign(me(), patch);
    lsSet("ias.collab.user", JSON.stringify(u));
    return u;
  }

  // ───────────────────────── server detection ─────────────────────────
  var server = { checked: false, ok: false, hosts: [] };
  function detectServer() {
    if (server.checked) return Promise.resolve(server.ok);
    if (!/^https?:$/.test(location.protocol)) {
      server.checked = true;
      return Promise.resolve(false);
    }
    return fetch("/api/collab/status", { cache: "no-store" })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) {
        server.checked = true;
        server.ok = !!(j && j.ok);
        server.hosts = (j && j.hosts) || [];
        return server.ok;
      })
      .catch(function () {
        server.checked = true;
        server.ok = false;
        return false;
      });
  }
  var modelPromise = null;
  function loadModel() {
    if (IAS.collabModel) return Promise.resolve(IAS.collabModel);
    if (modelPromise) return modelPromise;
    modelPromise = new Promise(function (resolve, reject) {
      var s = document.createElement("script");
      s.src = "/api/collab/model.js";
      s.onload = function () { IAS.collabModel ? resolve(IAS.collabModel) : reject(new Error("model missing")); };
      s.onerror = function () { modelPromise = null; reject(new Error("model failed to load")); };
      document.head.appendChild(s);
    });
    return modelPromise;
  }

  // ───────────────────────── stable uids on project data ─────────────────────────
  function entityGroups(scene) {
    var g = { gltf: [], splat: [], image: [], primitive: [] };
    if (!scene) return g;
    scene.querySelectorAll("[gltf-model]").forEach(function (e) { g.gltf.push(e); });
    scene.querySelectorAll("[gaussian-splatting]").forEach(function (e) { g.splat.push(e.parentElement); });
    scene.querySelectorAll("[data-ias-image]").forEach(function (e) { g.image.push(e); });
    scene.querySelectorAll("[data-ias-primitive]").forEach(function (e) { g.primitive.push(e); });
    return g;
  }
  function entityElements(scene) {
    var g = entityGroups(scene);
    return g.gltf.concat(g.splat, g.image, g.primitive); // captureSceneData order
  }
  function slideRows() {
    return Array.prototype.slice.call(document.querySelectorAll(".text-input-row"));
  }
  var lastSecUids = [];
  function tagUids(data) {
    var scene = sceneEl();
    var els = entityElements(scene);
    (data.entities || []).forEach(function (e, i) {
      var x = els[i];
      if (!x) return;
      var u = x.getAttribute("data-ias-uid");
      if (!u) { u = newUid("e"); x.setAttribute("data-ias-uid", u); }
      e.uid = u;
    });
    var rc = recorder();
    var live = rc && rc.allRecordings;
    (data.cameraRecordings || []).forEach(function (r, i) {
      var l = live && live[i];
      if (l && typeof l === "object") {
        if (!l.uid) l.uid = newUid("p");
        r.uid = l.uid;
      }
    });
    var rows = slideRows();
    var slides = (data.scrollAnimation && data.scrollAnimation.slides) || [];
    slides.forEach(function (s, i) {
      var row = rows[i];
      if (!row) return;
      if (!row.getAttribute("data-ias-uid")) row.setAttribute("data-ias-uid", newUid("s"));
      s.uid = row.getAttribute("data-ias-uid");
    });
    var as = articleSections();
    if (as && Array.isArray(as.sections)) {
      var present = {};
      as.sections.forEach(function (s) { if (s && s.uid) present[s.uid] = 1; });
      as.sections.forEach(function (s, i) {
        if (!s || typeof s !== "object" || s.uid) return;
        // an edited section is saved as a new object: keep the uid of the one it replaced
        var prev = lastSecUids[i];
        s.uid = prev && !present[prev] ? prev : newUid("c");
        present[s.uid] = 1;
      });
      lastSecUids = as.sections.map(function (s) { return s && s.uid; });
      var ds = data.articleStructure && data.articleStructure.sections;
      if (ds) ds.forEach(function (s, i) { if (as.sections[i]) s.uid = as.sections[i].uid; });
    }
    return data;
  }
  // after restoreScene: give the new elements the uids stored in the data
  function assignUids(data, opts) {
    var scene = sceneEl();
    if (!scene || !data) return;
    if (!(opts && opts.skipEntities) && Array.isArray(data.entities)) {
      var g = entityGroups(scene);
      var n = { gltf: 0, splat: 0, image: 0, primitive: 0 };
      data.entities.forEach(function (e) {
        if (!e || !g[e.type]) return;
        var x = g[e.type][n[e.type]++];
        if (x && e.uid) x.setAttribute("data-ias-uid", e.uid);
      });
    }
    if (data.scrollAnimation && Array.isArray(data.scrollAnimation.slides)) {
      var rows = slideRows();
      data.scrollAnimation.slides.forEach(function (s, i) {
        if (rows[i] && s && s.uid) rows[i].setAttribute("data-ias-uid", s.uid);
      });
    }
    var as = articleSections();
    if (as && as.sections) lastSecUids = as.sections.map(function (s) { return s && s.uid; });
  }
  function patchSceneManager() {
    if (typeof SceneManager === "undefined" || !SceneManager.prototype) return false; // eslint-disable-line no-undef
    var proto = SceneManager.prototype; // eslint-disable-line no-undef
    if (proto.__iasCollab) return true;
    var cap = proto.captureSceneData;
    var res = proto.restoreScene;
    proto.captureSceneData = function () {
      var d = cap.apply(this, arguments);
      try { tagUids(d); } catch (e) { console.warn("[collab] uid tagging failed", e); }
      return d;
    };
    proto.restoreScene = function (data, opts) {
      var r = res.apply(this, arguments);
      try { assignUids(data, opts); } catch (e) { console.warn("[collab] uid restore failed", e); }
      return r;
    };
    proto.__iasCollab = true;
    return true;
  }

  // ───────────────────────── session state ─────────────────────────
  var S = {
    status: "off", // off | connecting | live | reconnecting
    ws: null,
    projectId: null,
    projectName: "",
    token: null,
    you: null,
    role: null,
    users: {}, // sid -> {sid,pub,name,color,role}
    presence: {}, // sid -> p
    server: null, // records confirmed by the server
    local: null, // records the UI shows (server + pending)
    seq: 0,
    pending: [], // [{cid, ops}]
    undo: [],
    redo: [],
    comments: {}, // id -> comment
    versions: [],
    thumbs: {},
    members: null,
    invites: null,
    joinedOnce: false,
    retry: 0,
    retryTimer: null,
    suppressUntil: 0,
    previewing: null,
    lastInput: Date.now(),
  };
  var M = null; // IAS.collabModel
  var cidN = 0;
  var live = function () { return S.status === "live" || S.status === "reconnecting"; };
  var canEdit = function () { return S.role === "owner" || S.role === "writer" || S.role === "3d-editor"; };

  function wsSend(o) {
    if (S.ws && S.ws.readyState === 1) {
      S.ws.send(JSON.stringify(o));
      return true;
    }
    return false;
  }

  function start(projectId, token) {
    projectId = Number(projectId);
    if (!projectId || !token) return Promise.reject(new Error("missing project or token"));
    if (live() && S.projectId === projectId) return Promise.resolve();
    if (live()) leave(true);
    patchSceneManager();
    return loadModel().then(function (m) {
      M = m;
      S.projectId = projectId;
      S.token = token;
      S.joinedOnce = false;
      S.pending = [];
      S.undo = [];
      S.redo = [];
      S.retry = 0;
      connect();
    });
  }
  function connect() {
    clearTimeout(S.retryTimer);
    S.status = S.joinedOnce ? "reconnecting" : "connecting";
    renderBar();
    var ws;
    try {
      ws = new WebSocket((location.protocol === "https:" ? "wss://" : "ws://") + location.host + "/api/collab/ws");
    } catch (e) {
      return scheduleRetry();
    }
    S.ws = ws;
    ws.onopen = function () {
      var u = me();
      ws.send(JSON.stringify({ t: "hello", token: S.token, user: { id: u.id, name: u.name || "Guest", color: u.color } }));
    };
    ws.onmessage = function (e) {
      var m;
      try { m = JSON.parse(e.data); } catch (err) { return; }
      // other people's changes: no markup that could run code in this editor (ias-sanitize.js)
      try { if (IAS.sanitizeData) IAS.sanitizeData(m); } catch (err) {}
      try { handle(m); } catch (err) { console.error("[collab] handler failed", m && m.t, err); }
    };
    ws.onclose = function (e) {
      if (S.ws !== ws) return;
      S.ws = null;
      if (S.status === "off") return;
      if (e.code === 4003 || e.code === 4004 || e.code === 4001) {
        toast(e.code === 4004 ? "That project no longer exists on the server." : "This invite link is not valid any more. Ask the owner for a new one.", { kind: "error", timeout: 8000 });
        return leave(true);
      }
      scheduleRetry();
    };
  }
  function scheduleRetry() {
    if (S.status === "off") return;
    S.status = S.joinedOnce ? "reconnecting" : "connecting";
    renderBar();
    var wait = [1000, 2000, 4000, 8000, 15000][Math.min(S.retry++, 4)];
    S.retryTimer = setTimeout(connect, wait);
  }

  function leave(silent) {
    var was = live() || S.status === "connecting";
    S.status = "off";
    clearTimeout(S.retryTimer);
    if (S.ws) { try { S.ws.close(1000, "bye"); } catch (e) {} }
    S.ws = null;
    if (S.previewing) exitPreview(true);
    S.users = {};
    S.presence = {};
    S.pending = [];
    S.role = null;
    unhookUndo();
    clearPresenceVisuals();
    document.body.classList.remove("iasc-live", "iasc-role-owner", "iasc-role-writer", "iasc-role-3d-editor", "iasc-role-reviewer");
    closeDrawer();
    renderBar();
    renderTimelineLayer();
    if (was && !silent) toast("Left the live session. Your copy keeps working on its own.", { timeout: 4000 });
  }

  // ───────────────────────── incoming messages ─────────────────────────
  function handle(m) {
    switch (m.t) {
      case "welcome": return onWelcome(m);
      case "ops": return onOps(m);
      case "reject": return onReject(m);
      case "state": return onState(m);
      case "presence":
        S.presence[m.sid] = m.p;
        return renderPresence();
      case "join":
        S.users[m.user.sid] = m.user;
        toast(m.user.name + " joined as " + (ROLE_LABEL[m.user.role] || m.user.role), { timeout: 2500 });
        renderBar();
        if (S.role === "owner") wsSend({ t: "members" });
        return;
      case "leave":
        delete S.users[m.sid];
        delete S.presence[m.sid];
        renderBar();
        return renderPresence();
      case "role":
        if (S.users[m.sid]) S.users[m.sid].role = m.role;
        if (S.you && m.sid === S.you.sid) {
          S.role = m.role;
          S.you.role = m.role;
          applyRoleUI();
          toast("Your role is now " + ROLE_LABEL[m.role] + ". " + ROLE_DESC[m.role], { timeout: 6000 });
        }
        return renderBar();
      case "comment": return onComment(m);
      case "comment.del":
        Object.keys(S.comments).forEach(function (id) {
          var c = S.comments[id];
          if (c.id === m.id || c.parent === m.id) delete S.comments[id];
        });
        return renderComments();
      case "version.added":
      case "version.updated":
      case "version.saved": {
        var i = S.versions.findIndex(function (v) { return v.id === m.v.id; });
        if (i >= 0) S.versions[i] = m.v;
        else S.versions.unshift(m.v);
        if (m.t === "version.updated") delete S.thumbs[m.v.id];
        if (m.t === "version.saved") toast("Version \u201c" + m.v.name + "\u201d saved", { kind: "success", timeout: 2500 });
        return renderHistory();
      }
      case "versions":
        S.versions = m.list;
        return renderHistory();
      case "thumbs":
        Object.keys(m.thumbs || {}).forEach(function (k) { S.thumbs[k] = m.thumbs[k]; });
        return renderHistory();
      case "thumb.request":
        return setTimeout(function () {
          var t = captureThumb();
          if (t) wsSend({ t: "version.thumb", id: m.id, thumb: t });
        }, Math.min(10000, m.delay || 0));
      case "version": return onVersion(m);
      case "diff": return onDiff(m);
      case "members":
        S.members = m.members;
        return renderShare();
      case "invites":
        S.invites = m.invites;
        return renderShare();
      case "toast":
        return toast(m.msg, { timeout: 4000 });
      case "error":
        return toast(m.msg || "Collaboration error", { kind: m.code === "forbidden" ? "warning" : "error", timeout: 4500 });
    }
  }

  function onWelcome(m) {
    var first = !S.joinedOnce;
    S.you = m.you;
    S.role = m.you.role;
    S.projectName = m.project.name;
    S.users = {};
    (m.users || []).forEach(function (u) { S.users[u.sid] = u; });
    S.presence = m.presence || {};
    S.comments = {};
    (m.comments || []).forEach(function (c) { S.comments[c.id] = c; });
    S.versions = m.versions || [];
    S.members = m.members || null;
    S.seq = m.seq;
    S.server = m.state;
    var oldLocal = S.local;
    S.local = Object.assign({}, S.server);
    S.pending.forEach(function (b) { M.apply(S.local, b.ops); });
    S.status = "live";
    S.retry = 0;
    S.joinedOnce = true;
    document.body.classList.add("iasc-live");
    applyRoleUI();
    hookUndo();
    if (first) {
      applyFull();
      try {
        window.dispatchEvent(new CustomEvent("ias:project-loaded", { detail: { id: m.project.id, name: m.project.name, source: "collab" } }));
      } catch (e) {}
      toast("Live session: " + m.project.name + " \u00b7 you are " + ROLE_LABEL[S.role], { kind: "success", timeout: 3500 });
      if (S.role === "owner") wsSend({ t: "invites" });
    } else {
      // reconnected: show what changed meanwhile, then resend unacknowledged edits
      var ui = M.diff(oldLocal || {}, S.local);
      if (ui.length) applyToUI(ui);
      S.pending.forEach(function (b) { wsSend({ t: "ops", cid: b.cid, ops: b.ops }); });
      toast("Reconnected", { timeout: 1500 });
    }
    renderBar();
    renderComments();
    renderHistory();
    renderShare();
    renderPresence();
  }

  function touched(ops, into) {
    into = into || {};
    ops.forEach(function (o) { into[o.k] = 1; });
    return into;
  }
  function recompute(keys) {
    var oldLocal = S.local;
    var next = Object.assign({}, S.server);
    S.pending.forEach(function (b) { M.apply(next, b.ops); touched(b.ops, keys); });
    S.local = next;
    return keys ? M.diff(oldLocal, next, Object.keys(keys)) : M.diff(oldLocal, next);
  }
  function onOps(m) {
    S.seq = m.seq;
    var mine = S.you && m.by === S.you.sid;
    if (mine && m.restore != null) {
      // my restore: undoable like any other change of mine
      S.undo.push({ ops: m.ops, inv: M.invert(S.local, m.ops) });
      S.redo = [];
    }
    M.apply(S.server, m.ops);
    if (mine && m.cid) S.pending = S.pending.filter(function (b) { return b.cid !== m.cid; });
    var ui = recompute(touched(m.ops));
    if (ui.length && !S.previewing) applyToUI(ui);
    if (!mine && m.label && /^Restore/.test(m.label)) toast((S.users[m.by] ? S.users[m.by].name : "Someone") + ": " + m.label, { timeout: 4000 });
  }
  function onReject(m) {
    S.pending = S.pending.filter(function (b) { return b.cid !== m.cid; });
    var ui = recompute();
    if (ui.length && !S.previewing) applyToUI(ui);
    toast((m.reason || "Change rejected") + " \u2014 your change was undone.", { kind: "warning", timeout: 5000 });
  }
  function onState(m) {
    S.server = m.state;
    S.seq = m.seq;
    var ui = recompute();
    if (ui.length && !S.previewing) applyToUI(ui);
  }

  // ───────────────────────── applying shared state to the editor ─────────────────────────
  function localData() {
    try { return (IAS.history && IAS.history.serialize && IAS.history.serialize()) || (sm() && sm().captureSceneData()) || {}; } catch (e) { return {}; }
  }
  function gridState() {
    return { enabled: !!(sceneEl() && sceneEl().querySelector("a-grid")) };
  }
  function afterApply() {
    S.suppressUntil = Date.now() + 1300;
    setTimeout(function () {
      try { IAS.timeline && IAS.timeline.refresh && IAS.timeline.refresh(); } catch (e) {}
      try { IAS.progress && IAS.progress.refresh && IAS.progress.refresh(); } catch (e) {}
      try { IAS.preview && IAS.preview.scheduleRefresh && IAS.preview.scheduleRefresh(); } catch (e) {}
      renderPresence();
    }, 200);
    clearTimeout(afterApply.t);
    afterApply.t = setTimeout(function () {
      try { IAS.history && IAS.history.adopt && IAS.history.adopt(); } catch (e) {}
      scheduleLocalDiff(50); // anything typed meanwhile
    }, 1350);
  }
  // whole project (first join, leaving a preview)
  function applyFull(records) {
    S.settleUntil = Date.now() + 4000;
    var data = M.fromRecords(records || S.local, localData());
    data.grid = gridState();
    try {
      if (IAS.history && IAS.history._apply) IAS.history._apply(data, { full: true });
      else sm().restoreScene(data);
    } catch (e) {
      console.error("[collab] full apply failed", e);
    }
    afterApply();
    // A joiner's scroll-animator has no recording selected after a full apply, so
    // the timeline showed 0 frames and new comments pinned to frame 1. Select the
    // first camera path once the restore's timers have run (if none is selected).
    setTimeout(function () {
      try {
        var sa = document.querySelector("[scroll-animator]");
        var c = sa && sa.components && sa.components["scroll-animator"];
        var rec = document.querySelector("[camera-movement-recorder]");
        var n = rec && rec.components["camera-movement-recorder"] ? (rec.components["camera-movement-recorder"].allRecordings || []).length : 0;
        if (n && c && !(c.currentRecordingIndex >= 0 && c.currentRecordingIndex < n) && IAS.timeline && IAS.timeline.selectPath) IAS.timeline.selectPath(0);
        else if (n && IAS.timeline && IAS.timeline.total === 0 && IAS.timeline.selectPath) IAS.timeline.selectPath(c && c.currentRecordingIndex >= 0 ? c.currentRecordingIndex : 0);
      } catch (e) {}
    }, 700);
  }
  function uidEl(u) {
    var s = sceneEl();
    return s ? s.querySelector('[data-ias-uid="' + String(u).replace(/["\\]/g, "") + '"]') : null;
  }
  function slideRow(u) {
    return document.querySelector('.text-input-row[data-ias-uid="' + String(u).replace(/["\\]/g, "") + '"]');
  }
  function quillOf(row) {
    var c = row && row.querySelector(".quill-editor-container");
    return c && c.quillInstance;
  }

  // Apply ops (already in S.local) to the editor through the narrowest path.
  function applyToUI(ops) {
    var rest = [];
    var tf = [];
    var slides = [];
    var secs = false;
    var simple = [];
    ops.forEach(function (op) {
      var kind = M.kindOf(op.k);
      var id = op.k.slice(kind.length + 1);
      if (kind === "ent" && op.f && VEC[op.f] && uidEl(id)) tf.push(op);
      else if (kind === "ent" && op.f && /^(material|geometry|name)$/.test(op.f) && uidEl(id)) simple.push(op);
      else if (kind === "slide" && op.f && /^(text|frameNumber|durationFrames)$/.test(op.f) && slideRow(id)) slides.push(op);
      else if (kind === "sec" || op.k === "order:sec") secs = true;
      else if (op.k === "meta:sky" || op.k === "fx") simple.push(op);
      else rest.push(op);
    });
    var ed = window.__activeEditor;
    var keptLocal = false;
    tf.forEach(function (op) {
      var x = uidEl(op.k.slice(4));
      var rec = S.local[op.k];
      if (x && rec && rec[op.f] != null) x.setAttribute(op.f, rec[op.f]);
    });
    if (tf.length) { try { ed && ed.viewport && ed.viewport.updateTransform(); } catch (e) {} }
    simple.forEach(function (op) {
      var s = sceneEl();
      if (op.k === "meta:sky") {
        var sky = s && s.querySelector("a-sky");
        var v = S.local["meta:sky"];
        if (sky && v && v.color) sky.setAttribute("color", v.color);
      } else if (op.k === "fx") {
        var fx = S.local.fx || {};
        var hasStack = Array.isArray(fx.stack) && window.IAS_FX;
        if (s && (fx.effect || hasStack)) {
          s.setAttribute("post-processing", { effect: hasStack ? "none" : fx.effect || "none", stack: hasStack ? window.IAS_FX.stringifyStack(fx.stack) : "" });
        }
      } else {
        var x = uidEl(op.k.slice(4));
        var rec = S.local[op.k] || {};
        if (op.f === "name") x.setAttribute("data-ias-name", rec.name || "");
        else if (rec[op.f]) x.setAttribute(op.f, rec[op.f]);
      }
    });
    slides.forEach(function (op) {
      var row = slideRow(op.k.slice(6));
      var rec = S.local[op.k] || {};
      if (op.f === "text") {
        var q = quillOf(row);
        if (q && q.root.innerHTML !== rec.text) {
          // Someone typing here keeps their text (it is sent next and wins as the
          // later write); everyone else gets the collaborator's version.
          if (q.hasFocus()) { keptLocal = true; return; }
          if (IAS.safeSetHTML) IAS.safeSetHTML(q.root, rec.text || "");
          else q.root.innerHTML = rec.text || "";
        }
      } else {
        var inp = row.querySelector(op.f === "frameNumber" ? ".frameNumber" : ".durationFrames");
        if (inp && document.activeElement === inp) { keptLocal = true; return; }
        if (inp) inp.value = rec[op.f];
      }
    });
    if (secs) {
      var as = articleSections();
      if (as) {
        var d = M.fromRecords(S.local, {});
        as.sections = d.articleStructure.sections;
        lastSecUids = as.sections.map(function (s) { return s.uid; });
        try { typeof updateSectionsList === "function" && updateSectionsList(); } catch (e) {} // eslint-disable-line no-undef
      }
    }
    if (rest.length) partialRestore(rest);
    afterApply();
    if (keptLocal) toast("A collaborator changed the text you are editing; your version is kept and sent when you continue.", { timeout: 4000 });
    flashChanges(ops);
  }

  // restoreScene with only the affected top-level values
  function partialRestore(ops) {
    var m = sm();
    if (!m) return;
    var full = M.fromRecords(S.local, localData());
    var part = { grid: gridState() };
    var rebuildEntities = false;
    ops.forEach(function (op) {
      var kind = M.kindOf(op.k);
      if (kind === "ent" || op.k === "order:ent" || op.k === "meta:annotations" || op.k === "meta:tooltips") rebuildEntities = true;
      else if (kind === "path" || op.k === "order:path") {
        part.cameraRecordings = full.cameraRecordings;
        part.selectedRecording = (recorder() && recorder().selectedRecordingIndex) || 0;
      } else if (kind === "slide" || op.k === "order:slide" || op.k === "meta:scroll") part.scrollAnimation = full.scrollAnimation;
      else if (kind === "sec" || op.k === "order:sec") part.articleStructure = full.articleStructure;
      else if (op.k === "fx") part.effects = full.effects;
      else if (kind === "meta") part[op.k.slice(5)] = full[op.k.slice(5)];
    });
    try {
      if (rebuildEntities) {
        part.entities = full.entities;
        part.tooltips = full.tooltips || [];
        if (full.annotations) part.annotations = full.annotations;
        try { window.__activeEditor && window.__activeEditor.clearSelection(); } catch (e) {}
        m.restoreScene(part);
      } else {
        m.restoreScene(part, { skipEntities: true });
      }
    } catch (e) {
      console.error("[collab] partial restore failed; doing a full one", e);
      applyFull();
    }
  }

  // ───────────────────────── outgoing changes ─────────────────────────
  var diffTimer = null;
  function scheduleLocalDiff(ms) {
    clearTimeout(diffTimer);
    diffTimer = setTimeout(localDiff, ms == null ? 60 : ms);
  }
  function localDiff() {
    diffTimer = null;
    if (!live() || !M || !S.local || S.previewing) return;
    if (Date.now() < S.suppressUntil) return scheduleLocalDiff(S.suppressUntil - Date.now() + 20);
    var data = localData();
    if (!data || !data.entities) return;
    var cur = M.toRecords(data);
    var ops = M.diff(S.local, cur);
    if (!ops.length) return;
    var ok = [], denied = [];
    ops.forEach(function (op) { (M.allowed(S.role, op.k) ? ok : denied).push(op); });
    if (denied.length) {
      var back = M.diff(cur, S.local, Object.keys(touched(denied)));
      applyToUI(back);
      roleWarn();
    }
    // right after joining / leaving a preview the editor normalises the loaded
    // data (default geometry fields, Quill HTML): shared, but not an undo step
    if (ok.length) sendOps(ok, { label: (IAS.history && IAS.history.state && IAS.history.state().undoLabel) || "Edit", noUndo: Date.now() < S.settleUntil });
  }
  function sendOps(ops, opts) {
    opts = opts || {};
    var inv = M.invert(S.local, ops);
    M.apply(S.local, ops);
    var cid = "b" + (++cidN).toString(36) + randId(2);
    S.pending.push({ cid: cid, ops: ops });
    wsSend({ t: "ops", cid: cid, ops: ops, label: opts.label });
    if (!opts.noUndo) {
      S.undo.push({ ops: ops, inv: inv });
      if (S.undo.length > 100) S.undo.shift();
      if (!opts.keepRedo) S.redo = [];
    }
    renderUndo();
  }

  // live transform streaming while dragging (~15 Hz)
  var drag = null;
  function readTf(x) {
    var o = {};
    Object.keys(VEC).forEach(function (f) { o[f] = M.vec(x.getAttribute(f)); });
    return o;
  }
  function selectedEls() {
    var ed = window.__activeEditor;
    return ((ed && ed.selectedEntities) || []).map(function (o) { return o && o.el; }).filter(function (x) { return x && x.getAttribute && x.getAttribute("data-ias-uid"); });
  }
  function onPointerDown(e) {
    if (!live() || e.target.tagName !== "CANVAS") return;
    drag = { start: {}, last: 0 };
    selectedEls().forEach(function (x) { drag.start[x.getAttribute("data-ias-uid")] = readTf(x); });
  }
  function onPointerMove(e) {
    if (!drag || !live() || !e.buttons || S.previewing) return;
    var now = Date.now();
    if (now - drag.last < 66) return;
    drag.last = now;
    var ops = [];
    selectedEls().forEach(function (x) {
      var u = x.getAttribute("data-ias-uid");
      var k = "ent:" + u;
      var rec = S.local[k];
      if (!rec) return;
      if (!drag.start[u]) drag.start[u] = { position: rec.position, rotation: rec.rotation, scale: rec.scale };
      var t = readTf(x);
      Object.keys(VEC).forEach(function (f) { if (!M.eq(t[f], rec[f])) ops.push({ k: k, f: f, v: t[f] }); });
    });
    if (!ops.length) return;
    if (!ops.every(function (op) { return M.allowed(S.role, op.k); })) return; // reverted on release
    sendOps(ops, { noUndo: true });
  }
  function onPointerUp() {
    if (!drag) return;
    var d = drag;
    drag = null;
    if (!live()) return;
    setTimeout(function () {
      localDiff(); // final values (and anything else) go out now
      var fwd = [], inv = [];
      Object.keys(d.start).forEach(function (u) {
        var rec = S.local["ent:" + u];
        if (!rec) return;
        Object.keys(VEC).forEach(function (f) {
          if (!M.eq(rec[f], d.start[u][f])) {
            fwd.push({ k: "ent:" + u, f: f, v: rec[f] });
            inv.push({ k: "ent:" + u, f: f, v: d.start[u][f] });
          }
        });
      });
      if (fwd.length && M.allowed(S.role, fwd[0].k)) {
        S.undo.push({ ops: fwd, inv: inv });
        S.redo = [];
        renderUndo();
      }
    }, 30);
  }

  // ───────────────────────── undo / redo (own changes only) ─────────────────────────
  var orig = null;
  function hookUndo() {
    if (orig || !IAS.history) return;
    orig = { undo: IAS.history.undo, redo: IAS.history.redo, canUndo: IAS.history.canUndo, canRedo: IAS.history.canRedo };
    IAS.history.undo = function () { return live() ? collabStep(-1) : orig.undo.apply(this, arguments); };
    IAS.history.redo = function () { return live() ? collabStep(1) : orig.redo.apply(this, arguments); };
    IAS.history.canUndo = function () { return live() ? S.undo.length > 0 : orig.canUndo.apply(this, arguments); };
    IAS.history.canRedo = function () { return live() ? S.redo.length > 0 : orig.canRedo.apply(this, arguments); };
    renderUndo();
  }
  function unhookUndo() {
    if (!orig || !IAS.history) return;
    IAS.history.undo = orig.undo;
    IAS.history.redo = orig.redo;
    IAS.history.canUndo = orig.canUndo;
    IAS.history.canRedo = orig.canRedo;
    orig = null;
    try { IAS.history.adopt && IAS.history.adopt(); } catch (e) {}
    // let the regular buttons show the local stack again
    try { window.dispatchEvent(new CustomEvent("ias:history", { detail: IAS.history.state() })); } catch (e) {}
  }
  function collabStep(dir) {
    if (S.previewing) return false;
    try { IAS.history.flush && IAS.history.flush(); } catch (e) {}
    localDiff();
    var from = dir < 0 ? S.undo : S.redo;
    var e = from.pop();
    if (!e) {
      toast(dir < 0 ? "Nothing of yours to undo. In a shared session undo only takes back your own changes." : "Nothing to redo.", { timeout: 3000 });
      renderUndo();
      return false;
    }
    var ops = (dir < 0 ? e.inv : e.ops).filter(function (op) { return M.allowed(S.role, op.k); });
    if (ops.length) {
      var ui = M.diff(S.local, M.apply(Object.assign({}, S.local), ops), Object.keys(touched(ops)));
      sendOps(ops, { noUndo: true });
      applyToUI(ui);
    }
    (dir < 0 ? S.redo : S.undo).push(e);
    toast(dir < 0 ? "Undid your last change" : "Redid your change", { timeout: 1500 });
    renderUndo();
    return true;
  }
  function renderUndo() {
    if (!live()) return;
    var bar = document.querySelector(".ias-safety-bar");
    if (!bar) return;
    var u = bar.querySelector('[data-ias="undo"]');
    var r = bar.querySelector('[data-ias="redo"]');
    if (u) { u.disabled = !S.undo.length; u.title = "Undo your last change (shared session)"; }
    if (r) { r.disabled = !S.redo.length; r.title = "Redo your change (shared session)"; }
  }

  // ───────────────────────── roles in the UI ─────────────────────────
  function blockedSelector(role) {
    if (role === "reviewer" || S.previewing) return [TEXT_REGIONS, SCENE_REGIONS, SHARED_REGIONS, "#ias-timeline-dock .ias-tl-lane, #ias-timeline-dock .ias-tl-ruler"].join(", ");
    if (role === "writer") return SCENE_REGIONS;
    if (role === "3d-editor") return TEXT_REGIONS;
    return "";
  }
  // Controls that only change what you LOOK at (which camera path, which frame)
  // are never edits, so no role is blocked from them. Without this a 3D editor
  // or reviewer could not pick a path: the timeline stayed at 0 frames.
  var VIEW_NAV = "#recording-select-scroll, #frame-slider, .ias-tl-sel, .ias-tl-head, #ias-preview-pane, .ias-preview-head";
  function blockedTarget(t) {
    if (!live() || !t || !t.closest || t.closest(".iasc-ui")) return null;
    if (t.closest(VIEW_NAV)) return null;
    var sel = blockedSelector(S.role);
    if (!sel) return null;
    var hit = t.closest(sel);
    if (!hit) return null;
    if (S.role === "reviewer" || S.previewing) {
      // reviewers may still look around: only real controls are blocked
      return t.closest(INTERACTIVE) || t.closest(".ias-tl-lane, .ias-tl-ruler") ? hit : null;
    }
    return t.closest(INTERACTIVE) ? hit : null;
  }
  var warnAt = 0;
  function roleWarn() {
    if (Date.now() - warnAt < 2500) return;
    warnAt = Date.now();
    toast(S.previewing ? "Previewing an old version (read-only). Choose \u201cBack to live\u201d to edit." : (ROLE_HELP[S.role] || "Not allowed for your role") + " \u2014 your change was undone.", { kind: "warning", timeout: 3500 });
  }
  function guard(e) {
    var hit = blockedTarget(e.target);
    if (!hit) return;
    if (e.type === "keydown" && (e.key === "Tab" || e.key === "Escape")) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.type === "pointerdown" || e.type === "keydown" || e.type === "drop" || e.type === "paste") roleWarn();
  }
  ["pointerdown", "mousedown", "click", "dblclick", "keydown", "beforeinput", "input", "paste", "drop", "change"].forEach(function (t) {
    document.addEventListener(t, guard, true);
  });
  // canvas: writers / reviewers must not delete objects with the Delete key
  document.addEventListener("keydown", function (e) {
    if (!live() || (S.role !== "writer" && S.role !== "reviewer" && !S.previewing)) return;
    if ((e.key === "Delete" || e.key === "Backspace") && !(e.target && e.target.closest && e.target.closest("input, textarea, [contenteditable]"))) {
      e.stopImmediatePropagation();
      e.preventDefault();
      roleWarn();
    }
  }, true);
  var tip = null;
  document.addEventListener("mouseover", function (e) {
    var hit = blockedTarget(e.target);
    if (!hit) { if (tip) tip.hidden = true; return; }
    if (!tip) { tip = el("div", "iasc-ui iasc-tip"); tip.setAttribute("role", "tooltip"); document.body.appendChild(tip); }
    tip.textContent = S.previewing ? "Read-only preview of an old version" : ROLE_HELP[S.role] || "";
    tip.hidden = false;
    var r = e.target.getBoundingClientRect();
    tip.style.left = Math.max(8, Math.min(window.innerWidth - 260, r.left)) + "px";
    tip.style.top = Math.min(window.innerHeight - 40, r.bottom + 6) + "px";
  }, true);
  function applyRoleUI() {
    ["owner", "writer", "3d-editor", "reviewer"].forEach(function (r) { document.body.classList.toggle("iasc-role-" + r, S.role === r && live()); });
    renderBar();
  }

  // ───────────────────────── presence (outgoing) ─────────────────────────
  var lastP = "";
  var lastPAt = 0;
  function editingInfo() {
    var a = document.activeElement;
    if (!a || !a.closest) return null;
    var row = a.closest(".text-input-row");
    if (row && row.getAttribute("data-ias-uid")) {
      var q = quillOf(row);
      var sel = q && q.hasFocus() ? q.getSelection() : null;
      var o = { k: "slide:" + row.getAttribute("data-ias-uid") };
      if (sel) { o.i = sel.index; o.l = sel.length; }
      return o;
    }
    var as = articleSections();
    if (as && as.currentEditIndex >= 0 && a.closest('#article-section-modal, [id="3d-section-modal"], #audio-section-modal, #hotspot-section-modal, #video-section-modal')) {
      var s = as.sections[as.currentEditIndex];
      if (s && s.uid) return { k: "sec:" + s.uid };
    }
    return null;
  }
  function presenceNow() {
    var p = {};
    var s = sceneEl();
    var cam = s && s.camera;
    if (cam && window.THREE) {
      var v = new THREE.Vector3(), q = new THREE.Quaternion();
      cam.getWorldPosition(v);
      cam.getWorldQuaternion(q);
      p.cam = [v.x, v.y, v.z, q.x, q.y, q.z, q.w].map(function (n) { return Math.round(n * 1000) / 1000; });
    }
    p.sel = selectedEls().map(function (x) { return x.getAttribute("data-ias-uid"); });
    var st = IAS.sync && IAS.sync.state;
    if (st) { p.frame = Math.round(st.frame) + 1; p.rec = st.rec; }
    else if (IAS.timeline) p.frame = IAS.timeline.frame;
    try { p.stage = (IAS.nav && IAS.nav.current && IAS.nav.current().stage) || ""; } catch (e) {}
    p.edit = editingInfo();
    p.away = document.hidden || Date.now() - S.lastInput > 60000;
    return p;
  }
  function presenceTick() {
    if (S.status !== "live") return;
    var p = presenceNow();
    var j = JSON.stringify(p);
    var now = Date.now();
    if (j === lastP && now - lastPAt < 15000) return;
    lastP = j;
    lastPAt = now;
    wsSend({ t: "presence", p: p });
  }
  ["pointermove", "keydown", "wheel", "pointerdown"].forEach(function (t) {
    window.addEventListener(t, function () { S.lastInput = Date.now(); }, { passive: true, capture: true });
  });

  // ───────────────────────── presence (rendering) ─────────────────────────
  var visuals = {}; // sid -> {group, boxes:[]}
  function labelSprite(text, color) {
    var c = document.createElement("canvas");
    var ctx = c.getContext("2d");
    var font = "600 28px 'Inter Tight', system-ui, sans-serif";
    ctx.font = font;
    var w = Math.ceil(ctx.measureText(text).width) + 28;
    c.width = w; c.height = 44;
    ctx.font = font;
    ctx.fillStyle = color;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(0, 0, w, 44, 10); else ctx.rect(0, 0, w, 44);
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.textBaseline = "middle";
    ctx.fillText(text, 14, 23);
    var tex = new THREE.CanvasTexture(c);
    var mat = new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true });
    var sp = new THREE.Sprite(mat);
    sp.scale.set(0.22 * w / 44, 0.22, 1);
    sp.renderOrder = 999;
    return sp;
  }
  function cameraGizmo(user) {
    var g = new THREE.Group();
    g.name = "iasc-remote-camera";
    g.userData.iascUi = true;
    var col = new THREE.Color(user.color || "#2E8C99");
    // small frustum (pyramid pointing down -Z, like a camera)
    var a = 0.32, b = 0.2, d = 0.5;
    var pts = [[0, 0, 0], [-a, b, -d], [0, 0, 0], [a, b, -d], [0, 0, 0], [a, -b, -d], [0, 0, 0], [-a, -b, -d],
      [-a, b, -d], [a, b, -d], [a, b, -d], [a, -b, -d], [a, -b, -d], [-a, -b, -d], [-a, -b, -d], [-a, b, -d]];
    var geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute([].concat.apply([], pts), 3));
    var lines = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: col, depthTest: false, transparent: true }));
    lines.renderOrder = 998;
    g.add(lines);
    var cone = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.16, 12), new THREE.MeshBasicMaterial({ color: col, depthTest: false, transparent: true, opacity: 0.9 }));
    cone.rotation.x = Math.PI / 2;
    cone.position.z = -0.08;
    g.add(cone);
    var label = labelSprite(user.name || "Guest", user.color || "#2E8C99");
    label.position.set(0, 0.3, 0);
    g.add(label);
    g.userData.label = label;
    return g;
  }
  function disposeObj(o) {
    o.traverse(function (n) {
      if (n.geometry) n.geometry.dispose();
      if (n.material) { if (n.material.map) n.material.map.dispose(); n.material.dispose(); }
    });
  }
  function clearPresenceVisuals() {
    Object.keys(visuals).forEach(function (sid) { dropVisual(sid); });
    document.querySelectorAll(".iasc-editing").forEach(function (x) { x.classList.remove("iasc-editing"); x.style.removeProperty("--iasc-c"); });
    document.querySelectorAll(".iasc-badge, .iasc-caret").forEach(function (x) { x.remove(); });
  }
  function dropVisual(sid) {
    var v = visuals[sid];
    if (!v) return;
    if (v.group && v.group.parent) v.group.parent.remove(v.group);
    if (v.group) disposeObj(v.group);
    (v.boxes || []).forEach(function (b) { if (b.parent) b.parent.remove(b); disposeObj(b); });
    delete visuals[sid];
  }
  function renderPresence() {
    renderBar();
    renderTextPresence();
    renderTimelineLayer();
    if (!live() || !window.THREE) return clearPresenceVisuals();
    var s = sceneEl();
    if (!s || !s.object3D) return;
    Object.keys(visuals).forEach(function (sid) { if (!S.users[sid] || sid === (S.you && S.you.sid)) dropVisual(sid); });
    Object.keys(S.users).forEach(function (sid) {
      if (S.you && sid === S.you.sid) return;
      var u = S.users[sid];
      var p = S.presence[sid] || {};
      var v = visuals[sid] || (visuals[sid] = { boxes: [], sel: "" });
      if (!v.group && p.cam) {
        v.group = cameraGizmo(u);
        s.object3D.add(v.group);
      }
      if (v.group && p.cam) {
        v.group.visible = true;
        v.group.position.set(p.cam[0], p.cam[1], p.cam[2]);
        v.group.quaternion.set(p.cam[3], p.cam[4], p.cam[5], p.cam[6]);
        v.group.traverse(function (n) { if (n.material) n.material.opacity = p.away ? 0.35 : 0.95; });
      }
      var selKey = (p.sel || []).join(",");
      if (selKey !== v.sel) {
        v.boxes.forEach(function (b) { if (b.parent) b.parent.remove(b); disposeObj(b); });
        v.boxes = [];
        v.sel = selKey;
        (p.sel || []).forEach(function (uid) {
          var x = uidEl(uid);
          if (!x || !x.object3D) return;
          var box = new THREE.BoxHelper(x.object3D, new THREE.Color(u.color || "#2E8C99"));
          box.userData.iascUi = true;
          box.userData.target = x.object3D;
          box.material.depthTest = false;
          box.material.transparent = true;
          box.renderOrder = 997;
          s.object3D.add(box);
          v.boxes.push(box);
        });
      }
    });
  }
  function tickBoxes() {
    Object.keys(visuals).forEach(function (sid) {
      (visuals[sid].boxes || []).forEach(function (b) { try { b.update(); } catch (e) {} });
    });
  }
  function renderTextPresence() {
    document.querySelectorAll(".iasc-badge, .iasc-caret").forEach(function (x) { x.remove(); });
    document.querySelectorAll(".iasc-editing").forEach(function (x) { x.classList.remove("iasc-editing"); x.style.removeProperty("--iasc-c"); });
    if (!live()) return;
    Object.keys(S.presence).forEach(function (sid) {
      var p = S.presence[sid];
      var u = S.users[sid];
      if (!u || !p || !p.edit || (S.you && sid === S.you.sid)) return;
      var k = p.edit.k;
      if (k.indexOf("slide:") === 0) {
        var row = slideRow(k.slice(6));
        if (!row) return;
        markEditing(row, u, "slide");
        var q = quillOf(row);
        if (q && p.edit.i != null) {
          try {
            var b = q.getBounds(Math.min(p.edit.i, q.getLength() - 1), p.edit.l || 0);
            var cont = row.querySelector(".quill-editor-container");
            var caret = el("div", "iasc-ui iasc-caret");
            caret.style.setProperty("--iasc-c", u.color);
            caret.style.left = q.container.offsetLeft + b.left + "px";
            caret.style.top = q.container.offsetTop + b.top + "px";
            caret.style.height = Math.max(14, b.height) + "px";
            caret.setAttribute("data-name", u.name);
            caret.setAttribute("aria-hidden", "true");
            cont.appendChild(caret);
          } catch (e) {}
        }
      } else if (k.indexOf("sec:") === 0) {
        var as = articleSections();
        var idx = as ? as.sections.findIndex(function (s) { return s.uid === k.slice(4); }) : -1;
        var items = document.querySelectorAll("#sections-list .project-list-item");
        if (idx >= 0 && items[idx]) markEditing(items[idx], u, "section");
        if (as && as.currentEditIndex === idx && idx >= 0) {
          var modal = document.querySelector('#article-section-modal[style*="flex"], [id="3d-section-modal"][style*="flex"], #audio-section-modal[style*="flex"], #hotspot-section-modal[style*="flex"], #video-section-modal[style*="flex"]');
          var box = modal && (modal.querySelector(".modal-content") || modal.firstElementChild);
          if (box) markEditing(box, u, "section");
        }
      }
    });
  }
  function markEditing(node, u, what) {
    node.classList.add("iasc-editing");
    node.style.setProperty("--iasc-c", u.color);
    var b = el("div", "iasc-ui iasc-badge", u.name + " is editing this " + what);
    b.title = LOCK_HELP;
    node.appendChild(b);
  }

  // timeline: remote playheads + comment pins
  function timelineGeometry() {
    var content = document.querySelector("#ias-timeline-dock .ias-tl-content, .ias-tl .ias-tl-content");
    if (!content || !IAS.timeline) return null;
    var total = IAS.timeline.total || 0;
    if (total < 2) return null;
    var w = parseFloat(content.style.width) || content.scrollWidth;
    var ppf = (w - 40) / (total - 1);
    if (!(ppf > 0)) return null;
    return { content: content, ppf: ppf, total: total };
  }
  function currentRec() {
    var st = IAS.sync && IAS.sync.state;
    if (st && st.rec != null && st.rec >= 0) return st.rec;
    var a = animator();
    return a ? a.currentRecordingIndex : -1;
  }
  function renderTimelineLayer() {
    var old = document.querySelector(".iasc-tl-layer");
    var g = live() ? timelineGeometry() : null;
    if (!g) { if (old) old.remove(); return; }
    var layer = old;
    if (!layer || layer.parentNode !== g.content) {
      if (layer) layer.remove();
      layer = el("div", "iasc-ui iasc-tl-layer");
      g.content.appendChild(layer);
    }
    layer.innerHTML = "";
    var rec = currentRec();
    Object.keys(S.presence).forEach(function (sid) {
      var p = S.presence[sid], u = S.users[sid];
      if (!u || !p || (S.you && sid === S.you.sid) || p.frame == null) return;
      if (p.rec != null && rec >= 0 && p.rec !== rec) return;
      var ph = el("div", "iasc-tl-ph" + (p.away ? " is-away" : ""));
      ph.style.left = (Math.min(p.frame, g.total) - 1) * g.ppf + "px";
      ph.style.setProperty("--iasc-c", u.color);
      ph.title = u.name + " \u00b7 frame " + Math.round(p.frame);
      var f = el("span", "iasc-tl-flag", initials(u.name));
      ph.appendChild(f);
      layer.appendChild(ph);
    });
    roots().forEach(function (c) {
      if (c.resolved) return;
      if (c.rec != null && c.rec >= 0 && rec >= 0 && c.rec !== rec) return;
      var pin = el("button", "iasc-tl-pin");
      pin.type = "button";
      pin.style.left = (Math.min(c.frame, g.total) - 1) * g.ppf + "px";
      pin.style.setProperty("--iasc-c", c.color || "#C99A2E");
      var n = replies(c.id).length;
      pin.title = c.author + " at frame " + c.frame + ": " + c.text.slice(0, 80) + (n ? " (" + n + " repl" + (n > 1 ? "ies" : "y") + ")" : "");
      pin.setAttribute("aria-label", "Comment by " + c.author + " at frame " + c.frame);
      pin.addEventListener("click", function (e) {
        e.stopPropagation();
        openComments(c.id);
        jumpTo(c);
      });
      pin.addEventListener("pointerdown", function (e) { e.stopPropagation(); });
      layer.appendChild(pin);
    });
  }

  // ───────────────────────── top bar ─────────────────────────
  var bar = null;
  function mountBar() {
    var slot = document.getElementById("ias-topbar-actions");
    if (!bar) {
      bar = el("div", "iasc-ui iasc-bar");
      bar.setAttribute("role", "group");
      bar.setAttribute("aria-label", "Collaboration");
      bar.innerHTML =
        '<div class="iasc-avatars" aria-live="polite"></div>' +
        '<button type="button" class="iasc-btn iasc-only-live" data-c="comments" title="Comments pinned to frames"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16v11H9l-5 4z"/></svg><span class="iasc-lbl">Comments</span><span class="iasc-count" hidden></span></button>' +
        '<button type="button" class="iasc-btn iasc-only-live" data-c="history" title="Versions: save, preview, compare, restore"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5M12 7v5l3 3"/></svg><span class="iasc-lbl">Versions</span></button>' +
        '<button type="button" class="iasc-btn iasc-btn--share" data-c="share" title="Invite people to edit this article with you">Invite</button>';
      bar.querySelector('[data-c="share"]').addEventListener("click", function () { openShare(); });
      bar.querySelector('[data-c="comments"]').addEventListener("click", function () { toggleDrawer("comments"); });
      bar.querySelector('[data-c="history"]').addEventListener("click", function () { toggleDrawer("history"); });
    }
    if (slot) {
      if (bar.parentNode !== slot) slot.insertBefore(bar, slot.firstChild);
      bar.classList.remove("iasc-bar--floating");
      return true;
    }
    if (!bar.parentNode) document.body.appendChild(bar);
    bar.classList.add("iasc-bar--floating");
    return false;
  }
  function renderBar() {
    if (!bar) return;
    bar.classList.toggle("is-live", live());
    var av = bar.querySelector(".iasc-avatars");
    var share = bar.querySelector('[data-c="share"]');
    share.textContent = live() ? (S.status === "live" ? "Live" : "Reconnecting\u2026") : S.status === "connecting" ? "Connecting\u2026" : "Invite";
    share.classList.toggle("is-live", S.status === "live");
    share.classList.toggle("is-warn", S.status === "reconnecting");
    var n = roots().filter(function (c) { return !c.resolved; }).length;
    var cnt = bar.querySelector(".iasc-count");
    cnt.hidden = !n;
    cnt.textContent = String(n);
    if (!live()) { av.innerHTML = ""; return; }
    var list = Object.keys(S.users).map(function (k) { return S.users[k]; });
    list.sort(function (a, b) { return (a.sid === S.you.sid ? -1 : 0) - (b.sid === S.you.sid ? -1 : 0); });
    av.innerHTML = list.slice(0, 8).map(function (u) {
      var p = S.presence[u.sid] || {};
      var mine = S.you && u.sid === S.you.sid;
      var away = !mine && p.away;
      var title = u.name + (mine ? " (you)" : "") + " \u00b7 " + (ROLE_LABEL[u.role] || u.role) + (away ? " \u00b7 away" : "") + (!mine && p.frame ? " \u00b7 frame " + Math.round(p.frame) : "");
      return '<button type="button" class="iasc-avatar' + (away ? " is-away" : "") + (mine ? " is-me" : "") + '" data-sid="' + esc(u.sid) + '" style="--iasc-c:' + esc(u.color) + '" title="' + esc(title) + '" aria-label="' + esc(title) + '">' + esc(initials(u.name)) + "</button>";
    }).join("") + (list.length > 8 ? '<span class="iasc-more">+' + (list.length - 8) + "</span>" : "");
    av.querySelectorAll(".iasc-avatar").forEach(function (b) {
      b.addEventListener("click", function () {
        var p = S.presence[b.getAttribute("data-sid")];
        if (p && p.frame) jumpTo({ rec: p.rec, frame: Math.round(p.frame) });
      });
    });
  }

  // ───────────────────────── modal + drawer shells ─────────────────────────
  var modal = null;
  function openModal(title, cls) {
    closeModal();
    modal = el("div", "iasc-ui iasc-modal-backdrop");
    modal.innerHTML = '<div class="iasc-modal ' + (cls || "") + '" role="dialog" aria-modal="true" aria-labelledby="iasc-modal-title"><div class="iasc-modal-head"><h2 id="iasc-modal-title"></h2><button type="button" class="iasc-x" aria-label="Close">\u00d7</button></div><div class="iasc-modal-body"></div></div>';
    modal.querySelector("h2").textContent = title;
    modal.addEventListener("mousedown", function (e) { if (e.target === modal) closeModal(); });
    modal.querySelector(".iasc-x").addEventListener("click", closeModal);
    modal.addEventListener("keydown", function (e) { if (e.key === "Escape") { e.stopPropagation(); closeModal(); } });
    document.body.appendChild(modal);
    return modal.querySelector(".iasc-modal-body");
  }
  function closeModal() {
    if (modal) modal.remove();
    modal = null;
  }
  var drawer = null;
  var drawerKind = null;
  function toggleDrawer(kind) {
    if (drawer && drawerKind === kind) return closeDrawer();
    openDrawer(kind);
  }
  function openDrawer(kind) {
    if (!drawer) {
      drawer = el("aside", "iasc-ui iasc-drawer");
      drawer.setAttribute("role", "complementary");
      drawer.innerHTML = '<div class="iasc-drawer-head"><h2></h2><button type="button" class="iasc-x" aria-label="Close panel">\u00d7</button></div><div class="iasc-drawer-body"></div>';
      drawer.querySelector(".iasc-x").addEventListener("click", closeDrawer);
      document.body.appendChild(drawer);
    }
    drawerKind = kind;
    drawer.setAttribute("aria-label", kind === "comments" ? "Comments" : "Versions");
    drawer.querySelector("h2").textContent = kind === "comments" ? "Comments" : "Versions";
    drawer.hidden = false;
    if (kind === "comments") renderComments();
    else {
      renderHistory();
      if (live()) wsSend({ t: "version.list" });
    }
  }
  function closeDrawer() {
    if (drawer) drawer.hidden = true;
    drawerKind = null;
  }

  // ───────────────────────── Share dialog ─────────────────────────
  var shareBody = null;
  function openShare() {
    shareBody = openModal("Invite people to edit", "iasc-share");
    shareBody.innerHTML = '<p class="iasc-muted">Checking for the Article Studio server\u2026</p>';
    detectServer().then(function () { renderShare(); });
  }
  function inviteUrl(token) {
    var origin = location.origin;
    if (/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname) && server.hosts && server.hosts[0]) {
      origin = location.protocol + "//" + server.hosts[0] + (location.port ? ":" + location.port : "");
    }
    return origin + "/?project=" + encodeURIComponent(S.projectId || pendingJoin.project) + "&room=" + encodeURIComponent(token);
  }
  function identityFields() {
    var u = me();
    return '<div class="iasc-field"><label for="iasc-name">Your name</label><input id="iasc-name" maxlength="40" autocomplete="nickname" value="' + esc(u.name) + '" placeholder="e.g. Ana"></div>' +
      '<div class="iasc-field"><span class="iasc-label" id="iasc-col-l">Your colour</span><div class="iasc-swatches" role="radiogroup" aria-labelledby="iasc-col-l">' +
      COLORS.map(function (c) {
        return '<button type="button" role="radio" class="iasc-swatch" data-col="' + c + '" style="--iasc-c:' + c + '" aria-checked="' + (c.toLowerCase() === String(u.color).toLowerCase()) + '" aria-label="Colour ' + c + '"></button>';
      }).join("") + "</div></div>";
  }
  function wireIdentity(root) {
    root.querySelectorAll(".iasc-swatch").forEach(function (b) {
      b.addEventListener("click", function () {
        root.querySelectorAll(".iasc-swatch").forEach(function (x) { x.setAttribute("aria-checked", "false"); });
        b.setAttribute("aria-checked", "true");
        saveMe({ color: b.getAttribute("data-col") });
      });
    });
    var n = root.querySelector("#iasc-name");
    if (n) n.addEventListener("change", function () { saveMe({ name: n.value.trim().slice(0, 40) }); });
  }
  function readIdentity(root) {
    var n = root.querySelector("#iasc-name");
    var name = n ? n.value.trim().slice(0, 40) : "";
    if (!name) { if (n) { n.focus(); n.setAttribute("aria-invalid", "true"); } toast("Please enter your name so others know who is editing.", { kind: "warning" }); return null; }
    return saveMe({ name: name });
  }
  var pendingJoin = { project: null, token: null };
  // Accounts (ias-auth.js): show the account role next to the role in this article.
  function renderShare() {
    renderShareInner();
    var A = IAS.auth;
    if (!shareBody || !shareBody.isConnected || !A || !A.user || !server.ok) return;
    var here = live() && S.role ? ROLE_LABEL[S.role] : null;
    var p = el("div", "iasc-note iau-share-account");
    p.innerHTML = "Your account role: " + A.badge(A.user.role) + (here ? " \u00b7 in this article you are <b>" + esc(here) + "</b>" : "") +
      '. <span class="iasc-muted">An invite link can give people less than their account role, never more.</span> <button type="button" class="iau-link" data-iau-roles>Who can do what?</button>';
    p.querySelector("[data-iau-roles]").addEventListener("click", function () { A.showRoles(); });
    shareBody.insertBefore(p, shareBody.firstChild);
  }
  function renderShareInner() {
    if (!shareBody || !shareBody.isConnected) return;
    var b = shareBody;
    if (!server.ok) {
      b.innerHTML = '<p class="iasc-lead">' + esc(SERVER_MSG) + "</p>" +
        '<p class="iasc-muted">Live editing, comments and versions are kept by the studio on your office computer. Everything else keeps working here on its own.</p>' +
        '<p class="iasc-muted" style="font-size:12px">Details: ask whoever set up the studio to start its server, or use the desktop app.</p>'; // QA 2026-11-28 (A7): no "npm start" 
      return;
    }
    if (!live() && pendingJoin.token) {
      b.innerHTML = '<p class="iasc-lead">You were invited to edit an article together.</p>' + identityFields() +
        '<div class="iasc-actions"><button type="button" class="iasc-primary" data-a="join">Join live session</button></div>';
      wireIdentity(b);
      b.querySelector('[data-a="join"]').addEventListener("click", function () {
        if (!readIdentity(b)) return;
        var pj = pendingJoin;
        start(pj.project, pj.token).then(function () { closeModal(); }).catch(function (e) { toast("Could not join: " + e.message, { kind: "error" }); });
      });
      return;
    }
    if (!live()) {
      var pid = IAS.project && IAS.project.id;
      var dirty = IAS.project && IAS.project.isDirty && IAS.project.isDirty();
      b.innerHTML = '<p class="iasc-lead">Edit this article together, live: everyone sees each other\u2019s cursors, cameras and changes, can comment on frames and save versions.</p>' +
        identityFields() +
        (!pid ? '<p class="iasc-note">Save the project to the server first, so there is something to share.</p>' : dirty ? '<p class="iasc-note">Unsaved changes are saved to the server before the session starts.</p>' : "") +
        '<div class="iasc-actions">' + (!pid ? '<button type="button" class="iasc-primary" data-a="save">Save to server\u2026</button>' : '<button type="button" class="iasc-primary" data-a="start">Start live session</button>') + "</div>" +
        '<details class="iasc-details"><summary>Roles</summary><ul>' + ["owner", "writer", "3d-editor", "reviewer"].map(function (r) { return "<li><b>" + ROLE_LABEL[r] + "</b> \u2014 " + esc(ROLE_DESC[r]) + "</li>"; }).join("") + "</ul></details>";
      wireIdentity(b);
      var sv = b.querySelector('[data-a="save"]');
      if (sv) sv.addEventListener("click", function () {
        if (!readIdentity(b)) return;
        Promise.resolve(IAS.project && IAS.project.save && IAS.project.save()).then(function () { renderShare(); });
      });
      var st = b.querySelector('[data-a="start"]');
      if (st) st.addEventListener("click", function () {
        if (!readIdentity(b)) return;
        st.disabled = true;
        startAsOwner().then(function () { renderShare(); }).catch(function (e) {
          st.disabled = false;
          var p = el("p", "iasc-error", e.message);
          b.appendChild(p);
        });
      });
      return;
    }
    // live
    var html = '<p class="iasc-lead">Live session for <b>' + esc(S.projectName) + "</b>. You are <b>" + esc(ROLE_LABEL[S.role]) + "</b>.</p>";
    if (S.role === "owner") {
      html += '<h3>Invite links</h3><p class="iasc-muted">Anyone with a link joins with that role. You can change roles later.</p>';
      ["writer", "3d-editor", "reviewer"].forEach(function (r) {
        var url = S.invites && S.invites[r] ? inviteUrl(S.invites[r]) : "";
        html += '<div class="iasc-link"><span class="iasc-role-tag" data-role="' + r + '">' + ROLE_LABEL[r] + '</span><input readonly aria-label="' + ROLE_LABEL[r] + ' invite link" value="' + esc(url) + '"><button type="button" class="iasc-btn" data-copy="' + r + '">Copy</button></div>';
      });
      html += '<div class="iasc-actions iasc-actions--left"><button type="button" class="iasc-btn" data-a="reset" title="Old invite links stop working; people already in the session are disconnected">Reset links</button></div>';
      html += "<h3>People</h3>";
      var members = S.members || [];
      html += members.length ? '<ul class="iasc-people">' + members.map(function (m) {
        var sel = m.role === "owner" ? '<span class="iasc-role-tag" data-role="owner">Owner</span>' :
          '<select data-pub="' + esc(m.pub) + '" aria-label="Role for ' + esc(m.name) + '">' + ["writer", "3d-editor", "reviewer"].map(function (r) {
            return '<option value="' + r + '"' + (m.role === r ? " selected" : "") + ">" + ROLE_LABEL[r] + "</option>";
          }).join("") + (m.role ? "" : '<option value="" selected>From their link</option>') + "</select>";
        return '<li><span class="iasc-dot' + (m.online ? " is-on" : "") + '" style="--iasc-c:' + esc(m.color || "#999") + '"></span><span class="iasc-pname">' + esc(m.name) + "</span>" + sel + "</li>";
      }).join("") + "</ul>" : '<p class="iasc-muted">Nobody else has joined yet.</p>';
    } else {
      html += '<p class="iasc-muted">' + esc(ROLE_DESC[S.role]) + "</p>" +
        '<div class="iasc-link"><span class="iasc-role-tag" data-role="' + esc(S.role) + '">Your link</span><input readonly aria-label="Your invite link" value="' + esc(inviteUrl(S.token)) + '"><button type="button" class="iasc-btn" data-copy="me">Copy</button></div>' +
        '<p class="iasc-muted">Sharing your link gives the same role. Ask the owner for other roles.</p>';
    }
    html += '<p class="iasc-muted iasc-small">Text fields use soft locks (\u201cX is editing\u201d) instead of merging letters: ' + esc(LOCK_HELP) + "</p>";
    html += '<div class="iasc-actions"><button type="button" class="iasc-btn" data-a="leave">Leave session</button><button type="button" class="iasc-primary" data-a="done">Done</button></div>';
    b.innerHTML = html;
    b.querySelectorAll("[data-copy]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var inp = btn.parentNode.querySelector("input");
        var done = function () { btn.textContent = "Copied"; setTimeout(function () { btn.textContent = "Copy"; }, 1500); };
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(inp.value).then(done, function () { inp.select(); });
        else { inp.select(); try { document.execCommand("copy"); done(); } catch (e) {} }
      });
    });
    b.querySelectorAll("select[data-pub]").forEach(function (s) {
      s.addEventListener("change", function () { if (s.value) wsSend({ t: "role.set", pub: s.getAttribute("data-pub"), role: s.value }); });
    });
    var rs = b.querySelector('[data-a="reset"]');
    if (rs) rs.addEventListener("click", function () {
      postShare({ resetLinks: true }).then(function (j) { S.invites = j.invites; renderShare(); toast("New invite links created; the old ones stopped working.", { timeout: 4000 }); })
        .catch(function (e) { toast(e.message, { kind: "error" }); });
    });
    b.querySelector('[data-a="leave"]').addEventListener("click", function () { leave(); closeModal(); });
    b.querySelector('[data-a="done"]').addEventListener("click", closeModal);
  }
  function postShare(extra) {
    var pid = IAS.project && IAS.project.id;
    return fetch("/api/collab/share", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(Object.assign({ projectId: Number(S.projectId || pid), userId: me().id, ownerToken: lsGet("ias.collab.owner." + (S.projectId || pid)) || null }, extra || {})),
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (!r.ok) throw new Error(j.error || "Could not start the session (" + r.status + ")");
        return j;
      });
    });
  }
  function startAsOwner() {
    var pid = IAS.project && IAS.project.id;
    var dirty = IAS.project && IAS.project.isDirty && IAS.project.isDirty();
    return Promise.resolve(dirty ? IAS.project.save() : true).then(function (ok) {
      if (ok === false) throw new Error("Save the project first.");
      return postShare();
    }).then(function (j) {
      lsSet("ias.collab.owner." + pid, j.ownerToken);
      S.invites = j.invites;
      return start(pid, j.ownerToken);
    });
  }

  // ───────────────────────── comments ─────────────────────────
  function roots() {
    return Object.keys(S.comments).map(function (k) { return S.comments[k]; }).filter(function (c) { return !c.parent; })
      .sort(function (a, b) { return (a.frame - b.frame) || (a.id - b.id); });
  }
  function replies(id) {
    return Object.keys(S.comments).map(function (k) { return S.comments[k]; }).filter(function (c) { return c.parent === id; })
      .sort(function (a, b) { return a.id - b.id; });
  }
  function onComment(m) {
    var isNew = !S.comments[m.c.id];
    S.comments[m.c.id] = m.c;
    renderComments();
    renderBar();
    renderTimelineLayer();
    var my = me().name;
    if (isNew && S.you && m.by !== S.you.sid && my && (m.c.mentions || []).indexOf(my) >= 0) {
      toast(m.c.author + " mentioned you: \u201c" + m.c.text.slice(0, 80) + "\u201d", {
        timeout: 9000,
        action: { label: "Open", onClick: function () { openComments(m.c.parent || m.c.id); } },
      });
    }
  }
  function richText(c) {
    var html = esc(c.text);
    (c.mentions || []).forEach(function (n) {
      [n, n.split(" ")[0], n.replace(/\s+/g, "")].forEach(function (v) {
        if (!v) return;
        var re = new RegExp("@" + esc(v).replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(?![\\w])", "gi");
        html = html.replace(re, function (x) { return '<span class="iasc-mention">' + x + "</span>"; });
      });
    });
    return html.replace(/\n/g, "<br>");
  }
  function entName(uid) {
    var r = S.local && S.local["ent:" + uid];
    if (!r) return "object";
    return r.name || (r.type === "primitive" ? r.kind || "shape" : (r.type || "object") + " " + String(r.src || "").split("/").pop().slice(0, 20));
  }
  function pathName(rec) {
    var rc = recorder();
    var r = rc && rc.allRecordings && rc.allRecordings[rec];
    return r ? r.name || "Camera path " + (rec + 1) : "";
  }
  var commentFilter = "open";
  var focusComment = null;
  function openComments(id) {
    focusComment = id || null;
    openDrawer("comments");
  }
  function renderComments() {
    if (!drawer || drawerKind !== "comments" || drawer.hidden) return;
    var body = drawer.querySelector(".iasc-drawer-body");
    if (!live()) {
      body.innerHTML = '<p class="iasc-muted">Comments are part of a live session. Use <b>Invite</b> to start one.</p>';
      return;
    }
    var st = IAS.sync && IAS.sync.state;
    var frame = st ? Math.round(st.frame) + 1 : (IAS.timeline && IAS.timeline.frame) || 1;
    var rec = currentRec();
    var sel = selectedEls()[0];
    var selUid = sel && sel.getAttribute("data-ias-uid");
    var keep = body.querySelector(".iasc-compose textarea");
    var draft = keep ? keep.value : "";
    var list = roots().filter(function (c) { return commentFilter === "all" || (commentFilter === "open" ? !c.resolved : c.resolved); });
    var html =
      '<form class="iasc-compose">' +
      '<div class="iasc-compose-at">At <button type="button" class="iasc-chip" data-a="here">frame ' + frame + "</button>" + (rec >= 0 && pathName(rec) ? ' <span class="iasc-muted">' + esc(pathName(rec)) + "</span>" : "") + "</div>" +
      (selUid ? '<label class="iasc-check"><input type="checkbox" name="pin" checked> Pin to selected object <b>' + esc(entName(selUid)) + "</b></label>" : "") +
      '<textarea name="text" rows="3" maxlength="4000" placeholder="Add a comment\u2026 e.g. \u201ctighten this shot\u201d. Use @name to mention someone." aria-label="New comment"></textarea>' +
      '<div class="iasc-actions iasc-actions--left"><button type="submit" class="iasc-primary">Comment</button><span class="iasc-muted iasc-small">' + (navigator.platform && /Mac/.test(navigator.platform) ? "\u2318" : "Ctrl+") + "Enter</span></div>" +
      "</form>" +
      '<div class="iasc-filter" role="tablist" aria-label="Filter comments">' +
      ["open", "resolved", "all"].map(function (f) { return '<button type="button" role="tab" aria-selected="' + (commentFilter === f) + '" data-f="' + f + '">' + f.charAt(0).toUpperCase() + f.slice(1) + "</button>"; }).join("") +
      "</div>" +
      (list.length ? "" : '<p class="iasc-muted">' + (commentFilter === "open" ? "No open comments. Select a frame (and an object) and add one." : "Nothing here.") + "</p>") +
      list.map(threadHtml).join("");
    body.innerHTML = html;
    var ta = body.querySelector(".iasc-compose textarea");
    ta.value = draft;
    var form = body.querySelector(".iasc-compose");
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var text = ta.value.trim();
      if (!text) return ta.focus();
      var pin = form.querySelector('[name="pin"]');
      wsSend({ t: "comment.add", c: { text: text, frame: frame, rec: rec, uid: pin && pin.checked ? selUid : null } });
      ta.value = "";
    });
    ta.addEventListener("keydown", function (e) { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); form.requestSubmit ? form.requestSubmit() : form.dispatchEvent(new Event("submit")); } });
    body.querySelector('[data-a="here"]').addEventListener("click", function () { renderComments(); });
    body.querySelectorAll(".iasc-filter [data-f]").forEach(function (b) {
      b.addEventListener("click", function () { commentFilter = b.getAttribute("data-f"); renderComments(); });
    });
    body.querySelectorAll(".iasc-thread").forEach(function (t) { wireThread(t); });
    if (focusComment) {
      var f = body.querySelector('.iasc-thread[data-id="' + focusComment + '"]');
      if (!f && S.comments[focusComment] && S.comments[focusComment].resolved && commentFilter === "open") { commentFilter = "all"; return renderComments(); }
      if (f) { f.scrollIntoView({ block: "nearest" }); f.classList.add("is-focus"); setTimeout(function () { f.classList.remove("is-focus"); }, 1600); }
      focusComment = null;
    }
  }
  function threadHtml(c) {
    var mine = S.you && c.authorPub === S.you.pub;
    var mayEdit = mine || S.role === "owner";
    var rs = replies(c.id);
    return '<article class="iasc-thread' + (c.resolved ? " is-resolved" : "") + '" data-id="' + c.id + '">' +
      commentHtml(c, mayEdit, true) +
      rs.map(function (r) { return commentHtml(r, (S.you && r.authorPub === S.you.pub) || S.role === "owner", false); }).join("") +
      '<div class="iasc-thread-actions">' +
      '<button type="button" class="iasc-link-btn" data-a="reply">Reply</button>' +
      '<button type="button" class="iasc-link-btn" data-a="resolve">' + (c.resolved ? "Reopen" : "Resolve") + "</button>" +
      "</div>" +
      '<form class="iasc-reply" hidden><textarea rows="2" maxlength="4000" aria-label="Reply" placeholder="Reply\u2026"></textarea><div class="iasc-actions iasc-actions--left"><button type="submit" class="iasc-primary">Reply</button><button type="button" class="iasc-btn" data-a="cancel">Cancel</button></div></form>' +
      "</article>";
  }
  function commentHtml(c, mayEdit, root) {
    return '<div class="iasc-comment' + (root ? "" : " is-reply") + '" data-cid="' + c.id + '">' +
      '<div class="iasc-comment-head"><span class="iasc-dot is-on" style="--iasc-c:' + esc(c.color || "#999") + '"></span><b>' + esc(c.author) + '</b><time title="' + esc(new Date(c.created).toLocaleString()) + '">' + esc(fmtTime(c.created)) + "</time>" +
      (mayEdit ? '<button type="button" class="iasc-link-btn iasc-del" data-del="' + c.id + '" aria-label="Delete comment">Delete</button>' : "") + "</div>" +
      (root ? '<div class="iasc-chips"><button type="button" class="iasc-chip" data-a="jump">Frame ' + c.frame + "</button>" + (c.uid ? '<button type="button" class="iasc-chip iasc-chip--obj" data-a="obj">' + esc(entName(c.uid)) + "</button>" : "") + "</div>" : "") +
      '<div class="iasc-text">' + richText(c) + "</div></div>";
  }
  function wireThread(t) {
    var id = Number(t.getAttribute("data-id"));
    var c = S.comments[id];
    var form = t.querySelector(".iasc-reply");
    t.querySelector('[data-a="reply"]').addEventListener("click", function () { form.hidden = false; form.querySelector("textarea").focus(); });
    form.querySelector('[data-a="cancel"]').addEventListener("click", function () { form.hidden = true; });
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var v = form.querySelector("textarea").value.trim();
      if (!v) return;
      wsSend({ t: "comment.add", c: { parent: id, text: v } });
    });
    t.querySelector('[data-a="resolve"]').addEventListener("click", function () { wsSend({ t: "comment.resolve", id: id, resolved: !c.resolved }); });
    var j = t.querySelector('[data-a="jump"]');
    if (j) j.addEventListener("click", function () { jumpTo(c); });
    var o = t.querySelector('[data-a="obj"]');
    if (o) o.addEventListener("click", function () { jumpTo(c); selectUid(c.uid); });
    t.querySelectorAll("[data-del]").forEach(function (b) {
      b.addEventListener("click", function () { wsSend({ t: "comment.delete", id: Number(b.getAttribute("data-del")) }); });
    });
  }
  function selectUid(uid) {
    var x = uidEl(uid);
    var ed = window.__activeEditor;
    if (!x) return toast("That object is no longer in the scene.", { kind: "warning" });
    try { if (ed && ed.select && x.object3D) ed.select(x.object3D); } catch (e) {}
  }
  // jump the editor (and the reader preview, which follows IAS.sync) to a frame
  function jumpTo(c) {
    var frame = Math.max(1, Math.round(c.frame || 1));
    var a = animator();
    if (c.rec != null && c.rec >= 0 && a && a.currentRecordingIndex !== c.rec && typeof a.loadRecording === "function") {
      try {
        a.loadRecording(c.rec);
        var sel = document.getElementById("recording-select-scroll");
        if (sel) sel.value = String(c.rec);
      } catch (e) {}
      try { IAS.timeline && IAS.timeline.refresh && IAS.timeline.refresh(); } catch (e) {}
    }
    try {
      if (IAS.timeline && IAS.timeline.total) IAS.timeline.seek(frame);
      else if (IAS.sync) IAS.sync.set(frame - 1, "collab", { rec: c.rec });
    } catch (e) {}
    if (c.uid) selectUid(c.uid);
  }

  // ───────────────────────── versions ─────────────────────────
  var compareSel = [];
  function renderHistory() {
    if (!drawer || drawerKind !== "history" || drawer.hidden) return;
    var body = drawer.querySelector(".iasc-drawer-body");
    if (!live()) {
      body.innerHTML = '<p class="iasc-muted">Versions are part of a live session. Use <b>Invite</b> to start one.</p>';
      return;
    }
    var need = S.versions.filter(function (v) { return v.thumb && !S.thumbs[v.id]; }).slice(0, 20).map(function (v) { return v.id; });
    if (need.length) {
      need.forEach(function (id) { S.thumbs[id] = S.thumbs[id] || ""; });
      wsSend({ t: "version.thumbs", ids: need });
    }
    var kinds = { manual: "Saved", auto: "Auto", join: "On join", restore: "Before restore" };
    body.innerHTML =
      (canEdit() ? '<form class="iasc-compose iasc-save-version"><label for="iasc-vname">Save version</label><div class="iasc-row"><input id="iasc-vname" maxlength="80" placeholder="e.g. Draft for review"><button type="submit" class="iasc-primary">Save</button></div></form>' : '<p class="iasc-muted">Reviewers can browse, preview and compare versions.</p>') +
      '<p class="iasc-muted iasc-small">Automatic versions are kept every 10 minutes of editing and when someone joins for the first time. Pick two to compare' + (compareSel.length ? " (" + compareSel.length + "/2)" : "") + ".</p>" +
      '<ol class="iasc-versions">' + S.versions.map(function (v) {
        var th = S.thumbs[v.id];
        return '<li class="iasc-version' + (compareSel.indexOf(v.id) >= 0 ? " is-picked" : "") + '" data-id="' + v.id + '">' +
          '<div class="iasc-thumb">' + (th ? '<img alt="" src="' + esc(th) + '">' : "") + "</div>" +
          '<div class="iasc-vmeta"><b>' + esc(v.name) + '</b><span class="iasc-tag">' + esc(kinds[v.kind] || v.kind) + "</span>" +
          '<span class="iasc-muted iasc-small">' + esc(v.author || "") + " \u00b7 " + esc(fmtTime(v.created)) + "</span>" +
          '<div class="iasc-vactions"><button type="button" class="iasc-link-btn" data-a="preview">Preview</button>' +
          '<button type="button" class="iasc-link-btn" data-a="diff">Compare with now</button>' +
          '<label class="iasc-check iasc-small"><input type="checkbox" data-a="pick"' + (compareSel.indexOf(v.id) >= 0 ? " checked" : "") + "> pick</label>" +
          (canEdit() ? '<button type="button" class="iasc-link-btn" data-a="restore">Restore</button>' : "") +
          "</div></div></li>";
      }).join("") + "</ol>" +
      (compareSel.length === 2 ? '<div class="iasc-actions"><button type="button" class="iasc-primary" data-a="compare2">Compare the two picked versions</button></div>' : "");
    var sf = body.querySelector(".iasc-save-version");
    if (sf) sf.addEventListener("submit", function (e) {
      e.preventDefault();
      var inp = sf.querySelector("input");
      saveVersion(inp.value.trim() || "Version " + new Date().toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }));
      inp.value = "";
    });
    body.querySelectorAll(".iasc-version").forEach(function (li) {
      var id = Number(li.getAttribute("data-id"));
      var v = S.versions.find(function (x) { return x.id === id; });
      li.querySelector('[data-a="preview"]').addEventListener("click", function () { wsSend({ t: "version.get", id: id }); });
      li.querySelector('[data-a="diff"]').addEventListener("click", function () { requestDiff(id, "current"); });
      li.querySelector('[data-a="pick"]').addEventListener("change", function (e) {
        compareSel = compareSel.filter(function (x) { return x !== id; });
        if (e.target.checked) compareSel.push(id);
        if (compareSel.length > 2) compareSel.shift();
        renderHistory();
      });
      var r = li.querySelector('[data-a="restore"]');
      if (r) r.addEventListener("click", function () { restoreVersion(v); });
    });
    var c2 = body.querySelector('[data-a="compare2"]');
    if (c2) c2.addEventListener("click", function () {
      var a = compareSel.slice().sort(function (x, y) { return x - y; });
      requestDiff(a[0], a[1]);
    });
  }
  function saveVersion(name) {
    wsSend({ t: "version.save", name: name, thumb: captureThumb() });
  }
  function restoreVersion(v) {
    if (!v) return;
    flushLocal();
    wsSend({ t: "version.restore", id: v.id });
    if (S.previewing) exitPreview(true);
    toast("Restoring \u201c" + v.name + "\u201d as a new change (Undo takes it back; the state before was saved as a version).", { timeout: 5000 });
  }
  function flushLocal() {
    try { IAS.history && IAS.history.flush && IAS.history.flush(); } catch (e) {}
    localDiff();
  }
  var diffWant = null;
  function requestDiff(a, b) {
    diffWant = { a: a, b: b, liveThumb: b === "current" ? captureThumb() : null };
    wsSend({ t: "version.diff", a: a, b: b });
    var need = [a, b].filter(function (id) { return id !== "current" && !S.thumbs[id]; });
    if (need.length) wsSend({ t: "version.thumbs", ids: need });
  }
  function vname(id) {
    if (id === "current") return "Now";
    var v = S.versions.find(function (x) { return x.id === id; });
    return v ? v.name + " \u00b7 " + fmtTime(v.created) : "Version " + id;
  }
  function fmtVec(a, unit) {
    return a.map(function (n) { return (n > 0 && unit !== "\u00d7" ? "+" : "") + (Math.round(n * 100) / 100); }).join(", ") + (unit || "");
  }
  function onDiff(m) {
    var want = diffWant || {};
    var body = openModal("Compare versions", "iasc-diff");
    var th = function (id) {
      var src = id === "current" ? want.liveThumb : S.thumbs[id];
      return '<figure><div class="iasc-thumb iasc-thumb--big">' + (src ? '<img alt="Snapshot of ' + esc(vname(id)) + '" src="' + esc(src) + '">' : '<span class="iasc-muted">no picture</span>') + "</div><figcaption>" + esc(vname(id)) + "</figcaption></figure>";
    };
    var d = m.diff;
    var html = '<div class="iasc-sbs">' + th(m.a) + '<span class="iasc-arrow" aria-hidden="true">\u2192</span>' + th(m.b) + "</div>" +
      '<p class="iasc-counts"><span class="iasc-k-added">' + d.counts.added + ' added</span> \u00b7 <span class="iasc-k-removed">' + d.counts.removed + ' removed</span> \u00b7 <span class="iasc-k-changed">' + d.counts.changed + " changed</span></p>";
    d.groups.forEach(function (g) {
      html += '<section class="iasc-dgroup"><h3>' + esc(g.name) + "</h3>";
      if (!g.items.length) html += '<p class="iasc-muted iasc-small">No changes.</p>';
      else html += "<ul>" + g.items.map(function (it) {
        var extra = "";
        if (it.tf) {
          var parts = [];
          if (it.tf.move) parts.push("moved " + fmtVec(it.tf.move));
          if (it.tf.rotate) parts.push("rotated " + fmtVec(it.tf.rotate, "\u00b0"));
          if (it.tf.scale) parts.push("scaled " + fmtVec(it.tf.scale, "\u00d7"));
          extra += '<span class="iasc-tf">' + esc(parts.join(" \u00b7 ")) + "</span>";
        }
        if (it.detail) extra += '<span class="iasc-muted">' + esc(it.detail) + "</span>";
        if (it.fields && it.fields.length) extra += '<span class="iasc-muted iasc-small">' + esc(it.fields.join(", ")) + "</span>";
        if (it.text) extra += '<p class="iasc-textdiff">' + it.text.map(function (s) {
          return s.o === "+" ? "<ins>" + esc(s.t) + "</ins>" : s.o === "-" ? "<del>" + esc(s.t) + "</del>" : "<span>" + esc(s.t) + "</span>";
        }).join(" ") + "</p>";
        return '<li class="iasc-k-' + it.kind + '"><span class="iasc-kind">' + esc(it.kind) + "</span> <b>" + esc(it.label) + "</b> " + extra + "</li>";
      }).join("") + "</ul>";
      html += "</section>";
    });
    body.innerHTML = html;
  }
  // read-only preview of an old version
  function onVersion(m) {
    if (S.previewing) exitPreview(true);
    flushLocal();
    S.previewing = { id: m.id, meta: m.meta };
    document.body.classList.add("iasc-previewing");
    applyFull(m.state);
    var banner = el("div", "iasc-ui iasc-preview-banner");
    banner.setAttribute("role", "status");
    banner.innerHTML = "<span>Previewing <b>" + esc(m.meta ? m.meta.name : "version") + "</b> (read-only)" + (m.meta ? " \u00b7 " + esc(fmtTime(m.meta.created)) : "") + "</span>" +
      (canEdit() ? '<button type="button" class="iasc-btn" data-a="restore">Restore this version</button>' : "") +
      '<button type="button" class="iasc-primary" data-a="back">Back to live</button>';
    document.body.appendChild(banner);
    S.previewing.banner = banner;
    banner.querySelector('[data-a="back"]').addEventListener("click", function () { exitPreview(); });
    var r = banner.querySelector('[data-a="restore"]');
    if (r) r.addEventListener("click", function () { restoreVersion(m.meta); });
  }
  function exitPreview(quiet) {
    var p = S.previewing;
    if (!p) return;
    S.previewing = null;
    if (p.banner) p.banner.remove();
    document.body.classList.remove("iasc-previewing");
    if (live() && S.local) applyFull(S.local);
    if (!quiet) toast("Back to the live version", { timeout: 1500 });
  }

  // small JPEG of the current view
  function captureThumb() {
    var s = sceneEl();
    if (!s || !s.renderer || !s.camera) return null;
    var hidden = [];
    try {
      Object.keys(visuals).forEach(function (k) {
        var v = visuals[k];
        [v.group].concat(v.boxes || []).forEach(function (o) { if (o && o.visible) { o.visible = false; hidden.push(o); } });
      });
      s.renderer.render(s.object3D, s.camera); // draw now so the buffer is not cleared yet
      var src = s.renderer.domElement;
      var w = 320, h = Math.max(1, Math.round((w * src.height) / Math.max(1, src.width)));
      var c = document.createElement("canvas");
      c.width = w; c.height = h;
      c.getContext("2d").drawImage(src, 0, 0, w, h);
      var url = c.toDataURL("image/jpeg", 0.7);
      return url.length < 380000 ? url : c.toDataURL("image/jpeg", 0.4);
    } catch (e) {
      return null;
    } finally {
      hidden.forEach(function (o) { o.visible = true; });
    }
  }

  // ───────────────────────── wiring ─────────────────────────
  function flashChanges(ops) {
    // brief tint on rows that a collaborator just changed
    ops.forEach(function (op) {
      if (op.k.indexOf("slide:") === 0) {
        var row = slideRow(op.k.slice(6));
        if (row) { row.classList.remove("iasc-flash"); void row.offsetWidth; row.classList.add("iasc-flash"); }
      }
    });
  }
  function wrapProjectActions() {
    if (!IAS.project || IAS.project.__iascWrapped) return !!IAS.project;
    ["newScene", "closeScene"].forEach(function (k) {
      var f = IAS.project[k];
      if (typeof f !== "function") return;
      IAS.project[k] = function () {
        if (live()) leave();
        return f.apply(this, arguments);
      };
    });
    IAS.project.__iascWrapped = true;
    return true;
  }
  window.addEventListener("ias:project-loaded", function (e) {
    var d = e.detail || {};
    if (live() && d.source !== "collab" && Number(d.id) !== S.projectId) leave();
  });

  function boot() {
    // stylesheet next to this script
    if (!document.querySelector('link[href*="ias-collab.css"]')) {
      var me_ = document.currentScript || document.querySelector('script[src*="ias-collab.js"]');
      var href = (me_ && me_.src ? me_.src.replace(/ias-collab\.js(\?.*)?$/, "ias-collab.css") : "ias-collab.css");
      var l = document.createElement("link");
      l.rel = "stylesheet";
      l.href = href;
      document.head.appendChild(l);
    }
    patchSceneManager();
    mountBar();
    renderBar();
    var tries = 0;
    var t = setInterval(function () {
      var a = mountBar();
      var b = wrapProjectActions();
      patchSceneManager();
      if ((a && b) || ++tries > 40) clearInterval(t);
    }, 500);

    if (IAS.history && IAS.history.on) IAS.history.on("change", function () {
      if (live()) { scheduleLocalDiff(40); renderUndo(); }
    });
    else window.addEventListener("ias:history", function () { if (live()) scheduleLocalDiff(40); });
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("pointermove", onPointerMove, true);
    document.addEventListener("pointerup", onPointerUp, true);
    if (IAS.sync && IAS.sync.on) IAS.sync.on(function () { if (live()) { renderTimelineLayer(); if (drawerKind === "comments") updateComposeFrame(); } });
    setInterval(function () {
      if (!live()) return;
      presenceTick();
      tickBoxes();
    }, 200);
    setInterval(function () {
      if (!live()) return;
      renderTextPresence();
      renderTimelineLayer();
      renderBar();
    }, 1500);
    document.addEventListener("visibilitychange", presenceTick);
    // soft lock: warn when starting to edit text someone else is editing
    var lockWarned = {};
    document.addEventListener("focusin", function (e) {
      if (!live() || !e.target.closest) return;
      var row = e.target.closest(".text-input-row");
      var k = row && row.getAttribute("data-ias-uid") ? "slide:" + row.getAttribute("data-ias-uid") : null;
      if (!k) return;
      Object.keys(S.presence).forEach(function (sid) {
        var p = S.presence[sid], u = S.users[sid];
        if (!u || !p || !p.edit || p.edit.k !== k || (S.you && sid === S.you.sid)) return;
        if (lockWarned[k] && Date.now() - lockWarned[k] < 20000) return;
        lockWarned[k] = Date.now();
        toast(u.name + " is editing this camera stop. " + LOCK_HELP, { kind: "warning", timeout: 7000 });
      });
    });

    // invite link: /?project=<id>&room=<token>
    var q = new URLSearchParams(location.search);
    if (q.get("project") && q.get("room")) {
      pendingJoin = { project: Number(q.get("project")), token: q.get("room") };
      var waitReady = function (n) {
        if (!(sm() && IAS.history && IAS.history.serialize && sceneEl() && sceneEl().hasLoaded) && n < 60) return setTimeout(function () { waitReady(n + 1); }, 500);
        detectServer().then(function (ok) {
          if (!ok) return openShare();
          if (me().name) {
            start(pendingJoin.project, pendingJoin.token).catch(function (e) { toast("Could not join: " + e.message, { kind: "error" }); });
          } else {
            openShare();
          }
        });
      };
      setTimeout(function () { waitReady(0); }, 1800);
    }
  }
  function updateComposeFrame() {
    if (!drawer || drawer.hidden) return;
    var chip = drawer.querySelector('.iasc-compose [data-a="here"]');
    var st = IAS.sync && IAS.sync.state;
    if (chip && st) chip.textContent = "frame " + (Math.round(st.frame) + 1);
  }

  IAS.collab = {
    open: openShare,
    start: start,
    leave: function () { leave(); },
    openComments: openComments,
    openHistory: function () { openDrawer("history"); },
    get state() {
      return { status: S.status, role: S.role, projectId: S.projectId, users: Object.keys(S.users).length, pending: S.pending.length, seq: S.seq };
    },
    // test hooks (no network): render panels from given data
    _debug: {
      S: S,
      server: server,
      render: function () { renderBar(); renderComments(); renderHistory(); renderTimelineLayer(); renderShare(); },
      handle: handle,
      setModel: function (m) { M = m; },
    },
  };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
