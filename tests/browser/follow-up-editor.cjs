// Run with a local-API build directory and "before" or "after". All API calls are mocked.
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { createServer } = require("node:http");
const { mkdirSync, mkdtempSync, readFileSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { extname, join, resolve, sep } = require("node:path");
const { setTimeout: delay } = require("node:timers/promises");

const root = resolve(process.argv[2] ?? "dist");
const before = process.argv[3] === "before";
const report = join(process.cwd(), "reports", "doctor-follow-up-editor", before ? "before" : "after");
const profile = mkdtempSync(join(tmpdir(), "gbk-follow-up-browser-"));
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".webp": "image/webp", ".svg": "image/svg+xml" };
mkdirSync(report, { recursive: true });
const server = createServer((request, response) => {
  const path = new URL(request.url, "http://127.0.0.1").pathname;
  if (path.startsWith("/api/")) return response.writeHead(404).end();
  const file = resolve(root, extname(path) ? "." + path : "index.html");
  if (!file.startsWith(root + sep)) return response.writeHead(404).end();
  try {
    response.writeHead(200, { "Content-Type": types[extname(file)] ?? "application/octet-stream" }).end(readFileSync(file));
  } catch {
    response.writeHead(404).end();
  }
});

function installFixtures() {
  const plain = window.fetch.bind(window);
  const note = "Synthetic follow-up note with a deliberately long second phrase to verify compact table truncation and access to full text.";
  const original = { patientId: 9001, patientName: "Asha Fixture", followUpId: 51, visitId: 60,
    previousVisitDate: "2026-12-03", followUpDate: "2026-12-14", followUpNotes: note, status: "SCHEDULED", checkedInVisitId: null };
  const state = window.followUpFixture = {
    records: [original, { ...original, followUpId: 52, patientId: 9002, patientName: "Linked Fixture", checkedInVisitId: 88 },
      { ...original, followUpId: 53, patientId: 9003, patientName: "Completed Fixture", status: "COMPLETED" }],
    requests: [], lists: 0, resolution: "fail", complete: undefined,
  };
  window.alert = () => { throw Error("Unexpected browser alert"); };
  window.fetch = async (input, init) => {
    const url = new URL(typeof input === "string" || input instanceof URL ? input : input.url, location.href);
    const path = url.pathname;
    const method = init?.method ?? "GET";
    if (!path.startsWith("/api/")) return plain(input, init);
    if (path.endsWith("/csrf")) return Response.json({ csrfToken: "fixture" });
    if (path === "/api/auth/doctor/refresh") return Response.json({ accessToken: "fixture", doctorEmail: "doctor@example.invalid" });
    if (path === "/api/doctors/me") return Response.json({ doctorId: 1, email: "doctor@example.invalid", fullName: "Fixture Doctor", specialization: "Test" });
    if (path === "/api/follow-ups") {
      state.lists++;
      return Response.json(state.records);
    }
    if (path === "/api/follow-ups/51" && method === "PUT") {
      const payload = JSON.parse(init.body);
      state.requests.push({ method, path, payload });
      if (state.resolution === "fail") return Response.json({ message: "Synthetic failure" }, { status: 503 });
      await new Promise(resolve => { state.complete = resolve; });
      Object.assign(original, payload);
      return Response.json(original);
    }
    if (path === "/api/patients/paged" || path === "/api/patients") return Response.json({ content: [{
      id: 9001, fullName: "Asha Fixture", visitDate: "2026-12-03", age: 35, gender: "Female", phone: null, doctor: "Fixture Doctor",
    }], totalElements: 1, totalPages: 1, size: 10, number: 0, first: true, last: true });
    if (path === "/api/patients/9001/visits") return Response.json([{ id: 60, patientId: 9001, visitNumber: 1, visitDate: "2026-12-03", doctor: "Fixture Doctor", diagnosis: "Synthetic review" }]);
    if (method !== "GET") throw Error("Unexpected synthetic write");
    return Response.json([]);
  };
}

