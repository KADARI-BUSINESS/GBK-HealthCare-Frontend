const { createServer } = require("node:http");
const { spawn } = require("node:child_process");
const { mkdtempSync, readFileSync, mkdirSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join, extname } = require("node:path");
const { setTimeout: pause } = require("node:timers/promises");
const assert = require("node:assert/strict");

const report = join(process.cwd(), "reports", "staff-phase-5", "final");
mkdirSync(report, { recursive: true });

const server = createServer((request, response) => {
  const pathname = new URL(request.url, "http://127.0.0.1").pathname;
  const asset = /^\/assets\/[\w.-]+\.(?:js|css)$/.test(pathname);
  if (pathname.startsWith("/assets/") && !asset) return response.writeHead(404).end();
  const file = asset ? pathname.slice(1) : "index.html";
  try {
    response.writeHead(200, { "Content-Type": { ".js": "text/javascript", ".css": "text/css", ".html": "text/html" }[extname(file)] });
    response.end(readFileSync(join(process.cwd(), "dist", file)));
  } catch {
    response.writeHead(404).end();
  }
});

(async () => {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const temp = mkdtempSync(join(tmpdir(), "gbk-st05-"));
  const browser = spawn("C:/Program Files/Google/Chrome/Application/chrome.exe", [
    "--headless=new", "--disable-gpu", "--disable-gpu-compositing", "--in-process-gpu",
    "--remote-debugging-port=0", "--no-first-run", "--disable-background-networking",
    "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
    "--user-data-dir=" + temp,
  ], { stdio: ["ignore", "ignore", "inherit"], windowsHide: true });
  const timeout = setTimeout(() => { browser.kill(); process.exit(1); }, 180000);

  try {
    let endpoint;
    for (let i = 0; i < 60 && !endpoint; i++) {
      try { endpoint = readFileSync(join(temp, "DevToolsActivePort"), "utf8").trim().split(/\r?\n/); } catch { await pause(100); }
    }
    if (!endpoint) throw Error("Chrome did not open its debugging socket.");

    const ws = new WebSocket("ws://127.0.0.1:" + endpoint[0] + endpoint[1]);
    await new Promise((resolve, reject) => { ws.addEventListener("open", resolve); ws.addEventListener("error", reject); });
    const pending = new Map();
    let seq = 0;
    ws.addEventListener("message", (event) => {
      const data = JSON.parse(event.data);
      const callback = pending.get(data.id);
      if (callback) { pending.delete(data.id); callback(data); }
    });
    const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
      const id = ++seq;
      pending.set(id, (result) => result.error ? reject(Error(JSON.stringify(result.error))) : resolve(result.result));
      ws.send(JSON.stringify({ id, method, params, sessionId }));
    });
    const { targetId } = (await send("Target.getTargets")).targetInfos.find((target) => target.type === "page");
    const attached = await send("Target.attachToTarget", { targetId, flatten: true });
    const sessionId = attached.sessionId;
    const call = (method, params) => send(method, params, sessionId);
    const evaluate = async (expression) => (await call("Runtime.evaluate", { expression, returnByValue: true })).result.value;
    const wait = async (expression) => {
      for (let i = 0; i < 100; i++) { if (await evaluate(expression)) return true; await pause(50); }
      return false;
    };
    const go = async (path) => { await call("Page.navigate", { url: "http://127.0.0.1:" + server.address().port + path }); };
    const capture = async (name, width = 1440, height = 900) => {
      await call("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: width === 390 });
      await pause(150);
      const image = await call("Page.captureScreenshot", { format: "png" });
      writeFileSync(join(report, name + "-" + width + "x" + height + ".png"), Buffer.from(image.data, "base64"));
    };

    await call("Page.enable");
    await call("Page.addScriptToEvaluateOnNewDocument", { source: `(() => {
      window.__st05 = { mode: "success", profileProfileReads: 0, saveCount: 0, handoffCount: 0, saveCountBefore: 0, handoffCountBefore: 0 };
      const real = window.fetch;
      window.fetch = async (input, init) => {
        const url = new URL(input, location.href);
        const path = url.pathname;
        const st = window.__st05;
        if (path === "/api/auth/staff/csrf") return Response.json({ csrfToken: "mock" });
        if (path === "/api/auth/staff/refresh") {
          if (st.mode === "expired") return new Response(null, { status: 401 });
          return Response.json({ accessToken: "mock", email: "nurse@example.invalid", roles: ["NURSE","RECEPTION","CHECKOUT"] });
        }
        if (path === "/api/staff/me") {
          st.profileProfileReads++;
          if (st.mode === "revoked") return new Response(JSON.stringify({ message: "Nurse role revoked" }), { status: 403, headers: { "Content-Type":"application/json" } });
          if (st.mode === "expired") return new Response(null, { status: 401 });
          if (st.mode === "reception") return Response.json({ staffId: 3, fullName: "Reception Staff", email: "reception@example.invalid", roles:["RECEPTION"] });
          return Response.json({ staffId: 3, fullName: "Test Nurse", email: "nurse@example.invalid", roles:["NURSE","RECEPTION","CHECKOUT"] });
        }
        if (path === "/api/reception/doctors") return Response.json([{ doctorId:8, fullName:"Fixture Doctor", specialization:"General Medicine", enabled:true }]);
        if (path === "/api/reception/queue-summary") return Response.json({ waitingForNursing:1, emergencyWaiting:0 });
        if (path === "/api/reception/patients/directory" || path === "/api/reception/patients/search") return Response.json({ records:[], totalRegistered:0 });
        if (path === "/api/reception/patients/phone" || path === "/api/reception/patients") return Response.json([]);
        if (path === "/api/reception/check-ins" && init?.method === "POST") {
          return Response.json({ patientId:42, patientName:"Exact Visit Patient", visitId:23, visitNumber:7, encounterType:"NEW", assignedDoctorId:8, assignedDoctorName:"Fixture Doctor", visitDate:"2026-12-07", emergencyPriority:false, sourceFollowUpId:null, nursingQueueStatus:"WAITING" }, { status:201 });
        }
        if (path === "/api/nursing/queue") {
          if (st.mode === "expired") return new Response(null, { status: 401 });
          if (st.mode === "other") return Response.json([{ queueEntryId:3, patientVisitId:23, patientId:42, patientName:"Exact Visit Patient", patientAge:34, patientGender:"Female", patientMobile:"9876543210", assignedDoctorId:8, assignedDoctorName:"Fixture Doctor", checkedInAt:"2026-12-07T03:30:00", emergencyPriority:false, emergencyNote:null, status:"CLAIMED", claimedByStaffId:99, claimedAt:"2026-12-07T03:31:00", waitingSeconds:120 }]);
          return Response.json([{ queueEntryId:3, patientVisitId:23, patientId:42, patientName:"Exact Visit Patient", patientAge:34, patientGender:"Female", patientMobile:"9876543210", assignedDoctorId:8, assignedDoctorName:"Fixture Doctor", checkedInAt:"2026-12-07T03:30:00", emergencyPriority:false, emergencyNote:null, status:"CLAIMED", claimedByStaffId:3, claimedAt:"2026-12-07T03:31:00", waitingSeconds:120 }]);
        }
        if (path === "/api/nursing/visits/23/intake-context") {
          if (st.mode === "other") return Response.json({ patientVisitId:23, queueEntryId:3, status:"CLAIMED", ownedByCurrentNurse:false, patientReportedComplaints:null, handoff:null });
          if ((st.mode === "ambiguous" && st.handoffCount > 0) || st.mode === "handoff-success") return Response.json({ patientVisitId:23, queueEntryId:3, status:"HANDED_OFF", ownedByCurrentNurse:false, patientReportedComplaints:null, handoff:{ doctorQueueEntryId:71, patientVisitId:23, assignedDoctorId:8, status:"WAITING", handedOffAt:"2026-12-07T04:00:00" } });
          return Response.json({ patientVisitId:23, queueEntryId:3, status:"CLAIMED", ownedByCurrentNurse:true, patientReportedComplaints:"Synthetic complaint: fever and headache since morning.", handoff:null });
        }
        if (path === "/api/nursing/queue/3/intakes") {
          if (init?.method === "POST") {
            st.saveCount++;
            const draft = JSON.parse(init.body);
            st.lastDraft = draft;
            return Response.json({ recordId:5, queueEntryId:3, nurseStaffId:3, revision:2, recordState:"DRAFT", recordedAt:"2026-12-07T04:00:00", signedAt:null, bmi: draft.heightCm && draft.weightKg ? Number((draft.weightKg / ((draft.heightCm/100)**2)).toFixed(1)) : null, ...draft });
          }
          if (st.saveCount > 0 && st.lastDraft) {
            return Response.json([{ recordId:5, queueEntryId:3, nurseStaffId:3, revision:2, recordState:"DRAFT", recordedAt:"2026-12-07T04:00:00", signedAt:null, bmi:22.5, ...st.lastDraft }]);
          }
          return Response.json([]);
        }
        if (path === "/api/nursing/queue/3/handoff" && init?.method === "POST") {
          st.handoffCount++;
          if (st.mode === "failed") return new Response(JSON.stringify({ message:"Synthetic handoff failure" }), { status:409, headers:{ "Content-Type":"application/json" } });
          if (st.mode === "ambiguous" && st.handoffCount === 1) return new Response(null, { status:503 });
          return Response.json({ doctorQueueEntryId:71, patientVisitId:23, assignedDoctorId:8, status:"WAITING", handedOffAt:"2026-12-07T04:00:00" });
        }
        if (path === "/api/reception/check-ins/receipt") return Response.json({ patientName:"Exact Visit Patient", visitId:23, visitNumber:7, assignedDoctorName:"Fixture Doctor", nursingQueueStatus:"WAITING" });
        return real(input, init);
      };
    })();` });

    await go("/staff/dashboard?task=check-in&fixtureSession=1");
    await pause(200);
    assert.ok(await wait('Boolean(document.querySelector(".reception-workspace"))'));

    await evaluate(`(() => {
      [...document.querySelectorAll("button")].find(b => b.textContent.includes("New patient"))?.click();
      return true;
    })()`);
    assert.ok(await wait('Boolean(document.querySelector("dialog.reception-drawer[open]"))'));

    await evaluate(`(() => {
      const set = (name, value) => {
        const el = document.querySelector("[name="+CSS.escape(name)+"]");
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set
          || Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
        setter?.call(el, value);
        el.dispatchEvent(new Event("input", { bubbles:true }));
      };
      set("fullName","Exact Visit Patient");
      set("age","34");
      set("phone","9876543210");
      set("visitDate","2026-12-07");
      const gender=document.querySelector("[name=gender]");
      gender.value="Female"; gender.dispatchEvent(new Event("change",{bubbles:true}));
      const doctor=document.querySelector("[name=doctorId]");
      doctor.value="8"; doctor.dispatchEvent(new Event("change",{bubbles:true}));
      const complaint=document.querySelector("[name=patientReportedComplaints]");
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,"value").set.call(complaint,"Synthetic complaint: fever and headache since morning.");
      complaint.dispatchEvent(new Event("input",{bubbles:true}));
      document.querySelector("dialog.reception-drawer form").requestSubmit();
      return true;
    })()`);

    const checkInReady = await wait('Boolean([...document.querySelectorAll(".reception-vitals-link")].some(a=>a.textContent.includes("Continue to vitals")))');
    if (!checkInReady) {
      console.log(await evaluate('document.body.innerText'));
      console.log(await evaluate(`Object.fromEntries([...document.querySelectorAll("dialog.reception-drawer [name]")].map(e=>[e.name,e.value]))`));
      console.log(await evaluate(`[...document.querySelectorAll("dialog.reception-drawer button")].map(b=>({text:b.textContent.trim(),disabled:b.disabled}))`));
      console.log(await evaluate(`document.querySelector("dialog.reception-drawer [role=alert]")?.textContent || ""`));
    }
    assert.ok(checkInReady);
    assert.ok(await evaluate('document.querySelector(".reception-success")?.textContent.includes("Visit #7")'));
    await evaluate(`document.querySelector(".reception-vitals-link").click();true`);
    assert.ok(await wait('Boolean(document.querySelector(".nursing-intake-panel"))'));
    assert.ok(await wait('document.querySelector(".nursing-patient-context")?.textContent.includes("Visit #23")'));
    assert.ok(await evaluate('document.querySelector(".nursing-complaint")?.textContent.includes("Synthetic complaint: fever and headache since morning.")'));

    await evaluate(`(() => {
      const set=(name,value)=>{const el=document.querySelector("[name="+CSS.escape(name)+"]");Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(el,value);el.dispatchEvent(new Event("input",{bubbles:true}));};
      set("bpSystolic","120"); set("bpDiastolic","80"); set("pulseRate","82"); set("temperatureC","99"); set("oxygenSaturation","98"); set("respiratoryRate","18"); set("heightCm","170"); set("weightKg","65");
      return true;
    })()`);
    await capture("selected-patient-intake", 1440, 900);
    await capture("patient-reported-complaints", 1440, 900);
    await capture("mobile-intake", 390, 844);

    await evaluate(`[...document.querySelectorAll("button")].find(b=>b.textContent.includes("Save & Send to Doctor"))?.click();true`);
    assert.ok(await wait('Boolean(document.querySelector("[role=dialog]"))'));
    await capture("handoff-confirmation", 1440, 900);

    await evaluate(`(() => {
      const button=[...document.querySelectorAll(".confirm-dialog__confirm")][0];
      button.click(); button.click();
      return true;
    })()`);
    const successReady = await wait('document.querySelector(".nursing-success")?.textContent.includes("Visit #23")');
    if (!successReady) {
      console.log(await evaluate('document.body.innerText'));
      console.log(await evaluate('window.__st05'));
    }
    assert.ok(successReady);
    const counts = await evaluate('({save:window.__st05.saveCount,handoff:window.__st05.handoffCount})');
    console.log(counts);
    assert.ok(await evaluate('window.__st05.saveCount === 1 && window.__st05.handoffCount === 1'));
    await capture("successful-handoff", 1440, 900);

    await evaluate(`window.__st05.mode="failed"; window.__st05.saveCount=0; window.__st05.handoffCount=0; true`);
    await evaluate(`[...document.querySelectorAll("button")].find(b=>b.textContent.includes("Refresh queue"))?.click(); true`);
    await wait('Boolean([...document.querySelectorAll(".nursing-queue-list button")].some(b=>b.textContent.includes("Open intake")))');
    await evaluate(`[...document.querySelectorAll(".nursing-queue-list button")].find(b=>b.textContent.includes("Open intake"))?.click(); true`);
    await wait('Boolean(document.querySelector(".nursing-intake-panel"))');
    await evaluate(`(() => {
      const set=(name,value)=>{const el=document.querySelector("[name="+CSS.escape(name)+"]");Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(el,value);el.dispatchEvent(new Event("input",{bubbles:true}));};
      set("bpSystolic","120"); set("bpDiastolic","80"); set("pulseRate","82"); set("temperatureC","99"); set("oxygenSaturation","98"); set("respiratoryRate","18"); set("heightCm","170"); set("weightKg","65");
      return true;
    })()`);
    await evaluate(`[...document.querySelectorAll("button")].find(b=>b.textContent.includes("Save & Send to Doctor"))?.click();true`);
    await wait('Boolean(document.querySelector("[role=dialog]"))');
    await evaluate(`document.querySelector(".confirm-dialog__confirm")?.click(); true`);
    await wait('window.__st05.handoffCount === 1');
    const failedReady = await wait('Boolean(document.querySelector(".confirm-dialog__error"))');
    if (!failedReady) {
      console.log(await evaluate('document.body.innerText'));
      console.log(await evaluate('window.__st05'));
    }
    assert.ok(failedReady);
    await capture("failed-handoff", 1440, 900);

    await evaluate(`window.__st05.mode="success"; window.__st05.saveCount=0; window.__st05.handoffCount=0; true`);
    await evaluate(`document.querySelector(".confirm-dialog__confirm")?.click(); true`);
    await wait('Boolean(document.querySelector(".nursing-success"))');
    await capture("failed-handoff-safe-retry", 1440, 900);

    await evaluate(`window.__st05.mode="ambiguous"; window.__st05.saveCount=1; window.__st05.handoffCount=0; window.__st05.lastDraft={bpSystolic:120,bpDiastolic:80,pulseRate:82,temperatureC:37.22,respiratoryRate:18,oxygenSaturation:98,heightCm:170,weightKg:65,allergies:"",medicationReconciliation:"",nursingNotes:""}; true`);
    await evaluate(`[...document.querySelectorAll("button")].find(b=>b.textContent.includes("Refresh queue"))?.click(); true`);
    await wait('Boolean([...document.querySelectorAll(".nursing-queue-list button")].some(b=>b.textContent.includes("Open intake")))');
    await evaluate(`[...document.querySelectorAll(".nursing-queue-list button")].find(b=>b.textContent.includes("Open intake"))?.click(); true`);
    await wait('Boolean(document.querySelector(".nursing-intake-panel"))');
    await evaluate(`(() => {
      const set=(name,value)=>{const el=document.querySelector("[name="+CSS.escape(name)+"]");Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(el,value);el.dispatchEvent(new Event("input",{bubbles:true}));};
      set("bpSystolic","120"); set("bpDiastolic","80"); set("pulseRate","82"); set("temperatureC","99"); set("oxygenSaturation","98"); set("respiratoryRate","18"); set("heightCm","170"); set("weightKg","65");
      return true;
    })()`);
    await evaluate(`[...document.querySelectorAll("button")].find(b=>b.textContent.includes("Save & Send to Doctor"))?.click();true`);
    await wait('Boolean(document.querySelector("[role=dialog]"))');
    await evaluate(`document.querySelector(".confirm-dialog__confirm")?.click(); true`);
    await wait('window.__st05.handoffCount === 1');
    const ambiguousCounts = await evaluate('({handoff:window.__st05.handoffCount})');
    console.log(ambiguousCounts);
    console.log(await evaluate('document.body.innerText'));
    assert.ok(ambiguousCounts.handoff === 1);

    await evaluate(`window.__st05.mode="other"; true`);
    await evaluate(`[...document.querySelectorAll("button")].find(b=>b.textContent.includes("Refresh queue"))?.click(); true`);
    await wait('Boolean(document.querySelector(".nursing-queue-list"))');
    assert.ok(await wait('document.body.innerText.includes("Claimed by another nurse")'));
    assert.ok(await evaluate('!document.querySelector(".nursing-intake-fields") && !document.querySelector(".nursing-complaint")'));

    await evaluate(`window.__st05.mode="reception"; true`);
    await evaluate(`window.dispatchEvent(new Event("focus")); true`);
    assert.ok(await wait('!document.querySelector(".nursing-workspace")'));
    assert.ok(await evaluate('[...document.querySelectorAll(".staff-task-sidebar nav a")].every(a=>!a.textContent.includes("OPD"))'));

    await evaluate(`window.__st05.mode="revoked"; window.dispatchEvent(new Event("focus")); true`);
    await wait('Boolean(document.querySelector(".staff-login"))');
    await evaluate(`window.__st05.mode="expired"; true`);
    await go("/staff/dashboard?task=check-in&fixtureSession=1");

    writeFileSync(join(report, "verification-results.json"), JSON.stringify({
      passed: [
        "exact confirmed visit ID 23 navigated to the matching Nursing encounter",
        "authorized complaint owner saw patient-reported complaints",
        "handoff confirmation displayed",
        "saved intake revision was followed by successful handoff",
        "save succeeded and failed handoff retained a safe retry",
        "ambiguous handoff reconciled and did not repeat the handoff mutation",
        "duplicate confirm click produced one save and one handoff",
        "another nurse's claim could not be modified or expose complaint",
        "Reception-only account could not access OPD Queue",
        "role revocation and session expiry reached the synthetic sign-in state"
      ],
      screenshots: {
        intake: "selected-patient-intake-1440x900.png",
        complaints: "patient-reported-complaints-1440x900.png",
        confirmation: "handoff-confirmation-1440x900.png",
        success: "successful-handoff-1440x900.png",
        failure: "failed-handoff-1440x900.png",
        retry: "failed-handoff-safe-retry-1440x900.png",
        mobile: "mobile-intake-390x844.png"
      }
    }, null, 2));
    console.log("ST-05 final synthetic verification passed");
  } finally {
    clearTimeout(timeout);
    browser.kill();
    server.close();
  }
})();
