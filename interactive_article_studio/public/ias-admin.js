/* ias-admin.js — the Admin page (admin.html): people, roles, passwords.
 * Uses IAS.auth (ias-auth.js) for the session, role texts and the role matrix.
 * Server routes: GET/POST /api/admin/users, PATCH /api/admin/users/:id,
 * POST /api/admin/users/:id/reset-password (admins only, checked on the server).
 */
(function () {
  "use strict";
  var IAS = (window.IAS = window.IAS || {});
  var main = document.getElementById("iau-admin");
  var A = IAS.auth;
  var ORDER = ["admin", "editor", "3d-editor", "reviewer"];
  var users = [];
  var me = null;

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function toast(m, o) { if (IAS.toast) IAS.toast(m, o); }
  function when(t) {
    if (!t) return "never";
    var d = new Date(t);
    return d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) + ", " + d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
  }
  function initials(n) {
    var p = String(n || "?").trim().split(/\s+/);
    return ((p[0] || "?").charAt(0) + (p.length > 1 ? p[p.length - 1].charAt(0) : "")).toUpperCase();
  }
  function roleOptions(sel) {
    return ORDER.map(function (r) {
      return '<option value="' + r + '"' + (r === sel ? " selected" : "") + ">" + esc(A.ROLE_INFO[r].label) + "</option>";
    }).join("");
  }

  function message(title, text) {
    main.innerHTML = "<h1>" + esc(title) + '</h1><p class="iau-lead">' + text + "</p>" +
      '<p><a class="iau-btn" href="/">← Back to the studio</a></p>';
  }

  function render() {
    var roleHelp = ORDER.map(function (r) { return "<li><b>" + esc(A.ROLE_INFO[r].label) + "</b>: " + esc(A.ROLE_INFO[r].short) + "</li>"; }).join("");
    main.innerHTML =
      "<h1>People &amp; roles</h1>" +
      '<p class="iau-lead">Add colleagues, choose what each person may do, and reset forgotten passwords. ' +
      '<button type="button" class="iau-link" data-help="admin-page">How this page works</button></p>' +

      '<section class="iau-panel" aria-labelledby="iau-add-h"><h2 id="iau-add-h">Add a person</h2>' +
      "<p>They get a temporary password. Send it to them; at their first login they choose their own.</p>" +
      '<form class="iau-add" novalidate>' +
      '<label class="iau-field"><span>Name</span><input name="name" autocomplete="off" maxlength="60" placeholder="Maria Lopez"></label>' +
      '<label class="iau-field"><span>Email (used to log in)</span><input name="email" type="email" autocomplete="off" placeholder="maria@newsroom.org"></label>' +
      '<label class="iau-field"><span>Role</span><select name="role">' + roleOptions("editor") + "</select></label>" +
      '<button class="iau-btn iau-btn--red" type="submit">Add person</button>' +
      "</form>" +
      '<div class="iau-error" role="alert" id="iau-add-err" style="margin-top:12px"></div>' +
      '<div id="iau-temp-slot" aria-live="polite"></div>' +
      '<ul style="margin:14px 0 0;padding-left:18px;font-size:13.5px;color:var(--text-2,#3d3830);line-height:1.6">' + roleHelp + "</ul></section>" +

      '<section class="iau-panel" aria-labelledby="iau-people-h"><h2 id="iau-people-h">People</h2>' +
      "<p>Change a role with the menu; it applies at their next click. <b>Switch off</b> stops someone from logging in without deleting their work.</p>" +
      '<table class="iau-users"><thead><tr><th>Person</th><th>Role</th><th>Status</th><th>Last login</th><th><span class="sr-only" style="position:absolute;left:-9999px">Actions</span></th></tr></thead><tbody id="iau-rows"></tbody></table></section>' +

      '<section class="iau-panel" aria-labelledby="iau-matrix-h"><h2 id="iau-matrix-h">Who can do what</h2>' +
      "<p>The four stages of the studio are Scene, Camera, Story and Publish.</p>" +
      A.matrixHtml(null) + '<p class="iau-rule-note">' + esc(A.RULE_NOTE) + "</p></section>";

    main.querySelector(".iau-add").addEventListener("submit", onAdd);
    main.addEventListener("click", function (e) {
      var h = e.target.closest("[data-help]");
      if (h && IAS.help) IAS.help.open(h.getAttribute("data-help"));
    });
    renderRows();
  }

  function renderRows() {
    var tb = document.getElementById("iau-rows");
    if (!tb) return;
    tb.innerHTML = users.map(function (u) {
      var self = me && u.id === me.id;
      var who = '<div class="iau-who"><span class="iau-avatar" data-role="' + esc(u.role) + '" aria-hidden="true">' + esc(initials(u.name)) + "</span><div><b>" + esc(u.name) + "</b>" +
        (self ? " <small style='display:inline'>(you)</small>" : "") +
        "<small>" + (u.local ? "Built-in account of the desktop app (this computer)" : esc(u.email)) + " · " + u.projects + " project" + (u.projects === 1 ? "" : "s") + "</small></div></div>";
      var role = u.local ? A.badge("admin") :
        '<select data-act="role" data-id="' + u.id + '" aria-label="Role of ' + esc(u.name) + '">' + roleOptions(u.role) + "</select>";
      var status = u.disabled ? '<span class="iau-status off">Switched off</span>' :
        u.mustChangePassword ? '<span class="iau-status">Waiting for first login</span>' : '<span class="iau-status on">Active</span>';
      var acts = u.local ? "" :
        '<button type="button" class="iau-btn iau-btn--sm" data-act="reset" data-id="' + u.id + '">Reset password</button>' +
        (self ? "" : '<button type="button" class="iau-btn iau-btn--sm" data-act="toggle" data-id="' + u.id + '">' + (u.disabled ? "Switch on" : "Switch off") + "</button>");
      return '<tr class="' + (u.disabled ? "is-off" : "") + '"><td>' + who + "</td><td>" + role + "</td><td>" + status + "</td><td>" + esc(when(u.lastLogin)) + '</td><td><div class="iau-actions">' + acts + "</div></td></tr>";
    }).join("");
    Array.prototype.forEach.call(tb.querySelectorAll('[data-act="role"]'), function (s) {
      s.addEventListener("change", function () { setRole(Number(s.getAttribute("data-id")), s.value, s); });
    });
    Array.prototype.forEach.call(tb.querySelectorAll("button[data-act]"), function (b) {
      b.addEventListener("click", function () {
        var id = Number(b.getAttribute("data-id"));
        if (b.getAttribute("data-act") === "reset") resetPw(id);
        else toggle(id);
      });
    });
  }

  function byId(id) { return users.filter(function (u) { return u.id === id; })[0]; }

  function load() {
    return A.api("/api/admin/users").then(function (j) { users = j.users || []; renderRows(); });
  }

  function showTemp(name, email, pw, reset) {
    var slot = document.getElementById("iau-temp-slot");
    slot.innerHTML = '<div class="iau-temp"><b>' + esc(reset ? "New temporary password for " + name : name + " was added.") + "</b><br>" +
      "Temporary password: <code>" + esc(pw) + "</code> " +
      '<button type="button" class="iau-btn iau-btn--sm" data-copy>Copy</button><br>' +
      "Send them the studio address, their email (" + esc(email) + ") and this password. It is shown only now. At their first login they choose their own password.</div>";
    slot.querySelector("[data-copy]").addEventListener("click", function () {
      var text = "Article Studio: " + location.origin + "/\nEmail: " + email + "\nTemporary password: " + pw;
      (navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject()).then(function () { toast("Copied: address, email and temporary password.", { kind: "success" }); }, function () { toast("Select the password and copy it with Ctrl/⌘+C.", { kind: "warning" }); });
    });
    slot.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }

  function onAdd(e) {
    e.preventDefault();
    var f = e.target.elements;
    var err = document.getElementById("iau-add-err");
    err.classList.remove("is-on");
    A.api("/api/admin/users", { name: f.name.value, email: f.email.value, role: f.role.value }).then(function (j) {
      showTemp(j.user.name, j.user.email, j.tempPassword, false);
      f.name.value = ""; f.email.value = "";
      return load();
    }).catch(function (x) { err.textContent = x.message; err.classList.add("is-on"); });
  }

  function setRole(id, role, sel) {
    var u = byId(id);
    A.api("/api/admin/users/" + id, { role: role }, "PATCH").then(function () {
      toast(u.name + " is now " + A.ROLE_INFO[role].label + ".", { kind: "success" });
      if (me && id === me.id && role !== "admin") return location.reload();
      return load();
    }).catch(function (x) {
      toast(x.message, { kind: "error" });
      sel.value = u.role;
    });
  }

  // Non-blocking confirm: a toast with the action button (no window.confirm on this page).
  function askToast(question, label, run) {
    if (!IAS.toast) { if (window.confirm(question)) run(); return; }
    IAS.toast(question, { kind: "warning", timeout: 12000, action: { label: label, onClick: run } });
  }

  function toggle(id) {
    var u = byId(id);
    var off = !u.disabled;
    if (off) return askToast("Switch off " + u.name + "? They can no longer log in. Their projects stay.", "Switch off", function () { doToggle(u, id, off); });
    doToggle(u, id, off);
  }
  function doToggle(u, id, off) {
    A.api("/api/admin/users/" + id, { disabled: off }, "PATCH").then(function () {
      toast(u.name + (off ? " is switched off." : " can log in again."), { kind: "success" });
      return load();
    }).catch(function (x) { toast(x.message, { kind: "error" }); });
  }

  function resetPw(id) {
    var u = byId(id);
    askToast("Make a new temporary password for " + u.name + "? Their old password stops working and they are logged out.", "New password", function () {
      A.api("/api/admin/users/" + id + "/reset-password", {}).then(function (j) {
        showTemp(u.name, u.email, j.tempPassword, true);
        return load();
      }).catch(function (x) { toast(x.message, { kind: "error" }); });
    });
  }

  if (!A) return message("People & roles", "This page needs ias-auth.js.");
  A.ready.then(function (st) {
    if (st.mode === "none") return message("People & roles", "Accounts need the Article Studio server or the desktop app. This copy of the studio runs without accounts, so everyone can do everything.</p><p class=\"iau-foot\">Details: start the server with <code>npm start</code> in the studio folder.");
    if (st.mode === "off") return message("People & roles", "Accounts are switched off on this server (IAS_AUTH=off), so everyone can do everything.");
    if (!st.user) return; // the login screen is showing
    me = st.user;
    if (me.role !== "admin") {
      return message("People & roles", "Only admins can open this page. You are " + A.ROLE_INFO[me.role].label + ". <button type='button' class='iau-link' onclick='IAS.auth.showRoles()'>What can I do?</button>");
    }
    render();
    load().catch(function (x) { toast(x.message, { kind: "error" }); });
  });
})();
