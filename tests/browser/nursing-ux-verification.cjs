const { createServer } = require("node:http");
const { spawn } = require("node:child_process");
const { mkdtempSync, readFileSync, mkdirSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join, extname } = require("node:path");
const { setTimeout: pause } = require("node:timers/promises");
const assert = require("node:assert/strict");

const report = join(process.cwd(), "reports", "nursing-handoff-doctor-approval");
const modalReport = join(report, "screenshots");
mkdirSync(report, { recursive: true });
mkdirSync(modalReport, { recursive: true });
const server = createServer((request, response) => {
  const pathname = new URL(request.url, "http://127.0.0.1").pathname;
  const asset = /^\/assets\/[\w.-]+\.(?:js|css)$/.test(pathname);
  const illustration = /^\/illustrations\/[\w.-]+\.(?:svg|webp)$/.test(pathname);
  if (pathname.startsWith("/assets/") && !asset) return response.writeHead(404).end();
  const file = asset || illustration ? pathname.slice(1) : "index.html";
  try {
    response.writeHead(200, { "Content-Type": { ".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".svg": "image/svg+xml", ".webp": "image/webp" }[extname(file)] });
    response.end(readFileSync(join(process.cwd(), "dist", file)));
  } catch { response.writeHead(404).end(); }
});

(async () => {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  const temp = mkdtempSync(join(tmpdir(), "gbk-nursing-ux-"));
  const browser = spawn("C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", [
    "--headless=new", "--disable-gpu", "--disable-gpu-compositing", "--in-process-gpu",
    "--remote-debugging-port=0", "--no-first-run", "--disable-background-networking",
    "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1", "--user-data-dir=" + temp,
  ], { stdio: ["ignore", "ignore", "inherit"], windowsHide: true });
  const timeout = setTimeout(() => { browser.kill(); process.exit(1); }, 120000);
  try {
    let endpoint;
    for (let i = 0; i < 60 && !endpoint; i++) {
      try { endpoint = readFileSync(join(temp, "DevToolsActivePort"), "utf8").trim().split(/\r?\n/); } catch { await pause(100); }
    }
    assert.ok(endpoint, "Chrome did not open its debugging socket");
    const ws = new WebSocket("ws://127.0.0.1:" + endpoint[0] + endpoint[1]);
    await new Promise((resolve, reject) => { ws.addEventListener("open", resolve); ws.addEventListener("error", reject); });
    const pending = new Map(); let seq = 0;
    ws.addEventListener("message", (event) => {
      const data = JSON.parse(event.data); const callback = pending.get(data.id);
      if (callback) { pending.delete(data.id); callback(data); }
    });
    const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
      const id = ++seq; pending.set(id, (result) => result.error ? reject(Error(JSON.stringify(result.error))) : resolve(result.result));
      ws.send(JSON.stringify({ id, method, params, sessionId }));
    });
    const { targetId } = (await send("Target.getTargets")).targetInfos.find((target) => target.type === "page");
    const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
    const call = (method, params) => send(method, params, sessionId);
    const evaluate = async (expression) => (await call("Runtime.evaluate", { expression, returnByValue: true })).result.value;
    const wait = async (expression) => {
      for (let i = 0; i < 120; i++) { if (await evaluate(expression)) return true; await pause(50); }
      return false;
    };
    const capture = async (name, width, height, destination = report) => {
      await call("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: width === 390 });
      await pause(180);
      const image = await call("Page.captureScreenshot", { format: "png" });
      writeFileSync(join(destination, `${name}-${width}x${height}.png`), Buffer.from(image.data, "base64"));
    };

    await call("Page.enable");
    console.log("Browser connected; installing synthetic API fixtures.");
    await call("Page.addScriptToEvaluateOnNewDocument", { source: `(() => {
      window.__nursing = { claimed: false, handedOff: false, saved: null, saves: 0, handoffs: 0, requests: [] };
      const realFetch = window.fetch;
      const visits = [24,27,23,25,26,28,29,30];
      const names = {23:"Asha Rao",24:"Mira Sen",25:"Neel Das",26:"Tara Iyer",27:"Ravi Nair",28:"Lina Roy",29:"Kabir Shah",30:"Noor Ali"};
      const rows = visits.map((visit,index) => ({
        queueEntryId: visit === 23 ? 3 : 100 + visit, patientVisitId: visit,
        patientId: 420 + index, patientName: names[visit],
        patientAge: 34, patientGender: "Other", patientMobile: "9000000000", assignedDoctorId: index === 7 ? null : 8 + index % 2,
        assignedDoctorName: index === 7 ? "" : index % 2 ? "Dr. Meera Iyer" : "Dr. Arjun Reddy",
        checkedInAt: "2026-12-11T09:15:00", emergencyPriority: visit === 24 || visit === 27,
        emergencyNote: null, status: visit === 23 && window.__nursing.claimed ? "CLAIMED" : "WAITING",
        claimedByStaffId: visit === 23 && window.__nursing.claimed ? 3 : null,
        claimedAt: null, waitingSeconds: 900 - index * 60,
      }));
      window.fetch = async (input, init) => {
        const url = new URL(input, location.href), path = url.pathname;
        window.__nursing.requests.push([path, init?.method || "GET"]);
        if (path === "/api/auth/staff/csrf") return Response.json({ csrfToken:"mock" });
        if (path === "/api/auth/staff/refresh") return Response.json({ accessToken:"mock", email:"nurse@example.invalid", roles:["NURSE"] });
        if (path === "/api/staff/me") return Response.json({ staffId:3, fullName:"Test Nurse", email:"nurse@example.invalid", roles:["NURSE"] });
        if (path === "/api/nursing/queue") return Response.json(rows.filter((row) => !(window.__nursing.handedOff && row.patientVisitId === 23)));
        if (path === "/api/nursing/queue/3/claim" && init?.method === "POST") {
          window.__nursing.claimed = true;
          return Response.json({ ...rows.find((row) => row.patientVisitId === 23), status:"CLAIMED", claimedByStaffId:3 });
        }
        if (path === "/api/nursing/visits/23/intake-context") return Response.json({
          patientVisitId:23, queueEntryId:3, status:window.__nursing.claimed ? "CLAIMED" : "WAITING",
          ownedByCurrentNurse:window.__nursing.claimed, patientReportedComplaints:"Synthetic test complaint: headache for 2 days.", handoff:null,
        });
        if (path === "/api/nursing/queue/3/intakes" && init?.method === "POST") {
          window.__nursing.saves++;
          await new Promise((resolve) => setTimeout(resolve, 300));
          const draft = JSON.parse(init.body);
          window.__nursing.saved = { recordId:51, queueEntryId:3, nurseStaffId:3, revision:1, recordState:"DRAFT", recordedAt:"2026-12-11T10:00:00", signedAt:null, bmi:24.2, ...draft };
          return Response.json(window.__nursing.saved);
        }
        if (path === "/api/nursing/queue/3/intakes") return Response.json(window.__nursing.saved ? [window.__nursing.saved] : []);
        if (path === "/api/nursing/queue/3/handoff" && init?.method === "POST") {
          window.__nursing.handoffs++;
          await new Promise((resolve) => setTimeout(resolve, 300));
          window.__nursing.handedOff = true;
          return Response.json({ doctorQueueEntryId:71, patientVisitId:23, assignedDoctorId:8, status:"WAITING", handedOffAt:"2026-12-11T10:01:00" });
        }
        return realFetch(input, init);
      };
    })();` });

    await call("Page.navigate", { url: `http://127.0.0.1:${port}/staff/dashboard?task=opd-queue` });
    console.log("Opened localhost OPD Queue.");
    const appLoaded = await wait('Boolean(document.querySelector(".opd-queue-workspace"))');
    if (!appLoaded) console.log("Rendered text:", await evaluate('document.body.innerText'), "URL:", await evaluate('location.href'));
    assert.ok(appLoaded);
    assert.ok(await wait('Boolean(document.querySelector(".opd-queue-action"))'));
    assert.equal(await evaluate('document.querySelectorAll(".opd-queue-stage").length'), 4, "four OPD lanes remain visible");
    console.log("OPD Board loaded.");
    assert.ok(await evaluate('document.body.innerText.includes("Waiting for Doctor")'));

    await evaluate(`([...document.querySelectorAll(".opd-queue-stage[data-stage=intake] li")]
      .find((item)=>item.textContent.includes("Visit #23"))?.querySelector(".opd-queue-action")?.click(), true)`);
    assert.ok(await wait('Boolean(document.querySelector(".nursing-queue-table"))'));
    console.log("Nursing queue loaded.");
    assert.equal(await evaluate('document.querySelectorAll(".nursing-queue-table tbody tr").length'), 8);
    assert.equal(await evaluate('document.querySelector(".nursing-queue-table tr.is-target td:nth-child(2)")?.textContent.trim()'), "#23");
    assert.ok(await evaluate('document.querySelector(".nursing-queue-table tr.is-target")?.textContent.includes("Start intake")'));
    assert.ok(await evaluate('document.querySelectorAll(".nursing-priority").length >= 2'));
    assert.equal(await evaluate('document.documentElement.scrollWidth > innerWidth'), false, "queue view has no horizontal overflow");

    for (const [width,height] of [[1366,768],[1440,900],[1920,1080],[390,844]]) {
      console.log(`Capturing queue ${width}x${height}`);
      await capture("active-encounters-highlighted", width, height);
      if (width === 390) {
        await evaluate('window.scrollTo(0, window.scrollY + document.querySelector(".nursing-queue-table").getBoundingClientRect().top - 8); true');
        await capture("active-encounters-mobile-table", width, height);
      }
    }
    await evaluate(`(() => { const search=document.querySelector(".nursing-queue-search input");
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(search,"Neel"); search.dispatchEvent(new Event("input",{bubbles:true})); return true; })()`);
    assert.ok(await wait('document.querySelectorAll(".nursing-queue-table tbody tr").length === 1'));
    assert.ok(await evaluate('document.querySelector(".nursing-queue-table tbody tr")?.textContent.includes("Neel Das")'));
    await evaluate(`(() => { const search=document.querySelector(".nursing-queue-search input");
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(search,""); search.dispatchEvent(new Event("input",{bubbles:true})); return true; })()`);
    assert.ok(await wait('document.querySelectorAll(".nursing-queue-table tbody tr").length === 8'));
    await evaluate('document.querySelector(".nursing-queue-table tr.is-target button")?.click(); true');
    assert.ok(await wait('Boolean(document.querySelector(".nursing-intake-panel form"))'));
    assert.ok(await evaluate('document.querySelector(".nursing-patient-context")?.textContent.includes("Visit #23")'));
    assert.ok(await evaluate('document.querySelector(".nursing-complaint")?.textContent.includes("Synthetic test complaint")'));
    assert.ok(await evaluate('document.querySelector(".nursing-form-actions")?.classList.contains("nursing-form-actions")'));
    assert.equal(await evaluate('document.querySelector(".nursing-queue-panel").getBoundingClientRect().width'), 0, "queue sidebar is hidden during intake");
    assert.equal(await evaluate('document.documentElement.scrollWidth > innerWidth'), false, "intake view has no horizontal overflow");
    assert.equal(await evaluate('document.querySelectorAll(".nursing-vital-error").length'), 0, "blank optional measurements are accepted");

    const editMeasurement = async (name, value) => evaluate(`(() => {
      const input=document.querySelector("[name="+CSS.escape(${JSON.stringify(name)})+"]");
      input.focus();
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(input,${JSON.stringify(value)});
      input.dispatchEvent(new Event("input",{bubbles:true})); input.blur(); return true;
    })()`);
    const switchTemperatureUnit = async (unit) => evaluate(`(() => {
      const select=document.querySelector('[aria-label="Temperature unit"]');
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,"value").set.call(select,${JSON.stringify(unit)});
      select.dispatchEvent(new Event("change",{bubbles:true})); return true;
    })()`);
    await evaluate('document.querySelector("[name=bpSystolic]")?.focus(); true');
    await call("Input.insertText", { text:"-1" });
    await call("Input.dispatchKeyEvent", { type:"keyDown", key:"Tab", code:"Tab", windowsVirtualKeyCode:9 });
    await call("Input.dispatchKeyEvent", { type:"keyUp", key:"Tab", code:"Tab", windowsVirtualKeyCode:9 });
    assert.ok(await evaluate('document.querySelector("[name=bpSystolic]")?.getAttribute("aria-invalid") === "true"'),
      "blur displays the inline negative-value error");
    await editMeasurement("bpDiastolic", "80");
    await editMeasurement("weightKg", "70");
    await evaluate('[...document.querySelectorAll(".nursing-form-actions button")].find((button)=>button.textContent.includes("Save intake"))?.click(); true');
    assert.ok(await wait('document.activeElement?.name === "bpSystolic"'), "submission focuses the first invalid field");
    assert.ok(await evaluate('document.querySelector("[name=bpSystolic]")?.getAttribute("aria-invalid") === "true"'));
    assert.ok(await evaluate('document.querySelector("#nursing-bpSystolic-error")?.textContent.includes("Negative")'));
    assert.equal(await evaluate('window.__nursing.saves'), 0, "invalid measurements cannot call Save Draft");
    assert.equal(await evaluate('document.querySelector("[name=weightKg]")?.value'), "70", "other entered values remain intact");

    await editMeasurement("bpSystolic", "190");
    assert.equal(await evaluate('document.querySelector("[name=bpSystolic]")?.getAttribute("aria-invalid")'), "false",
      "plausible but clinically abnormal blood pressure is not flagged as invalid");
    await editMeasurement("bpSystolic", "120");
    await editMeasurement("bpDiastolic", "120");
    assert.ok(await evaluate('document.querySelector("#nursing-bpSystolic-error")?.textContent.includes("greater than diastolic")'));
    await editMeasurement("bpDiastolic", "80");
    assert.equal(await evaluate('document.querySelector("#nursing-bpSystolic-error")'), null, "blood-pressure relationship error clears after correction");
    await editMeasurement("bpSystolic", "300");
    await editMeasurement("bpDiastolic", "200");
    assert.equal(await evaluate('document.querySelector("#nursing-bpSystolic-error")'), null, "inclusive upper blood-pressure limits are accepted");
    await editMeasurement("bpSystolic", "40");
    await editMeasurement("bpDiastolic", "20");
    assert.equal(await evaluate('document.querySelector("#nursing-bpSystolic-error")'), null, "inclusive lower blood-pressure limits are accepted");
    await editMeasurement("bpSystolic", "190");
    await editMeasurement("bpDiastolic", "80");

    await editMeasurement("pulseRate", "80abc");
    assert.ok(await evaluate('document.querySelector("#nursing-pulseRate-error")?.textContent.includes("valid number")'));
    await evaluate('document.querySelector("[name=pulseRate]")?.focus(); document.querySelector("[name=pulseRate]")?.select(); true');
    await call("Input.insertText", { text:"1e9" });
    await evaluate('document.querySelector("[name=pulseRate]")?.blur(); true');
    assert.ok(await evaluate('document.querySelector("#nursing-pulseRate-error")?.textContent.includes("scientific notation")'));
    await editMeasurement("pulseRate", "20");
    assert.equal(await evaluate('document.querySelector("#nursing-pulseRate-error")'), null, "inclusive lower pulse limit is accepted");
    await editMeasurement("pulseRate", "251");
    assert.ok(await evaluate('document.querySelector("#nursing-pulseRate-error")?.textContent.includes("20 to 250")'));
    await editMeasurement("pulseRate", "76");
    assert.equal(await evaluate('document.querySelector("#nursing-pulseRate-error")'), null, "number error clears after correction");

    await editMeasurement("weightKg", "99999999999999999");
    assert.ok(await evaluate('document.querySelector("#nursing-weightKg-error")?.textContent.includes("too many digits")'));
    await editMeasurement("weightKg", "0.49");
    assert.ok(await evaluate('document.querySelector("#nursing-weightKg-error")?.textContent.includes("0.5 to 500")'));
    await editMeasurement("weightKg", "0.5");
    assert.equal(await evaluate('document.querySelector("#nursing-weightKg-error")'), null, "inclusive lower weight limit is accepted");
    await editMeasurement("weightKg", "500");
    assert.equal(await evaluate('document.querySelector("#nursing-weightKg-error")'), null, "inclusive upper weight limit is accepted");
    await editMeasurement("weightKg", "85.123");
    assert.ok(await evaluate('document.querySelector("#nursing-weightKg-error")?.textContent.includes("decimal places")'));
    await editMeasurement("weightKg", "85.12");
    assert.equal(await evaluate('document.querySelector("#nursing-weightKg-error")'), null, "precision error clears after correction");
    await editMeasurement("heightCm", "19.99");
    assert.ok(await evaluate('document.querySelector("#nursing-heightCm-error")?.textContent.includes("20 to 250")'));
    await editMeasurement("heightCm", "20");
    assert.equal(await evaluate('document.querySelector("#nursing-heightCm-error")'), null, "inclusive lower height limit is accepted");
    await editMeasurement("heightCm", "250");
    assert.equal(await evaluate('document.querySelector("#nursing-heightCm-error")'), null, "inclusive upper height limit is accepted");
    await editMeasurement("heightCm", "19.99");
    await evaluate('[...document.querySelectorAll(".nursing-form-actions button")].find((button)=>button.textContent.includes("Save intake"))?.click(); true');
    assert.ok(await wait('document.activeElement?.name === "heightCm"'), "submission opens additional measurements and focuses the invalid field");
    assert.equal(await evaluate('document.querySelector(".nursing-additional-notes")?.open'), true);
    await editMeasurement("heightCm", "170.25");
    assert.equal(await evaluate('document.querySelector("#nursing-heightCm-error")'), null, "height range error clears after correction");
    await editMeasurement("oxygenSaturation", "101");
    assert.ok(await evaluate('document.querySelector("[name=oxygenSaturation]")?.getAttribute("aria-invalid") === "true"'));
    await editMeasurement("oxygenSaturation", "1");
    assert.equal(await evaluate('document.querySelector("[name=oxygenSaturation]")?.getAttribute("aria-invalid")'), "false",
      "inclusive lower oxygen saturation limit is accepted");
    await editMeasurement("oxygenSaturation", "98");
    await editMeasurement("respiratoryRate", "3");
    assert.ok(await evaluate('document.querySelector("#nursing-respiratoryRate-error")?.textContent.includes("4 to 80")'));
    await editMeasurement("respiratoryRate", "80");
    assert.equal(await evaluate('document.querySelector("#nursing-respiratoryRate-error")'), null, "inclusive upper respiratory rate limit is accepted");
    await editMeasurement("respiratoryRate", "81");
    assert.ok(await evaluate('document.querySelector("#nursing-respiratoryRate-error")?.textContent.includes("4 to 80")'));
    await editMeasurement("respiratoryRate", "18");

    await editMeasurement("temperatureC", "113.1");
    assert.ok(await evaluate('document.querySelector("#nursing-temperature-error")?.textContent.includes("77 to 113")'));
    await switchTemperatureUnit("C");
    assert.equal(await evaluate('document.querySelector("[aria-label=\\"Temperature unit\\"]")?.value'), "F",
      "unit cannot switch while the current measurement is invalid");
    await editMeasurement("temperatureC", "98.6");
    assert.equal(await evaluate('document.querySelector("#nursing-temperature-error")'), null, "temperature error clears after correction");
    await editMeasurement("temperatureC", "113");
    assert.equal(await evaluate('document.querySelector("#nursing-temperature-error")'), null, "inclusive upper Fahrenheit limit is accepted");
    await editMeasurement("temperatureC", "98.6");
    await switchTemperatureUnit("C");
    assert.equal(await evaluate('document.querySelector("[name=temperatureC]")?.value'), "37");
    await editMeasurement("temperatureC", "24.99");
    assert.ok(await evaluate('document.querySelector("#nursing-temperature-error")?.textContent.includes("25 to 45")'));
    await editMeasurement("temperatureC", "45");
    assert.equal(await evaluate('document.querySelector("#nursing-temperature-error")'), null, "inclusive upper Celsius limit is accepted");
    await editMeasurement("temperatureC", "37.001");
    assert.ok(await evaluate('document.querySelector("#nursing-temperature-error")?.textContent.includes("decimal places")'));
    await editMeasurement("temperatureC", "37.06");
    await switchTemperatureUnit("F");
    assert.equal(await evaluate('document.querySelector("[name=temperatureC]")?.value'), "98.708",
      "temperature unit switching retains canonical Celsius precision");
    await switchTemperatureUnit("C");
    await editMeasurement("temperatureC", "37.06");

    await editMeasurement("temperatureC", "120");
    await evaluate('[...document.querySelectorAll(".nursing-form-actions button")].find((button)=>button.textContent.includes("Save & Send to Doctor"))?.click(); true');
    assert.equal(await evaluate('Boolean(document.querySelector("[role=dialog]"))'), false, "invalid values cannot open handoff confirmation");
    assert.equal(await evaluate('window.__nursing.saves'), 0, "invalid measurements cannot call Save & Send");
    await editMeasurement("temperatureC", "37.06");
    await switchTemperatureUnit("F");
    await editMeasurement("temperatureC", "98.7");
    await editMeasurement("heightCm", "170");
    await editMeasurement("weightKg", "70");
    for (const [width,height] of [[1366,768],[1440,900],[1920,1080],[390,844]]) await capture("full-width-intake", width, height);

    await evaluate(`(() => {
      const fill=(name,value)=>{const input=document.querySelector("[name="+CSS.escape(name)+"]");
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(input,value); input.dispatchEvent(new Event("input",{bubbles:true}));};
      fill("bpSystolic","120"); fill("bpDiastolic","80"); fill("pulseRate","76"); fill("temperatureC","98.7");
      fill("respiratoryRate","18"); fill("oxygenSaturation","98"); fill("heightCm","170"); fill("weightKg","70");
      for (const [name,value] of [["allergies","Synthetic test: none reported."],["medicationReconciliation","Synthetic test: no current medications."],["nursingNotes","Synthetic workflow verification."]]) {
        const field=document.querySelector("[name="+CSS.escape(name)+"]");
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,"value").set.call(field,value); field.dispatchEvent(new Event("input",{bubbles:true}));
      }
      return true;
    })()`);
    await evaluate('[...document.querySelectorAll(".nursing-form-actions button")].find((button)=>button.textContent.includes("Save & Send to Doctor"))?.click(); true');
    assert.ok(await wait('Boolean(document.querySelector("[role=dialog]"))'));
    assert.ok(await evaluate('document.querySelector(".confirm-dialog--confirmation")?.getAttribute("aria-modal") === "true"'));
    assert.ok(await evaluate('document.querySelector(".confirm-dialog__eyebrow")?.textContent === "NURSING HANDOFF"'));
    assert.ok(await evaluate('document.querySelector(".confirm-dialog__details")?.textContent.includes("Asha Rao")'));
    assert.ok(await evaluate('document.querySelector(".confirm-dialog__details")?.textContent.includes("#23")'));
    assert.ok(await evaluate('document.querySelector(".confirm-dialog__details")?.textContent.includes("Dr. Arjun Reddy")'));
    assert.ok(await evaluate(`(() => {
      const image=document.querySelector(".confirm-dialog__illustration img");
      return image?.complete && image.naturalWidth === 466 && image.naturalHeight === 360
        && image.getAttribute("src") === "/illustrations/nursing-handoff-doctor.webp";
    })()`), "the exact supplied illustration loads at its intrinsic aspect ratio");
    assert.ok(await evaluate('document.querySelector("[role=dialog]")?.getAttribute("aria-labelledby") && document.querySelector("[role=dialog]")?.getAttribute("aria-describedby")'));
    assert.equal(await evaluate('document.activeElement?.className'), "confirm-dialog__cancel", "initial focus is inside the dialog");
    await capture("nursing-handoff-doctor-desktop", 1440, 900, modalReport);
    await capture("nursing-handoff-doctor-mobile", 390, 844, modalReport);

    await call("Input.dispatchKeyEvent", { type:"keyDown", key:"Tab", code:"Tab", windowsVirtualKeyCode:9 });
    await call("Input.dispatchKeyEvent", { type:"keyUp", key:"Tab", code:"Tab", windowsVirtualKeyCode:9 });
    assert.equal(await evaluate('document.activeElement?.className'), "confirm-dialog__confirm", "Tab advances to the confirmation action");
    await call("Input.dispatchKeyEvent", { type:"keyDown", key:"Tab", code:"Tab", windowsVirtualKeyCode:9 });
    await call("Input.dispatchKeyEvent", { type:"keyUp", key:"Tab", code:"Tab", windowsVirtualKeyCode:9 });
    assert.equal(await evaluate('document.activeElement?.className'), "confirm-dialog__cancel", "Tab wraps within the dialog");
    await call("Input.dispatchKeyEvent", { type:"keyDown", key:"Tab", code:"Tab", windowsVirtualKeyCode:9, modifiers:8 });
    await call("Input.dispatchKeyEvent", { type:"keyUp", key:"Tab", code:"Tab", windowsVirtualKeyCode:9, modifiers:8 });
    assert.equal(await evaluate('document.activeElement?.className'), "confirm-dialog__confirm", "Shift+Tab wraps within the dialog");

    await evaluate('document.querySelector(".confirm-dialog__confirm")?.click(); document.querySelector(".confirm-dialog__confirm")?.click(); true');
    assert.ok(await wait('window.__nursing.handoffs === 1'));
    assert.equal(await evaluate('window.__nursing.saves'), 1, "double activation triggers one intake save");
    assert.equal(await evaluate('window.__nursing.handoffs'), 1, "double activation triggers one handoff");
    assert.ok(await evaluate('document.querySelector(".confirm-dialog__confirm")?.disabled'), "confirmation is disabled while the mocked API is pending");
    assert.equal(await evaluate('window.__nursing.handedOff'), false, "success waits for the mocked API response");
    assert.equal(await evaluate('Boolean(document.querySelector(".opd-queue-notice"))'), false, "no success notice appears before API confirmation");
    assert.ok(await wait('Boolean(document.querySelector(".opd-queue-notice"))'));
    assert.ok(await evaluate('document.querySelector(".opd-queue-notice")?.textContent.includes("Patient flow refreshed")'));
    assert.ok(await evaluate('document.querySelectorAll(".opd-queue-stage").length === 4'));
    assert.ok(await evaluate('window.__nursing.handedOff && window.__nursing.saved?.revision === 1 && window.__nursing.saved.temperatureC === 37.06'));

    const writes = await evaluate('window.__nursing.requests.filter(([,method])=>method!=="GET")');
    assert.deepEqual(writes.map(([path]) => path).filter((path) => path !== "/api/auth/staff/refresh"),
      ["/api/nursing/queue/3/claim", "/api/nursing/queue/3/intakes", "/api/nursing/queue/3/handoff"],
      "clinical writes go only to the explicitly mocked claim, save and handoff handlers");
    console.log(JSON.stringify({ result:"passed", queueRows:8, targetVisitId:23, targetClaimedOnlyAfterClick:true,
      intakeSavedToMock:true, mockHandoffReturnedToFlow:true, duplicateConfirmationBlocked:true,
      vitalValidation:true, optionalValuesRemainBlank:true, invalidSaveAndHandoffRequests:0,
      firstInvalidFieldFocused:true, fahrenheitStoredAsCelsius:true,
      keyboardFocusTrapped:true, opdLanes:4, screenshots:11 }));
    ws.close();
  } finally {
    clearTimeout(timeout); browser.kill(); server.close();
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