(async () => {
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const browser = spawn("C:/Program Files/Google/Chrome/Application/chrome.exe", [
    "--headless=new", "--remote-debugging-port=0", "--no-first-run", "--disable-background-networking",
    "--disable-sync", "--disable-component-update", "--no-proxy-server",
    "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1", "--user-data-dir=" + profile,
  ], { stdio: "ignore", windowsHide: true });
  const timeout = setTimeout(() => { browser.kill(); process.exit(1); }, 120000);
  let socket;
  try {
    let endpoint;
    for (let attempt = 0; attempt < 100 && !endpoint; attempt++) {
      try { endpoint = readFileSync(join(profile, "DevToolsActivePort"), "utf8").trim().split(/\r?\n/); }
      catch { await delay(75); }
    }
    assert.ok(endpoint, "Chrome debugging endpoint");
    socket = new WebSocket("ws://127.0.0.1:" + endpoint[0] + endpoint[1]);
    await new Promise((resolve, reject) => {
      socket.addEventListener("open", resolve);
      socket.addEventListener("error", reject);
    });
    const pending = new Map();
    const errors = [];
    let serial = 0;
    socket.addEventListener("message", (event) => {
      const message = JSON.parse(event.data);
      if (message.id) {
        const callback = pending.get(message.id);
        pending.delete(message.id);
        if (message.error) callback.reject(Error(message.error.message));
        else callback.resolve(message.result);
      }
      if (message.method === "Runtime.exceptionThrown") errors.push(message.params.exceptionDetails.text);
    });
    const rpc = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
      pending.set(++serial, { resolve, reject });
      socket.send(JSON.stringify({ id: serial, method, params, sessionId }));
    });
    const { targetId } = (await rpc("Target.getTargets")).targetInfos.find(item => item.type === "page");
    const { sessionId } = await rpc("Target.attachToTarget", { targetId, flatten: true });
    const call = (method, params) => rpc(method, params, sessionId);
    await call("Runtime.enable");
    await call("Page.enable");
    await call("Emulation.setTimezoneOverride", { timezoneId: "America/Los_Angeles" });
    await call("Page.addScriptToEvaluateOnNewDocument", { source: "(" + installFixtures.toString() + ")();" });
    async function evaluate(expression) {
      const result = await call("Runtime.evaluate", { expression, returnByValue: true });
      if (result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
      return result.result.value;
    }
    async function wait(expression) {
      for (let i = 0; i < 100; i++) {
        if (await evaluate(expression)) return;
        await delay(50);
      }
      throw Error("Timed out: " + expression);
    }
    const click = selector => evaluate(`(() => { document.querySelector(${JSON.stringify(selector)}).click(); })()`);
    const textButton = (selector, label) => evaluate(`(() => {
      const button = [...document.querySelectorAll(${JSON.stringify(selector)})].find(node => node.textContent.trim() === ${JSON.stringify(label)});
      if (!button) throw Error("Button missing"); button.click();
    })()`);
    const press = async (key) => {
      await call("Input.dispatchKeyEvent", { type: "rawKeyDown", key });
      await call("Input.dispatchKeyEvent", { type: "keyUp", key });
    };
    async function setInput(selector, value, type) {
      await evaluate(`(() => {
        const element = document.querySelector(${JSON.stringify(selector)});
        Object.getOwnPropertyDescriptor(${type === "select" ? "HTMLSelectElement" : "HTMLTextAreaElement"}.prototype, "value").set.call(element, ${JSON.stringify(value)});
        element.dispatchEvent(new Event(${JSON.stringify(type === "select" ? "change" : "input")}, { bubbles: true }));
      })()`);
    }
    async function capture(name) {
      await delay(240);
      const { data } = await call("Page.captureScreenshot", { format: "png" });
      writeFileSync(join(report, name + ".png"), Buffer.from(data, "base64"));
    }
    async function openPage(width, height) {
      await call("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
      await call("Page.navigate", { url: "http://127.0.0.1:" + server.address().port + "/dashboard" });
      await wait("[...document.querySelectorAll('.app-sidebar button')].some(node => node.textContent.trim().replace(/[^a-zA-Z]/g,'') === 'Followups')");
      await evaluate("[...document.querySelectorAll('.app-sidebar button')].find(node => node.textContent.trim().replace(/[^a-zA-Z]/g,'') === 'Followups').click()");
      await wait("!!document.querySelector('#follow-up-filter') && !!document.querySelector('.table-wrapper')");
      await setInput("#follow-up-filter", "all", "select");
      await wait("!!document.querySelector('#follow-up-51')");
    }
    async function calendarFits() {
      await delay(180);
      const geometry = await evaluate(`(() => {
        const popup = document.querySelector('.follow-up-calendar-popover');
        const rect = popup.getBoundingClientRect();
        const day = popup.querySelector('.follow-up-calendar-day:not(:disabled)').getBoundingClientRect();
        const point = document.elementFromPoint(day.x + day.width/2, day.y + day.height/2);
        const columns = getComputedStyle(popup.querySelector('.follow-up-calendar-grid')).gridTemplateColumns.split(' ').map(parseFloat);
        return { open: popup.matches(':popover-open'), viewport: [innerWidth,innerHeight],
          bounds: [rect.top,rect.right,rect.bottom,rect.left], hit: popup.contains(point), columns };
      })()`);
      const [top, right, bottom, left] = geometry.bounds;
      assert.ok(geometry.open && top >= 0 && bottom <= geometry.viewport[1] + 1 &&
        left >= 0 && right <= geometry.viewport[0] + 1 && geometry.hit &&
        geometry.columns.length === 7 && Math.max(...geometry.columns) - Math.min(...geometry.columns) < 1, JSON.stringify(geometry));
    }

    const checks = [];
    for (const [name, width, height] of [["desktop", 1440, 900], ["mobile", 390, 844]]) {
      await openPage(width, height);
      await capture(name + "-table");
      if (before) {
        await click("#follow-up-51 .follow-up-kebab-trigger");
        await textButton(".follow-up-action-menu button", "Reschedule");
        await click("#follow-up-51 .follow-up-date-trigger");
        await wait("!!document.querySelector('#follow-up-51 .follow-up-calendar-popover')");
        await capture(name + "-inline-calendar");
        continue;
      }

      assert.ok(await evaluate("document.documentElement.scrollWidth <= innerWidth && getComputedStyle(document.querySelector('#follow-up-51 .follow-up-date-text')).whiteSpace === 'nowrap'"));
      assert.ok(await evaluate("!document.querySelector('#follow-up-52 .follow-up-edit-button') && !document.querySelector('#follow-up-53 .follow-up-edit-button')"));
      assert.equal(await evaluate("document.querySelector('#follow-up-51 time').textContent"), "14 Dec 2026");
      assert.equal(await evaluate("document.querySelectorAll('#follow-up-filter option').length"), 8);
      await setInput("#follow-up-filter", "completed", "select");
      await wait("!!document.querySelector('#follow-up-53') && !document.querySelector('#follow-up-51')");
      await setInput("#follow-up-filter", "all", "select");
      await click(".column-visibility__trigger");
      await evaluate("[...document.querySelectorAll('.column-visibility__option')].find(label=>label.textContent==='Notes').querySelector('input').click()");
      await wait("!document.querySelector('#follow-up-51 .follow-up-col--notes')");
      await textButton(".column-visibility__actions button", "Show all");
      await click(".column-visibility__header button");
      await click("#follow-up-51 .follow-up-notes-preview");
      await wait("document.querySelector('.follow-up-full-notes')?.textContent.includes('deliberately long second phrase')");
      await press("Escape");
      await wait("!document.querySelector('.follow-up-full-notes')");

      await click("#edit-follow-up-51");
      await wait("document.querySelector('.edit-follow-up-dialog')?.textContent.includes('Asha Fixture')");
      assert.ok(await evaluate(`(() => {
        const dialog = document.querySelector('.edit-follow-up-dialog');
        const actions = [...dialog.querySelectorAll('.confirm-dialog__actions button')].map(button=>button.getBoundingClientRect());
        return dialog.textContent.includes('9001') && dialog.textContent.includes('3 Dec 2026') &&
          dialog.querySelector('textarea').value.includes('Synthetic follow-up note') && Math.abs(actions[0].top-actions[1].top)<1;
      })()`));
      await capture(name + "-edit");
      await click(".edit-follow-up-dialog .follow-up-date-trigger");
      await wait("!!document.querySelector('.follow-up-calendar-popover:popover-open')");
      await calendarFits();
      assert.ok(await evaluate("document.activeElement.textContent==='14' && document.activeElement.getAttribute('aria-pressed')==='true'"));
      await capture(name + "-calendar");
      await press("ArrowRight");
      await wait("document.activeElement.textContent==='15'");
      await press("Escape");
      await wait("!document.querySelector('.follow-up-calendar-popover') && !!document.querySelector('.edit-follow-up-dialog')");
      await click(".edit-follow-up-dialog .follow-up-date-trigger");
      await call("Input.dispatchMouseEvent", { type: "mousePressed", x: 3, y: 3, button: "left", clickCount: 1 });
      await call("Input.dispatchMouseEvent", { type: "mouseReleased", x: 3, y: 3, button: "left", clickCount: 1 });
      await wait("!document.querySelector('.follow-up-calendar-popover') && !!document.querySelector('.edit-follow-up-dialog')");
      await click(".edit-follow-up-dialog .follow-up-date-trigger");
      await click(".follow-up-calendar-header button[aria-label='Next month']");
      await wait("document.querySelector('[aria-label=\"Calendar month\"]').value==='0'");
      await setInput("[aria-label='Calendar year']", "2026", "select");
      await setInput("[aria-label='Calendar month']", "11", "select");
      await click(".follow-up-calendar-day[aria-label='17 December 2026']");
      await setInput(".edit-follow-up-dialog textarea", "Unsaved synthetic trial note.", "textarea");
      await click(".edit-follow-up-dialog .follow-up-date-trigger");
      await textButton(".follow-up-calendar-footer button", "Clear");
      assert.equal(await evaluate("document.querySelector('.edit-follow-up-dialog .confirm-dialog__confirm').disabled"), true);
      await textButton(".edit-follow-up-dialog .confirm-dialog__actions button", "Cancel");
      await wait("!document.querySelector('.edit-follow-up-dialog')");
      assert.equal(await evaluate("window.followUpFixture.requests.length"), 0);
      await wait("document.activeElement.id==='edit-follow-up-51'");

      await click("#edit-follow-up-51");
      await click(".edit-follow-up-dialog .follow-up-date-trigger");
      await click(".follow-up-calendar-day[aria-label='16 December 2026']");
      await setInput(".edit-follow-up-dialog textarea", "Updated synthetic note.\nFollow-up instructions retained.", "textarea");
      await textButton(".edit-follow-up-dialog .confirm-dialog__actions button", "Save changes");
      await wait("!!document.querySelector('.edit-follow-up-dialog .confirm-dialog__error')");
      assert.ok(await evaluate("document.querySelector('.edit-follow-up-dialog textarea').value.includes('instructions retained') && !document.querySelector('.confirm-dialog--success')"));
      await capture(name + "-error");
      await evaluate("window.followUpFixture.resolution='success';");
      await evaluate("document.querySelector('.edit-follow-up-dialog .confirm-dialog__confirm').click();document.querySelector('.edit-follow-up-dialog .confirm-dialog__confirm').click();");
      await wait("typeof window.followUpFixture.complete==='function' && document.querySelector('.edit-follow-up-dialog').getAttribute('aria-busy')==='true'");
      assert.equal(await evaluate("window.followUpFixture.requests.length"), 2);
      assert.equal(await evaluate("!!document.querySelector('.confirm-dialog--success')"), false);
      await evaluate("window.followUpFixture.complete()");
      await wait("document.querySelector('.confirm-dialog--success h2')?.textContent==='Follow-up updated successfully!' && document.querySelector('.confirm-dialog--success img')?.naturalWidth>0");
      assert.ok(await evaluate("document.querySelector('.confirm-dialog--success').textContent.includes('16 Dec 2026') && document.querySelector('.confirm-dialog--success').textContent.includes('Asha Fixture')"));
      assert.deepEqual(await evaluate("window.followUpFixture.requests.at(-1)"), {
        method: "PUT", path: "/api/follow-ups/51", payload: {
          followUpDate: "2026-12-16", followUpNotes: "Updated synthetic note.\nFollow-up instructions retained.",
        },
      });
      await capture(name + "-success");
      await click(".confirm-dialog--success .confirm-dialog__confirm");
      await wait("document.querySelector('#follow-up-51 time')?.textContent==='16 Dec 2026' && window.followUpFixture.lists>=2");
      await capture(name + "-updated-table");
      checks.push(name + ": patient context, date picker, keyboard and outside-click dismissal, notes, cancel, API failure and retry, duplicate protection, success, refresh, filters, columns, and linked/completed restrictions");
    }
    if (!before) {
      await evaluate("[...document.querySelectorAll('.app-sidebar button')].find(node => node.textContent.trim().replace(/[^a-zA-Z]/g,'') === 'PatientRecords').click()");
      await wait("!!document.querySelector('.records-history-button')");
      await click(".records-history-button");
      await wait("!!document.querySelector('.patient-history-profile')");
      await wait("!!document.querySelector('.patient-visit-details-toggle')");
      await click(".patient-visit-details-toggle");
      await wait("!!document.querySelector('.follow-up-form .follow-up-date-trigger')");
      await evaluate("document.querySelector('.follow-up-form .follow-up-date-trigger').scrollIntoView({block:'center'})");
      await click(".follow-up-form .follow-up-date-trigger");
      await wait("!!document.querySelector('.follow-up-calendar-popover:popover-open')");
      await capture("mobile-shared-calendar");
      await calendarFits();
      assert.ok(await evaluate("document.querySelectorAll('.follow-up-calendar-day:disabled').length>0"));
      checks.push("Patient History uses the same unclipped calendar and still disables dates before its minimum");
    }
    assert.deepEqual(errors, []);
    writeFileSync(join(report, "verification.json"), JSON.stringify({ checks, timezone: "America/Los_Angeles", fixtures: "synthetic", browser: "Chrome" }, null, 2));
    console.log(before ? "Baseline captured" : checks.join("\n"));
  } finally {
    clearTimeout(timeout);
    socket?.close();
    browser.kill();
    await new Promise(resolve => server.close(resolve));
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
