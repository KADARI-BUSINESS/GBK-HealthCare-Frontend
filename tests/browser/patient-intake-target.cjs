const { createServer } = require("node:http");
const { spawn } = require("node:child_process");
const { mkdtempSync, readFileSync, mkdirSync, writeFileSync, rmSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join, extname } = require("node:path");
const { setTimeout: pause } = require("node:timers/promises");
const assert = require("node:assert/strict");

const report = join(process.cwd(), "reports", "patient-intake-ux-phase-1");
mkdirSync(report, { recursive: true });

const server = createServer((request, response) => {
  const pathname = new URL(request.url, "http://127.0.0.1").pathname;
  const asset = /^\/assets\/[\w.-]+\.(?:js|css)$/.test(pathname);
  if (pathname.startsWith("/assets/") && !asset) return response.writeHead(404).end();
  const file = asset ? pathname.slice(1) : "index.html";
  try {
    response.writeHead(200, {
      "Content-Type": { ".js": "text/javascript", ".css": "text/css", ".html": "text/html" }[extname(file)],
    });
    response.end(readFileSync(join(process.cwd(), "dist", file)));
  } catch {
    response.writeHead(404).end();
  }
});

(async () => {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const temp = mkdtempSync(join(tmpdir(), "gbk-intake-target-"));
  const browser = spawn("C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", [
    "--headless=new", "--disable-gpu", "--disable-gpu-compositing", "--in-process-gpu",
    "--remote-debugging-port=0", "--no-first-run", "--disable-background-networking",
    "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1", "--user-data-dir=" + temp,
  ], { stdio: ["ignore", "ignore", "inherit"], windowsHide: true });
  const timeout = setTimeout(() => { browser.kill(); process.exit(1); }, 120000);
  let ws;

  try {
    let endpoint;
    for (let i = 0; i < 60 && !endpoint; i++) {
      try { endpoint = readFileSync(join(temp, "DevToolsActivePort"), "utf8").trim().split(/\r?\n/); } catch { await pause(100); }
    }
    assert.ok(endpoint, "Edge did not open its debugging socket");
    ws = new WebSocket("ws://127.0.0.1:" + endpoint[0] + endpoint[1]);
    await new Promise((resolve, reject) => {
      ws.addEventListener("open", resolve);
      ws.addEventListener("error", reject);
    });
    const pending = new Map();
    let sequence = 0;
    ws.addEventListener("message", (event) => {
      const data = JSON.parse(event.data);
      const callback = pending.get(data.id);
      if (callback) {
        pending.delete(data.id);
        callback(data);
      }
    });
    const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
      const id = ++sequence;
      pending.set(id, (result) => result.error ? reject(Error(JSON.stringify(result.error))) : resolve(result.result));
      ws.send(JSON.stringify({ id, method, params, sessionId }));
    });
    const { targetId } = (await send("Target.getTargets")).targetInfos.find((target) => target.type === "page");
    const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
    const call = (method, params) => send(method, params, sessionId);
    const evaluate = async (expression) => (await call("Runtime.evaluate", {
      expression, returnByValue: true,
    })).result.value;
    const wait = async (expression) => {
      for (let i = 0; i < 120; i++) {
        if (await evaluate(expression)) return true;
        await pause(50);
      }
      return false;
    };
    const capture = async (name, width = 1440, height = 900) => {
      await call("Emulation.setDeviceMetricsOverride", {
        width, height, deviceScaleFactor: 1, mobile: width === 390,
      });
      await pause(180);
      const image = await call("Page.captureScreenshot", { format: "png" });
      writeFileSync(join(report, `${name}-${width}x${height}.png`), Buffer.from(image.data, "base64"));
    };

    await call("Page.enable");
    await call("Page.addScriptToEvaluateOnNewDocument", { source: `(() => {
      const fixture = window.__patientIntakeFixture = {
        patientId: 4201, visitId: 2301, queueEntryId: 801, staffId: 3,
        patientName: "Synthetic Intake Patient", mode: "WAITING", claimWrites: [], requests: [],
      };
      const realFetch = window.fetch;
      const additionalRows = Array.from({length: 20}, (_, index) => ({
        queueEntryId: 900 + index, patientVisitId: 500 + index, patientId: 600 + index,
        patientName: "Synthetic Queue Patient " + String(index + 1).padStart(2, "0"),
        patientAge: 38, patientGender: "Other", patientMobile: "9000000000",
        assignedDoctorId: 8, assignedDoctorName: "Synthetic Doctor",
        checkedInAt: "2026-12-11T09:00:00", emergencyPriority: index < 3,
        emergencyNote: null, status: "WAITING", claimedByStaffId: null,
        claimedAt: null, waitingSeconds: 1800 - index * 30,
      }));
      const targetRow = () => ({
        queueEntryId: fixture.queueEntryId, patientVisitId: fixture.visitId, patientId: fixture.patientId,
        patientName: fixture.patientName, patientAge: 45, patientGender: "Other", patientMobile: "9000000000",
        assignedDoctorId: 8, assignedDoctorName: "Synthetic Doctor",
        checkedInAt: "2026-12-11T09:30:00", emergencyPriority: false,
        emergencyNote: null,
        status: ["WAITING", "QUEUE_UNAVAILABLE", "CONTEXT_UNAVAILABLE"].includes(fixture.mode)
          ? "WAITING" : fixture.mode === "HANDED_OFF" ? "HANDED_OFF" : "CLAIMED",
        claimedByStaffId: fixture.mode === "OTHER_NURSE" ? 99
          : ["WAITING", "QUEUE_UNAVAILABLE", "CONTEXT_UNAVAILABLE", "HANDED_OFF"].includes(fixture.mode) ? null : fixture.staffId,
        claimedAt: ["WAITING", "QUEUE_UNAVAILABLE", "CONTEXT_UNAVAILABLE", "HANDED_OFF"].includes(fixture.mode)
          ? null : "2026-12-11T09:35:00",
        waitingSeconds: 0,
      });
      const queueRows = () => fixture.mode === "HANDED_OFF" || fixture.mode === "STALE"
        ? additionalRows
        : [...additionalRows, targetRow()];

      window.fetch = async (input, init) => {
        const url = new URL(input, location.href);
        const path = url.pathname;
        const method = init?.method || "GET";
        fixture.requests.push({path, method});
        if (path === "/api/auth/staff/csrf") return Response.json({csrfToken: "mock"});
        if (path === "/api/auth/staff/refresh") return Response.json({
          accessToken: "mock", email: "nurse@example.invalid", roles: ["RECEPTION", "NURSE"],
        });
        if (path === "/api/staff/me") return Response.json({
          staffId: fixture.staffId, fullName: "Synthetic Test Nurse",
          email: "nurse@example.invalid", roles: ["RECEPTION", "NURSE"],
        });
        if (path === "/api/reception/doctors") return Response.json([
          {doctorId: 8, fullName: "Synthetic Doctor", specialization: "General Medicine", enabled: true},
        ]);
        if (path === "/api/reception/queue-summary") return Response.json({waitingForNursing: 20, emergencyWaiting: 3});
        if (path === "/api/reception/patients/directory" || path === "/api/reception/patients/search") {
          return Response.json({records: [], totalRegistered: 0});
        }
        if (path === "/api/reception/patients/phone" || path === "/api/reception/patients") return Response.json([]);
        if (path === "/api/reception/check-ins" && method === "POST") return Response.json({
          patientId: fixture.patientId, patientName: fixture.patientName, visitId: fixture.visitId,
          visitNumber: 1, encounterType: "NEW", assignedDoctorId: 8,
          assignedDoctorName: "Synthetic Doctor", visitDate: "2026-12-11",
          emergencyPriority: false, sourceFollowUpId: null, nursingQueueStatus: "WAITING",
        }, {status: 201});
        if (path === "/api/nursing/queue") {
          if (fixture.mode === "QUEUE_UNAVAILABLE") return Response.json({message: "Synthetic queue unavailable"}, {status: 503});
          return Response.json(queueRows());
        }
        if (path === "/api/nursing/queue/801/claim" && method === "POST") {
          fixture.claimWrites.push({path, visitId: fixture.visitId});
          if (fixture.mode !== "WAITING") return Response.json({message: "Already claimed"}, {status: 409});
          fixture.mode = "CLAIMED_BY_ME";
          return Response.json(targetRow());
        }
        if (path === "/api/nursing/visits/2301/intake-context") {
          if (fixture.mode === "CONTEXT_UNAVAILABLE") return Response.json({message: "Synthetic context unavailable"}, {status: 503});
          if (fixture.mode === "STALE") return Response.json({
            patientVisitId: 2302, queueEntryId: fixture.queueEntryId, status: "WAITING",
            ownedByCurrentNurse: false, patientReportedComplaints: null, handoff: null,
          });
          if (fixture.mode === "VISIT_UNAVAILABLE") return Response.json({message: "Visit unavailable"}, {status: 404});
          const handedOff = fixture.mode === "HANDED_OFF";
          const anotherNurse = fixture.mode === "OTHER_NURSE";
          const claimed = fixture.mode === "CLAIMED_BY_ME" || anotherNurse;
          return Response.json({
            patientVisitId: fixture.visitId, queueEntryId: fixture.queueEntryId,
            status: handedOff ? "HANDED_OFF" : claimed ? "CLAIMED" : "WAITING",
            ownedByCurrentNurse: claimed && !anotherNurse,
            patientReportedComplaints: "Synthetic fixture complaint for intake UX verification.",
            handoff: handedOff ? {
              doctorQueueEntryId: 1801, patientVisitId: fixture.visitId,
              assignedDoctorId: 8, status: "WAITING", handedOffAt: "2026-12-11T10:00:00",
            } : null,
          });
        }
        if (path === "/api/nursing/queue/801/intakes") return Response.json([]);
        return realFetch(input, init);
      };
    })();` });

    await call("Page.navigate", {url: `http://127.0.0.1:${server.address().port}/staff/dashboard?task=check-in&fixtureSession=1`});
    assert.ok(await wait('Boolean(document.querySelector(".reception-workspace"))'));
    await evaluate('[...document.querySelectorAll("button")].find((button) => button.textContent.includes("New patient"))?.click(); true');
    assert.ok(await wait('Boolean(document.querySelector("dialog.reception-drawer[open]"))'));
    await evaluate(`(() => {
      const set = (name, value) => {
        const field = document.querySelector("[name=" + CSS.escape(name) + "]");
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(field, value);
        field.dispatchEvent(new Event("input", {bubbles: true}));
      };
      set("fullName", "Synthetic Intake Patient");
      set("age", "45");
      set("phone", "9000000000");
      set("visitDate", "2026-12-11");
      const gender = document.querySelector("[name=gender]");
      gender.value = "Other"; gender.dispatchEvent(new Event("change", {bubbles: true}));
      const doctor = document.querySelector("[name=doctorId]");
      doctor.value = "8"; doctor.dispatchEvent(new Event("change", {bubbles: true}));
      document.querySelector("dialog.reception-drawer form").requestSubmit();
      return true;
    })()`);
    assert.ok(await wait('Boolean(document.querySelector(".reception-vitals-link"))'), "synthetic check-in should succeed");
    assert.ok(await evaluate('document.querySelector(".reception-success")?.textContent.includes("Visit #1")'));
    await evaluate('document.querySelector(".reception-vitals-link")?.click(); true');
    assert.ok(await wait('Boolean(document.querySelector(".nursing-target") && document.querySelector(".nursing-queue-table"))'));
    assert.equal(await evaluate('document.querySelectorAll(".nursing-queue-table tbody tr").length'), 21);
    assert.equal(await evaluate('document.querySelector(".nursing-queue-table tbody tr:last-child td:nth-child(2)")?.textContent.trim()'), "#2301");
    assert.equal(await evaluate('document.querySelectorAll(".nursing-queue-table tr.is-target").length'), 1);
    assert.ok(await evaluate('document.querySelector(".nursing-queue-table tbody tr:first-child")?.textContent.includes("Emergency")'));
    assert.ok(await evaluate('document.querySelector(".nursing-target")?.textContent.includes("Visit #2301")'));
    assert.equal(await evaluate('window.__patientIntakeFixture.requests.filter(({path,method})=>path.endsWith("/claim") && method==="POST").length'), 0,
      "opening the target view must not claim an encounter");

    const baseline = process.argv.includes("--baseline");
    await capture(baseline ? "before" : "after-context");
    if (baseline) {
      assert.equal(await evaluate('Boolean(document.querySelector(".nursing-target button"))'), false,
        "baseline confirms the selected context has no direct intake action");
      console.log("Captured baseline: target visit is last in a 21-row queue; context has no direct action.");
      ws.close();
      return;
    }

    const targetAction = '.nursing-target button';
    assert.equal(await evaluate(`document.querySelector(${JSON.stringify(targetAction)})?.textContent.trim()`), "Start intake");
    const actionVisible = await evaluate(`(() => {
      const rect = document.querySelector(${JSON.stringify(targetAction)}).getBoundingClientRect();
      return rect.top >= 0 && rect.bottom <= innerHeight;
    })()`);
    assert.equal(actionVisible, true, "the target action must be usable without scrolling the long queue");
    await capture("after-context", 390, 844);

    await evaluate('window.__patientIntakeFixture.mode = "QUEUE_UNAVAILABLE"; document.querySelector(".nursing-intro button")?.click(); true');
    assert.ok(await wait('document.querySelector(".nursing-target")?.textContent.includes("queue is unavailable")'));
    assert.equal(await evaluate('Boolean(document.querySelector(".nursing-target button"))'), false);
    assert.equal(await evaluate('window.__patientIntakeFixture.claimWrites.length'), 0);
    await evaluate('window.__patientIntakeFixture.mode = "WAITING"; document.querySelector(".nursing-intro button")?.click(); true');
    assert.ok(await wait('document.querySelector(".nursing-target button")?.textContent.trim() === "Start intake"'));

    await evaluate(`document.querySelector(${JSON.stringify(targetAction)})?.click(); true`);
    assert.ok(await wait('Boolean(document.querySelector(".nursing-intake-panel form"))'), "Start intake should open the vitals form");
    assert.ok(await evaluate('document.querySelector(".nursing-patient-context")?.textContent.includes("Patient #4201")'));
    assert.ok(await evaluate('document.querySelector(".nursing-patient-context")?.textContent.includes("Visit #2301")'));
    assert.ok(await evaluate('document.querySelector(".nursing-complaint")?.textContent.includes("Synthetic fixture complaint")'));
    assert.equal(await evaluate('document.querySelectorAll(".nursing-layout[data-intake-open=true] .nursing-queue-table tr.is-target").length'), 1,
      "the selected encounter must remain a single queue row while intake is focused");
    assert.equal(await evaluate('window.__patientIntakeFixture.claimWrites.length'), 1);
    assert.equal(await evaluate('window.__patientIntakeFixture.claimWrites[0].visitId'), 2301);
    await capture("after-vitals");

    await evaluate('document.querySelector(".nursing-form-actions .nursing-back-button")?.click(); true');
    assert.ok(await wait('Boolean(document.querySelector(".nursing-target button"))'));
    assert.equal(await evaluate(`document.querySelector(${JSON.stringify(targetAction)})?.textContent.trim()`), "Continue intake");
    await evaluate(`document.querySelector(${JSON.stringify(targetAction)})?.click(); true`);
    assert.ok(await wait('Boolean(document.querySelector(".nursing-intake-panel form"))'), "Continue intake should reopen the claimed visit");
    assert.equal(await evaluate('window.__patientIntakeFixture.claimWrites.length'), 1,
      "continuing an encounter owned by this nurse must not issue another claim");

    await evaluate('document.querySelector(".nursing-form-actions .nursing-back-button")?.click(); true');
    await wait('Boolean(document.querySelector(".nursing-target"))');
    await evaluate('window.__patientIntakeFixture.mode = "OTHER_NURSE"; document.querySelector(".nursing-intro button")?.click(); true');
    assert.ok(await wait('document.querySelector(".nursing-target")?.textContent.includes("claimed by another nurse")'));
    assert.equal(await evaluate('Boolean(document.querySelector(".nursing-target button"))'), false);
    assert.equal(await evaluate('window.__patientIntakeFixture.claimWrites.length'), 1,
      "a claim owned by another nurse must not offer or repeat a claim");

    await evaluate('window.__patientIntakeFixture.mode = "HANDED_OFF"; document.querySelector(".nursing-intro button")?.click(); true');
    assert.ok(await wait('document.querySelector(".nursing-target")?.textContent.includes("already been sent to the Doctor")'));
    assert.equal(await evaluate('Boolean(document.querySelector(".nursing-target button"))'), false);

    await evaluate('window.__patientIntakeFixture.mode = "CONTEXT_UNAVAILABLE"; document.querySelector(".nursing-intro button")?.click(); true');
    assert.ok(await wait('document.querySelector(".nursing-target")?.textContent.includes("unavailable in Nursing")'));
    assert.equal(await evaluate('Boolean(document.querySelector(".nursing-target button"))'), false);

    await evaluate('window.__patientIntakeFixture.mode = "STALE"; document.querySelector(".nursing-intro button")?.click(); true');
    assert.ok(await wait('document.querySelector(".nursing-target")?.textContent.includes("unavailable in Nursing")'));
    assert.equal(await evaluate('Boolean(document.querySelector(".nursing-target button"))'), false);

    const claimRequests = await evaluate('window.__patientIntakeFixture.claimWrites');
    assert.deepEqual(claimRequests, [{path: "/api/nursing/queue/801/claim", visitId: 2301}]);
    await capture("after-stale");
    console.log(JSON.stringify({
      result: "passed",
      queueRows: 21,
      targetVisitId: 2301,
      startClaimWrites: 1,
      continueClaimWrites: 0,
      otherNurseDuplicateClaims: 0,
      handoffAndStaleActionsSuppressed: true,
    }));
    ws.close();
  } finally {
    clearTimeout(timeout);
    const exited = new Promise((resolve) => {
      if (browser.exitCode !== null) resolve();
      else browser.once("exit", resolve);
    });
    browser.kill();
    await exited;
    server.close();
    rmSync(temp, {recursive: true, force: true});
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
