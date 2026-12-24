/* ias-auth.js — log in, account menu and role hints (classic script, window.IAS).
 *
 * Load in <head> (after ias-lazy.js): it wraps fetch early so a "please log in"
 * answer from any /api call brings back the login screen.
 *
 *   IAS.auth.ready            Promise → state { mode, user, can, ... }
 *   IAS.auth.user / .role     current account (null without accounts)
 *   IAS.auth.can(action)      "createProject" | "publish" | "upload" | "voice" |
 *                             "editStory" | "editScene" | "comment" | "manageUsers"
 *   IAS.auth.showRoles()      the "What can I do?" window (role matrix)
 *   IAS.auth.changePassword()
 *   IAS.auth.logout()
 *   IAS.auth.MATRIX / ROLE_INFO   plain-language role descriptions (also used by admin.html)
 *
 * Without the studio server (static hosting, file://) or with IAS_AUTH=off
 * nothing is shown and everything stays allowed.
 */
(function () {
  "use strict";
  var W = window;
  var IAS = (W.IAS = W.IAS || {});
  if (IAS.auth) return;

  var ROLE_INFO = {
    admin: {
      label: "Admin",
      short: "Can do everything, and manages people and roles.",
      can: [
        "Everything an Editor can do, in every project",
        "Add people, change their role, switch accounts off",
        "Reset a forgotten password (Admin page)",
      ],
      cannot: [],
    },
    editor: {
      label: "Editor",
      short: "Makes and publishes stories: Scene, Camera, Story and Publish.",
      can: [
        "Create new projects (also from templates)",
        "Change everything in your own projects: Scene, Camera, Story, Publish",
        "Share your projects and choose who does what (Share button)",
        "Publish: ZIP, share link, embed code",
        "Make voice-overs (Visuals › More options › Audio & voice-over)",
        "Work on projects others share with you, as their invite link allows",
      ],
      cannot: ["Manage people (ask an admin)", "Delete or share other people's projects"],
    },
    "3d-editor": {
      label: "3D editor",
      short: "Works on the Scene and Camera of projects shared with them.",
      can: [
        "Scene: add and move 3D models, images, effects",
        "Camera: record and change camera paths, use the timeline",
        "Open projects that are shared with you",
        "Comment in live sessions",
      ],
      cannot: ["Change the words (Story)", "Create new projects", "Publish", "Make voice-overs"],
    },
    reviewer: {
      label: "Reviewer",
      short: "Looks at shared projects and leaves comments.",
      can: ["Open projects that are shared with you", "Preview the article as a reader", "Comment and @mention in live sessions"],
      cannot: ["Change or save anything", "Add files", "Publish"],
    },
  };
  // y = yes, n = no, text = partly
  var MATRIX = [
    ["Manage people and roles (Admin page)", "y", "n", "n", "n"],
    ["Create new projects", "y", "y", "n", "n"],
    ["Which projects you see", "All", "Own + shared", "Shared with you", "Shared with you"],
    ["01 Scene: models, images, effects", "y", "y", "y", "n"],
    ["02 Camera: camera paths, timeline", "y", "y", "y", "n"],
    ["03 Story: captions, sections, voice-over", "y", "y", "n", "n"],
    ["04 Publish: ZIP, share link, embed", "y", "y", "n", "n"],
    ["Share a project (invite links)", "y", "Own projects", "n", "n"],
    ["Delete a project", "y", "Own projects", "n", "n"],
    ["Comment in live sessions", "y", "y", "y", "y"],
  ];
  var ROLE_ORDER = ["admin", "editor", "3d-editor", "reviewer"];

  var S = { mode: "unknown", user: null, can: {}, setupNeeded: false };
  var resolveReady;
  var ready = new Promise(function (r) { resolveReady = r; });

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function toast(msg, opts) { if (IAS.toast) IAS.toast(msg, opts); }
  function on() { return S.mode === "accounts" || S.mode === "local"; }
  function initials(n) {
    var p = String(n || "?").trim().split(/\s+/);
    return ((p[0] || "?").charAt(0) + (p.length > 1 ? p[p.length - 1].charAt(0) : "")).toUpperCase();
  }
  function badge(role) {
    return '<span class="iau-badge" data-role="' + esc(role) + '">' + esc((ROLE_INFO[role] || {}).label || role) + "</span>";
  }
  function logoSvg(size) {
    return '<svg width="' + size + '" height="' + size + '" viewBox="0 0 64 64" aria-hidden="true" focusable="false"><rect x="2" y="2" width="20" height="20" fill="#C99A2E" opacity=".9"/><path d="M16 50 L34 6 L41 6 L59 50 M24.5 34 H50.5" fill="none" stroke="#D6452F" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/><path d="M6 58 L24 14 L31 14 L49 58 M14.5 42 H40.5" fill="none" stroke="#1B1A17" stroke-width="5.5" stroke-linejoin="miter" stroke-linecap="square"/></svg>';
  }
  function openHelp(id) {
    if (IAS.help && IAS.help.open) IAS.help.open(id);
    else W.open("/?help=" + encodeURIComponent(id), "_blank");
  }

  /* ───────── fetch wrapper: 401 → login, save notes ───────── */
  var origFetch = W.fetch;
  function apiPath(input) {
    var u = typeof input === "string" ? input : input && input.url;
    if (!u) return null;
    try {
      var x = new URL(u, location.href);
      if (x.origin !== location.origin) return null;
      return x.pathname.indexOf("/api/") === 0 ? x.pathname : null;
    } catch (e) { return null; }
  }
  if (origFetch) {
    W.fetch = function (input, init) {
      var p = origFetch.apply(this, arguments);
      var path = apiPath(input);
      if (!path || path.indexOf("/api/auth/") === 0) return p;
      var method = String((init && init.method) || (input && input.method) || "GET").toUpperCase();
      return p.then(function (res) {
        if (res.status === 401 && on()) {
          res.clone().json().then(function (j) {
            // Before the first account exists (or while a setup / change-password screen is up),
            // a 401 from another request must not swap that screen for "Log in".
            if (S.setupNeeded || (gate && gate.getAttribute("data-kind") !== "login")) return;
            if (j && j.code === "login") showGate("login","You were logged out. Please log in again; your work on screen is kept.");
          }).catch(function () {});
        } else if (res.ok && method === "PUT" && /^\/api\/project\//.test(path)) {
          res.clone().json().then(function (j) {
            if (j && j.note) toast(j.note + " (" + (ROLE_INFO[S.user && S.user.role] || {}).label + " role)", { kind: "warning", timeout: 7000 });
          }).catch(function () {});
        }
        return res;
      });
    };
  }
  function api(url, body, method) {
    return (origFetch || fetch).call(W, url, {
      method: method || (body ? "POST" : "GET"),
      headers: body ? { "Content-Type": "application/json" } : {},
      body: body ? JSON.stringify(body) : undefined,
      credentials: "same-origin",
      cache: "no-store",
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (j) {
        if (!res.ok) { var e = new Error(j.error || "Something went wrong (" + res.status + ")"); e.status = res.status; throw e; }
        return j;
      });
    });
  }

  /* ───────── login / first-run setup / forced password change ───────── */
  var gate = null;
  function closeGate() { if (gate) { gate.remove(); gate = null; } document.documentElement.style.overflow = ""; }
  function showGate(kind, note) {
    if (gate && gate.getAttribute("data-kind") === kind) return;
    closeGate();
    gate = document.createElement("div");
    gate.className = "iau-ui iau-gate";
    gate.setAttribute("data-kind", kind);
    gate.setAttribute("role", "dialog");
    gate.setAttribute("aria-modal", "true");
    gate.setAttribute("aria-labelledby", "iau-gate-title");
    var brand = '<div class="iau-brand">' + logoSvg(34) + "<b>Article <em>Studio</em></b></div>";
    var html;
    if (kind === "setup") {
      html = brand + '<h1 id="iau-gate-title">Welcome! Set up the studio</h1>' +
        '<p class="iau-lead">First, create the <b>admin</b> account. That is you: you will add colleagues and give them roles afterwards.</p>' +
        '<div class="iau-error" role="alert"></div>' +
        '<form novalidate>' +
        '<label class="iau-field"><span>Your name</span><input name="name" autocomplete="name" required maxlength="60"></label>' +
        '<label class="iau-field"><span>Email</span><input name="email" type="email" autocomplete="username" required></label>' +
        '<label class="iau-field"><span>Password</span><input name="password" type="password" autocomplete="new-password" required minlength="8"><small>At least 8 characters.</small></label>' +
        '<label class="iau-field"><span>Password again</span><input name="password2" type="password" autocomplete="new-password" required></label>' +
        '<button class="iau-btn iau-btn--primary iau-btn--wide" type="submit">Create admin account</button></form>' +
        '<p class="iau-foot">Projects already on this server will belong to you. <button type="button" class="iau-link" data-help="roles">What are roles?</button></p>';
    } else if (kind === "change") {
      html = brand + '<h1 id="iau-gate-title">Choose your own password</h1>' +
        '<p class="iau-lead">You logged in with a temporary password. Please pick a new one that only you know.</p>' +
        '<div class="iau-error" role="alert"></div>' +
        '<form novalidate>' +
        '<label class="iau-field"><span>Temporary password</span><input name="current" type="password" autocomplete="current-password" required></label>' +
        '<label class="iau-field"><span>New password</span><input name="password" type="password" autocomplete="new-password" required minlength="8"><small>At least 8 characters.</small></label>' +
        '<label class="iau-field"><span>New password again</span><input name="password2" type="password" autocomplete="new-password" required></label>' +
        '<button class="iau-btn iau-btn--primary iau-btn--wide" type="submit">Save my password</button></form>' +
        '<p class="iau-foot"><button type="button" class="iau-link" data-act="logout">Log out</button></p>';
    } else {
      html = brand + '<h1 id="iau-gate-title">Log in</h1>' +
        '<p class="iau-lead">' + esc(note || "Use the email and password your admin gave you.") + "</p>" +
        '<div class="iau-error" role="alert"></div>' +
        '<form novalidate>' +
        '<label class="iau-field"><span>Email</span><input name="email" type="email" autocomplete="username" required></label>' +
        '<label class="iau-field"><span>Password</span><input name="password" type="password" autocomplete="current-password" required></label>' +
        '<button class="iau-btn iau-btn--primary iau-btn--wide" type="submit">Log in</button></form>' +
        '<p class="iau-foot">Forgot your password? Ask your admin to reset it. <button type="button" class="iau-link" data-help="login">Help</button></p>';
    }
    gate.innerHTML = '<div class="iau-card">' + html + "</div>";
    (document.body || document.documentElement).appendChild(gate);
    document.documentElement.style.overflow = "hidden";
    var form = gate.querySelector("form");
    var err = gate.querySelector(".iau-error");
    var first = form.querySelector("input");
    setTimeout(function () { try { first.focus(); } catch (e) {} }, 30);
    gate.addEventListener("click", function (e) {
      var h = e.target.closest("[data-help]");
      if (h) openHelp(h.getAttribute("data-help"));
      if (e.target.closest('[data-act="logout"]')) logout();
    });
    function fail(msg) { err.textContent = msg; err.classList.add("is-on"); }
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      err.classList.remove("is-on");
      var f = form.elements;
      var btn = form.querySelector('button[type="submit"]');
      var call;
      if (kind === "setup") {
        if (!f.name.value.trim()) return fail("Please type your name.");
        if (!/^[^\s@]+@[^\s@]+$/.test(f.email.value.trim())) return fail("Please type a valid email address.");
        if (f.password.value.length < 8) return fail("The password needs at least 8 characters.");
        if (f.password.value !== f.password2.value) return fail("The two passwords are not the same.");
        call = api("/api/auth/setup", { name: f.name.value, email: f.email.value, password: f.password.value });
      } else if (kind === "change") {
        if (f.password.value.length < 8) return fail("The new password needs at least 8 characters.");
        if (f.password.value !== f.password2.value) return fail("The two new passwords are not the same.");
        call = api("/api/auth/password", { currentPassword: f.current.value, newPassword: f.password.value });
      } else {
        if (!f.email.value.trim() || !f.password.value) return fail("Please type your email and password.");
        call = api("/api/auth/login", { email: f.email.value, password: f.password.value });
      }
      btn.disabled = true;
      call.then(function () {
        var wasLoggedIn = !!S.user;
        if (kind === "change") {
          closeGate();
          if (S.user) S.user.mustChangePassword = false;
          toast("Your new password is saved.", { kind: "success" });
          return;
        }
        // First login on this page: reload so every part of the studio loads
        // with your account. After a time-out: keep the work on screen.
        if (!wasLoggedIn) return location.reload();
        return refresh().then(function () { closeGate(); toast("Logged in again.", { kind: "success", timeout: 2500 }); });
      }).catch(function (x) {
        btn.disabled = false;
        fail(x.message);
        if (kind === "login") { f.password.value = ""; f.password.focus(); }
      });
    });
  }

  /* ───────── small modal ───────── */
  function modal(title, bodyHtml, wide) {
    var wrap = document.createElement("div");
    wrap.className = "iau-ui iau-modal-wrap";
    wrap.innerHTML = '<div class="iau-modal' + (wide ? " iau-modal--wide" : "") + '" role="dialog" aria-modal="true" aria-labelledby="iau-m-title">' +
      '<div class="iau-modal-head"><h2 id="iau-m-title">' + esc(title) + '</h2><button type="button" class="iau-x" aria-label="Close">×</button></div>' +
      '<div class="iau-modal-body">' + bodyHtml + "</div></div>";
    document.body.appendChild(wrap);
    var opener = document.activeElement;
    function close() {
      wrap.remove();
      document.removeEventListener("keydown", onKey, true);
      try { opener && opener.focus(); } catch (e) {}
    }
    function onKey(e) { if (e.key === "Escape") { e.stopPropagation(); close(); } }
    document.addEventListener("keydown", onKey, true);
    wrap.addEventListener("click", function (e) {
      if (e.target === wrap || e.target.closest(".iau-x")) close();
      var h = e.target.closest("[data-help]");
      if (h) { close(); openHelp(h.getAttribute("data-help")); }
    });
    setTimeout(function () { var x = wrap.querySelector(".iau-x"); x && x.focus(); }, 20);
    return { el: wrap, close: close };
  }

  function matrixHtml(highlight) {
    var head = "<thead><tr><th>What</th>" + ROLE_ORDER.map(function (r) {
      return '<th class="' + (r === highlight ? "is-you" : "") + '">' + esc(ROLE_INFO[r].label) + (r === highlight ? "<small>(you)</small>" : "") + "</th>";
    }).join("") + "</tr></thead>";
    var rows = MATRIX.map(function (row) {
      return "<tr><td>" + esc(row[0]) + "</td>" + row.slice(1).map(function (v, i) {
        var cls = v === "y" ? "y" : v === "n" ? "n" : "p";
        var txt = v === "y" ? "✓ Yes" : v === "n" ? "—" : esc(v);
        return '<td class="' + cls + (ROLE_ORDER[i] === highlight ? " is-you" : "") + '">' + txt + "</td>";
      }).join("") + "</tr>";
    }).join("");
    return '<table class="iau-matrix">' + head + "<tbody>" + rows + "</tbody></table>";
  }
  var RULE_NOTE = "Your account role is the most you can do anywhere. When someone shares a project with you, their invite link can give you less for that project, never more. The project's owner (and admins) always have full control of it.";

  function showRoles() {
    var u = S.user;
    var r = u ? u.role : null;
    var info = r ? ROLE_INFO[r] : null;
    var html = "";
    if (info) {
      html += "<p>You are logged in as <b>" + esc(u.name) + "</b> " + badge(r) + ". " + esc(info.short) + "</p>" +
        '<div class="iau-cols"><div><h3>You can</h3><ul class="iau-can">' + info.can.map(function (x) { return "<li>" + esc(x) + "</li>"; }).join("") + "</ul></div>" +
        '<div><h3>You cannot</h3><ul class="iau-cannot">' + (info.cannot.length ? info.cannot.map(function (x) { return "<li>" + esc(x) + "</li>"; }).join("") : "<li style='list-style:none'>Nothing: you can do everything.</li>") + "</ul></div></div>";
      if (r !== "admin") html += "<p>Need more? Ask an admin to change your role.</p>";
    }
    html += "<h3 style='margin:14px 0 4px;font-size:15px'>Who can do what</h3>" + matrixHtml(r) +
      '<p class="iau-rule-note">' + esc(RULE_NOTE) + "</p>" +
      '<p style="margin:12px 0 0"><button type="button" class="iau-link" data-help="roles">Open the help article about roles</button></p>';
    modal("What can I do?", html, true);
  }

  function changePassword() {
    if (S.user && S.user.local) {
      toast("The built-in “This computer” account has no password. Other people log in with accounts you make on the Admin page.", { timeout: 6000 });
      return;
    }
    var m = modal("Change password",
      '<div class="iau-error" role="alert"></div><form novalidate>' +
      '<label class="iau-field"><span>Current password</span><input name="current" type="password" autocomplete="current-password"></label>' +
      '<label class="iau-field"><span>New password</span><input name="password" type="password" autocomplete="new-password"><small>At least 8 characters. Other devices are logged out.</small></label>' +
      '<label class="iau-field"><span>New password again</span><input name="password2" type="password" autocomplete="new-password"></label>' +
      '<button class="iau-btn iau-btn--primary" type="submit">Save new password</button></form>');
    var form = m.el.querySelector("form"), err = m.el.querySelector(".iau-error");
    function fail(t) { err.textContent = t; err.classList.add("is-on"); }
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var f = form.elements;
      if (f.password.value.length < 8) return fail("The new password needs at least 8 characters.");
      if (f.password.value !== f.password2.value) return fail("The two new passwords are not the same.");
      api("/api/auth/password", { currentPassword: f.current.value, newPassword: f.password.value }).then(function () {
        m.close();
        toast("Your new password is saved.", { kind: "success" });
      }).catch(function (x) { fail(x.message); });
    });
  }

  function logout() {
    try { IAS.autosave.forgetRefresh(); } catch (e) {}
    api("/api/auth/logout", {}).catch(function () {}).then(function () {
      var u = new URL(location.href);
      location.href = u.pathname + u.search; // keeps ?room= so the invite still works after logging in
    });
  }

  /* ───────── account menu (top bar) ───────── */
  var accountRoot = null;
  function mountAccount() {
    if (!S.user) return true;
    var slot = document.getElementById("ias-topbar-actions");
    if (!slot) return false;
    if (accountRoot && accountRoot.parentNode === slot) return true;
    var u = S.user;
    var info = ROLE_INFO[u.role] || { label: u.role, short: "" };
    accountRoot = document.createElement("div");
    accountRoot.id = "ias-account";
    accountRoot.className = "iau-ui";
    accountRoot.innerHTML =
      '<button type="button" id="ias-account-btn" aria-haspopup="menu" aria-expanded="false" aria-controls="ias-account-menu" title="Your account: ' + esc(u.name) + " (" + esc(info.label) + ')">' +
      '<span class="iau-avatar" data-role="' + esc(u.role) + '" aria-hidden="true">' + esc(initials(u.name)) + "</span>" +
      '<span class="iau-acc-name">' + esc(u.name) + "</span>" + badge(u.role) + "</button>" +
      '<div id="ias-account-menu" role="menu" aria-label="Account" hidden>' +
      '<div class="iau-menu-head"><b>' + esc(u.name) + "</b>" + (u.email ? '<span class="iau-mail">' + esc(u.email) + "</span>" : '<span class="iau-mail">Signed in automatically on this computer</span>') +
      badge(u.role) + "<p>" + esc(info.short) + "</p></div>" +
      '<button type="button" class="iau-mi" role="menuitem" data-a="roles"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 0 1 4.8 1c0 1.7-2.3 2-2.3 3.5M12 17.3v.2"/></svg>What can I do?</button>' +
      (u.role === "admin" ? '<a class="iau-mi" role="menuitem" href="/admin.html" data-a="admin"><svg viewBox="0 0 24 24"><circle cx="9" cy="8" r="3.2"/><path d="M3.5 19c.6-3.2 2.8-5 5.5-5s4.9 1.8 5.5 5M16 11h5M18.5 8.5v5"/></svg>Admin: people &amp; roles</a>' : "") +
      (u.local ? "" : '<button type="button" class="iau-mi" role="menuitem" data-a="password"><svg viewBox="0 0 24 24"><rect x="5" y="10.5" width="14" height="9.5" rx="2"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/></svg>Change password</button>') +
      '<button type="button" class="iau-mi" role="menuitem" data-a="help"><svg viewBox="0 0 24 24"><path d="M4 5.5h6a2 2 0 0 1 2 2V20a2 2 0 0 0-2-2H4zM20 5.5h-6a2 2 0 0 0-2 2V20a2 2 0 0 1 2-2h6z"/></svg>Help: accounts and roles</button>' +
      (u.local ? "" : '<div class="iau-mi-sep"></div><button type="button" class="iau-mi" role="menuitem" data-a="logout"><svg viewBox="0 0 24 24"><path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4M10 16l-4-4 4-4M6 12h10"/></svg>Log out</button>') +
      "</div>";
    slot.appendChild(accountRoot);
    var btn = accountRoot.querySelector("#ias-account-btn");
    var menu = accountRoot.querySelector("#ias-account-menu");
    function setOpen(o) {
      menu.hidden = !o;
      btn.setAttribute("aria-expanded", o ? "true" : "false");
      if (o) { var f = menu.querySelector(".iau-mi"); f && f.focus(); }
    }
    btn.addEventListener("click", function () { setOpen(menu.hidden); });
    document.addEventListener("click", function (e) { if (!menu.hidden && !accountRoot.contains(e.target)) setOpen(false); });
    menu.addEventListener("keydown", function (e) {
      var items = Array.prototype.slice.call(menu.querySelectorAll(".iau-mi"));
      var i = items.indexOf(document.activeElement);
      if (e.key === "Escape") { setOpen(false); btn.focus(); }
      else if (e.key === "ArrowDown") { e.preventDefault(); items[(i + 1) % items.length].focus(); }
      else if (e.key === "ArrowUp") { e.preventDefault(); items[(i - 1 + items.length) % items.length].focus(); }
    });
    menu.addEventListener("click", function (e) {
      var it = e.target.closest("[data-a]");
      if (!it) return;
      var a = it.getAttribute("data-a");
      if (a === "admin") return; // normal link
      setOpen(false);
      if (a === "roles") showRoles();
      else if (a === "password") changePassword();
      else if (a === "logout") logout();
      else if (a === "help") openHelp("roles");
    });
    return true;
  }

  /* ───────── role hints: disable what the role cannot do ───────── */
  var GATES = [
    { sel: '#iap-launch button, .ias-seg-action[data-panel="ias-publish"], .ias-seg-action[data-panel="export"], #export-article-btn',
      need: "publish", why: "Publishing is for editors and admins. Ask an editor to publish this article." },
    { sel: '#ias-project-menu [data-id="saveas"]', need: "createProject", why: "Only editors and admins can create new projects." },
    { sel: '#ias-project-menu [data-id="save"], #ias-project-menu [data-id="rename"]', need: "editScene", why: "Reviewers can look and comment, but cannot save changes." },
    { sel: "#generate-audio-btn", need: "voice", why: "Voice-overs are part of Story: editors and admins only." },
    { sel: 'input[type="file"]', need: "upload", why: "Reviewers can look and comment, but cannot add files." },
  ];
  function can(action) {
    if (!on() || !S.user) return true;
    return !!(S.can && S.can[action]);
  }
  function gateFor(el) {
    for (var i = 0; i < GATES.length; i++) {
      var g = GATES[i];
      if (!can(g.need) && el.closest && el.closest(g.sel)) return g;
    }
    return null;
  }
  // capture phase on window: runs before the studio's own click handlers
  W.addEventListener("click", function (e) {
    if (!on() || !S.user || !e.target || !e.target.closest) return;
    var g = gateFor(e.target);
    if (!g) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    toast(g.why, { kind: "warning", timeout: 5000, action: { label: "What can I do?", onClick: showRoles } });
  }, true);

  var STAGE_VIEW = {
    "3d-editor": { story: "3D editors can look at Story, but changes to the words are not saved.", publish: "Publishing is for editors and admins." },
    reviewer: { scene: "Reviewers can look and comment only.", camera: "Reviewers can look and comment only.", story: "Reviewers can look and comment only.", publish: "Reviewers can look and comment only." },
  };
  var marking = false;
  function markLocked() {
    if (marking || !S.user) return;
    marking = true;
    setTimeout(function () { // not rAF: it pauses in background tabs
      marking = false;
      GATES.forEach(function (g) {
        if (can(g.need)) return;
        var list = document.querySelectorAll(g.sel);
        for (var i = 0; i < list.length; i++) {
          var el = list[i];
          if (el.type === "file") continue; // hidden inputs: the click gate is enough
          if (el.getAttribute("data-iau-locked")) continue;
          el.setAttribute("data-iau-locked", "1");
          el.classList.add("ias-auth-locked");
          el.setAttribute("aria-disabled", "true");
          el.title = g.why;
        }
      });
      var views = STAGE_VIEW[S.user.role] || {};
      Object.keys(views).forEach(function (st) {
        var b = document.querySelector('#ias-stage-nav [data-stage="' + st + '"]');
        if (b && !b.hasAttribute("data-iau-view")) {
          b.setAttribute("data-iau-view", "1");
          b.title = views[st];
        }
      });
    }, 60);
  }

  /* ───────── boot ───────── */
  function applyUser() {
    var cl = document.body.classList;
    cl.add("ias-auth-on");
    ROLE_ORDER.forEach(function (r) { cl.toggle("ias-role-" + r, S.user.role === r); });
    var n = 0;
    (function tryMount() { if (!mountAccount() && ++n < 80) setTimeout(tryMount, 250); })();
    markLocked();
    new MutationObserver(markLocked).observe(document.body, { childList: true, subtree: true });
    if (S.user.mustChangePassword && !S.user.local) showGate("change");
    else if ((S.user.role === "3d-editor" || S.user.role === "reviewer") && document.getElementById("ias-topbar")) {
      setTimeout(function () {
        toast("You are logged in as " + ROLE_INFO[S.user.role].label + ": " + ROLE_INFO[S.user.role].short, { timeout: 7000, action: { label: "What can I do?", onClick: showRoles } });
      }, 1500);
    }
  }
  function refresh() {
    return api("/api/auth/state").then(function (st) {
      S.mode = st.mode;
      S.user = st.user;
      S.can = st.can || {};
      S.setupNeeded = !!st.setupNeeded;
      IAS.auth.user = S.user;
      IAS.auth.role = S.user ? S.user.role : null;
      IAS.auth.mode = S.mode;
      return st;
    });
  }
  function boot() {
    refresh().then(function () {
      if (on()) {
        if (S.setupNeeded) showGate("setup");
        else if (!S.user) showGate("login");
        else applyUser();
      }
      resolveReady(S);
    }, function () {
      S.mode = "none"; // static hosting: no accounts
      IAS.auth.mode = "none";
      resolveReady(S);
    });
  }

  IAS.auth = {
    ready: ready,
    user: null,
    role: null,
    mode: "unknown",
    can: can,
    showRoles: showRoles,
    changePassword: changePassword,
    logout: logout,
    badge: badge,
    matrixHtml: matrixHtml,
    api: api,
    ROLE_INFO: ROLE_INFO,
    MATRIX: MATRIX,
    RULE_NOTE: RULE_NOTE,
  };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
