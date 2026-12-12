import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { extname, join, resolve, sep } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const root = resolve(process.argv[2] ?? 'prototypes/premium-anatomy/dist');
const output = resolve(process.argv[3] ?? 'reports/premium-anatomy-phase-2');
const rawRun = process.argv.includes('--raw');
const defaultGpu = process.argv.includes('--default-gpu');
const noWebgl = process.argv.includes('--no-webgl');
const measureOnly = rawRun || process.argv.includes('--measure-only');
const phase3 = process.argv.includes('--phase3');
const phase4 = process.argv.includes('--phase4');
const modelVersion = phase4 ? 'Phase 4' : phase3 ? 'Phase 3' : 'Phase 2';
const mode = process.argv.includes('--performance') ? 'performance' : 'quality';
const heartOnly = phase4 || process.argv.includes('--heart-only');
const statsName = process.argv.find(arg => arg.startsWith('--results='))?.slice(10) ?? (rawRun ? 'performance-raw.json' : 'performance.json');
const entry = '/prototypes/premium-anatomy/index.html';
const organs = ['heart', 'brain', 'lungs', 'knee'];
const sizes = {
  desktop: { width: 1600, height: 1000, deviceScaleFactor: 1, mobile: false },
  mobile: { width: 390, height: 844, deviceScaleFactor: 2, mobile: true },
};
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.glb': 'model/gltf-binary', '.webp': 'image/webp' };
const requests = [];
let failGlbs = false;
await mkdir(output, { recursive: true });
const server = createServer(async (request, response) => {
  const path = new URL(request.url, 'http://127.0.0.1').pathname;
  requests.push(path);
  const file = resolve(root, '.' + path);
  if (!file.startsWith(root + sep) || (failGlbs && extname(file) === '.glb')) return response.writeHead(404).end();
  try {
    const data = await readFile(file);
    response.writeHead(200, { 'Content-Type': types[extname(file)] ?? 'application/octet-stream',
      'Content-Length': data.length, 'Cache-Control': 'no-store' });
    response.end(data);
  } catch {
    response.writeHead(404).end();
  }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const temp = await mkdtemp(join(tmpdir(), 'gbk-anatomy-browser-'));
const chromium = process.env.GBK_ANATOMY_CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const browser = spawn(chromium, [
  '--headless=new', '--remote-debugging-port=0', '--no-first-run', '--disable-background-networking',
  '--disable-sync', '--disable-component-update', '--no-proxy-server',
  '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
  ...(noWebgl ? ['--disable-webgl'] : []),
  ...(defaultGpu ? [] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']), '--user-data-dir=' + temp,
], { stdio: 'ignore', windowsHide: true });
const timeout = setTimeout(() => { browser.kill(); process.exit(1); }, 240000);
let socket;
try {
  let endpoint;
  for (let i = 0; i < 100 && !endpoint; i++) {
    try { endpoint = (await readFile(join(temp, 'DevToolsActivePort'), 'utf8')).trim().split(/\r?\n/); }
    catch { await delay(100); }
  }
  assert.ok(endpoint, 'Chrome debugging endpoint');
  socket = new WebSocket('ws://127.0.0.1:' + endpoint[0] + endpoint[1]);
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve);
    socket.addEventListener('error', reject);
  });
  let serial = 0;
  const pending = new Map();
  const errors = [];
  socket.addEventListener('message', event => {
    const message = JSON.parse(event.data);
    if (message.id) {
      const { resolve, reject } = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) reject(Error(message.error.message));
      else resolve(message.result);
    }
    if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails.text);
    if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') {
      errors.push(message.params.args.map(arg => arg.value ?? arg.description).join(' '));
    }
  });
  const rpc = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    pending.set(++serial, { resolve, reject });
    socket.send(JSON.stringify({ id: serial, method, params, sessionId }));
  });
  const { targetId } = (await rpc('Target.getTargets')).targetInfos.find(target => target.type === 'page');
  const { sessionId } = await rpc('Target.attachToTarget', { targetId, flatten: true });
  const call = (method, params) => rpc(method, params, sessionId);
  await call('Runtime.enable');
  await call('Page.enable');
  await call('Page.addScriptToEvaluateOnNewDocument', { source: `
    window.__anatomyAnimationCallbacks = 0;
    const raf = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = callback => raf(time => {
      window.__anatomyAnimationCallbacks++;
      callback(time);
    });
  ` });
  const evaluate = async expression => {
    const result = await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
    if (result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
    return result.result.value;
  };
  const base = 'http://127.0.0.1:' + server.address().port + entry;
  const wait = async expression => {
    for (let i = 0; i < 280; i++) {
      try { if (await evaluate(expression)) return; } catch { /* Pending navigation. */ }
      await delay(50);
    }
    throw Error('Timed out: ' + expression);
  };
  async function load(organ, version = modelVersion, open = true) {
    const query = new URLSearchParams({ organ, version, mode, ...(open ? { open: '1' } : {}), ...(phase3 ? { profile: '1' } : {}) });
    await call('Page.navigate', { url: base + '?' + query });
    await wait('location.search === ' + JSON.stringify('?' + query) + ' && !!document.querySelector("h1")');
    if (open) await wait('document.querySelector("[data-model-state]")?.dataset.modelState === "ready"');
  }

  async function capture(name, clipToModel = false) {
    let clip;
    if (clipToModel) {
      clip = await evaluate(`(() => {
        for (const buttons of document.querySelectorAll('.camera-tools, .heart-views')) buttons.style.visibility = 'hidden';
        const { x,y,width,height } = document.querySelector('.viewport').getBoundingClientRect();
        return { x,y,width,height,scale:1 };
      })()`);
    }
    const { data } = await call('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, ...(clip ? { clip } : {}) });
    await writeFile(join(output, name + '.png'), Buffer.from(data, 'base64'));
  }

    const { gpu } = await rpc('SystemInfo.getInfo');
  const results = {
    browser: await rpc('Browser.getVersion'), rendererMode: mode, forcedSwiftShader: !defaultGpu,
    gpu: {
      devices: gpu.devices.map(({ vendorString, deviceString, driverVersion }) => ({ vendorString, deviceString, driverVersion })),
      glRenderer: gpu.auxAttributes?.glRenderer,
      glVendor: gpu.auxAttributes?.glVendor,
      webgl: gpu.featureStatus?.webgl,
      webgl2: gpu.featureStatus?.webgl2,
    },
    profiles: sizes, rows: [], checks: [],
  };
  const click = label => evaluate(`Array.from(document.querySelectorAll('button')).find(button => button.textContent === ${JSON.stringify(label)}).click()`);
  await writeFile(join(output, statsName), JSON.stringify(results, null, 2) + '\n');
  if (noWebgl) {
    await call('Emulation.setDeviceMetricsOverride', sizes.desktop);
    await load('heart', modelVersion, false);
    await evaluate(`Array.from(document.querySelectorAll('button')).find(button => button.textContent === 'Open 3D comparison').click()`);
    await wait(`document.querySelector('[data-model-state]')?.dataset.modelState === 'error' &&
      document.querySelector('[role=alert] img')?.naturalWidth > 0`);
    results.checks.push('WebGL disabled: static preview appears and the comparison page stays usable');
  }
  for (const [profile, size] of noWebgl ? [] : Object.entries(sizes)) {
    await call('Emulation.setDeviceMetricsOverride', size);
    await call('Emulation.setTouchEmulationEnabled', { enabled: size.mobile, maxTouchPoints: size.mobile ? 5 : 1 });
    if (!measureOnly && profile === 'desktop') {
      const initial = requests.length;
      await load('heart', modelVersion, false);
      await delay(350);
      assert.equal(requests.slice(initial).filter(path => /\.glb$|\/Viewer-/.test(path)).length, 0);
      results.checks.push('No GLB or viewer chunk before opening');
    }
    for (const organ of heartOnly ? ['heart'] : organs) {
      const initial = requests.length;
      await load(organ);
      const metrics = await evaluate('JSON.parse(document.querySelector(".surface").dataset.metrics)');
      const resourceFetchMs = await evaluate(`(() => {
        const files = performance.getEntriesByType('resource').filter(entry => entry.name.endsWith('.glb'));
        return Math.round(Math.max(...files.map(file=>file.responseEnd)) - Math.min(...files.map(file=>file.fetchStart)));
      })()`);
      assert.ok(metrics.triangles > 1000 && metrics.bytes > 20000);
      assert.equal(requests.slice(initial).filter(path => /\.glb$/.test(path)).length, organ === 'heart' || organ === 'knee' ? 2 : 1);
      assert.ok(await evaluate('document.documentElement.scrollWidth <= innerWidth'));
      if (!measureOnly) await capture(profile + '-' + organ + (phase4 ? '-phase4' : phase3 ? '-phase3' : '-phase2'), profile === 'desktop' && !phase4);
      const stationaryBefore = await evaluate('Number(document.querySelector(".surface").dataset.frames)');
      const idleRafBefore = await evaluate('window.__anatomyAnimationCallbacks');
      await delay(180);
      const idleFrames = await evaluate('Number(document.querySelector(".surface").dataset.frames)') - stationaryBefore;
      const idleAnimationCallbacks = await evaluate('window.__anatomyAnimationCallbacks') - idleRafBefore;
      await evaluate(`Array.from(document.querySelectorAll('.toggle input')).at(-1).click()`);
      await delay(400);
      const frames = await evaluate(`new Promise(resolve => {
        const host = document.querySelector('.surface');
        const initial = Number(host.dataset.frames);
        const commits = Number(document.querySelector('.workspace').dataset.reactCommits ?? 0);
        const start = performance.now();
        const durations = [];
        let previous = start;
        function sample(now) {
          durations.push(now - previous);
          previous = now;
          if (now - start < 2200) return requestAnimationFrame(sample);
          durations.sort((a,b) => a-b);
          resolve({ fps: +((Number(host.dataset.frames) - initial) * 1000 / (now-start)).toFixed(1),
            p95FrameMs: +durations[Math.floor(durations.length * .95)].toFixed(1), sampleMs: Math.round(now-start), motionPixelRatio: Number(host.dataset.activePixelRatio), rotationReactCommits: document.querySelector('.workspace').dataset.reactCommits ? Number(document.querySelector('.workspace').dataset.reactCommits) - commits : null });
        }
        requestAnimationFrame(sample);
      })`);
      assert.ok(frames.fps > 0);
      results.rows.push({ profile, organ, idleFrames, idleAnimationCallbacks, resourceFetchMs, ...metrics, ...frames });
      await writeFile(join(output, statsName), JSON.stringify(results, null, 2) + '\n');
      if (!measureOnly && phase4) {
        await evaluate(`Array.from(document.querySelectorAll('.toggle input')).at(-1).click()`);
        if (profile === 'desktop') await call('Emulation.setDeviceMetricsOverride', { ...size, deviceScaleFactor: 2 });
        const requestCount = requests.length;
        await evaluate(`window.__reviewCanvas = document.querySelector('.surface canvas')`);
        for (const view of profile === 'desktop' ? ['Front', 'Side', 'Rear', 'Tissue detail'] : ['Front', 'Side', 'Rear']) {
          const frame = await evaluate('Number(document.querySelector(".surface").dataset.frames)');
          await click(view);
          await wait('Number(document.querySelector(".surface").dataset.frames) > ' + frame);
          if (view !== 'Tissue detail') assert.ok(await evaluate('Number(document.querySelector(".surface").dataset.homeCoverage) < .90'));
          if (profile === 'desktop') {
            await wait('document.querySelector(".surface canvas").width / document.querySelector(".surface").clientWidth >= 1.75');
            for (const [name, look] of [['Realistic Anatomy', 'realistic'], ['Educational Anatomy', 'educational'], ['Phase 3 appearance', 'phase3']]) {
              const frame = await evaluate('Number(document.querySelector(".surface").dataset.frames)');
              await click(name);
              if (await evaluate(`document.querySelector('.surface').dataset.heartLook === '${look}'`)) {
                await delay(70);
              } else {
                await wait(`document.querySelector('.surface').dataset.heartLook === '${look}' && Number(document.querySelector('.surface').dataset.frames) > ${frame}`);
              }
              await capture((view === 'Tissue detail' ? 'detail' : view.toLowerCase()) + '-' + look, true);
              await evaluate(`document.querySelectorAll('.camera-tools, .heart-views').forEach(node => node.style.visibility = '')`);
            }
          }
        }
        assert.equal(await evaluate(`window.__reviewCanvas === document.querySelector('.surface canvas')`), true);
        assert.equal(requests.slice(requestCount).filter(path => path.endsWith('.glb')).length, 0);
        results.checks.push(profile + ' front, side and rear fully fit, with no model reload on appearance changes');
        await click('Front');
        await click('Realistic Anatomy');
        if (profile === 'desktop') await call('Emulation.setDeviceMetricsOverride', size);
      }
      if (!measureOnly && !phase4 && profile === 'desktop') {
        for (const version of phase3 ? ['Phase 2'] : ['Existing', 'Phase 1']) {
          await load(organ, version);
          await capture('desktop-' + organ + '-' + (version === 'Existing' ? 'existing' : version === 'Phase 1' ? 'phase1' : 'phase2'), true);
        }
      }
    }
    if (!measureOnly && profile === 'mobile') {
      await load('heart');
      const y = await evaluate('document.querySelector("canvas").getBoundingClientRect().y + 100');
      const framesBefore = await evaluate('Number(document.querySelector(".surface").dataset.frames)');
      await call('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 130, y }] });
      await call('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 205, y: y + 22 }] });
      await call('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await wait('Number(document.querySelector(".surface").dataset.frames) > ' + (framesBefore + 1));
      results.checks.push('Mobile viewport fits and touch drag renders updated camera frames');
    }
  }
  await writeFile(join(output, statsName), JSON.stringify(results, null, 2) + '\n');
  if (!measureOnly && !noWebgl) {
    await call('Emulation.setDeviceMetricsOverride', sizes.desktop);
    await call('Emulation.setTouchEmulationEnabled', { enabled: false });
    await load('heart');
    if (phase3 || phase4) {
      if (phase3) results.shadowProfile = await evaluate(`(() => {
        const surface = document.querySelector('.surface');
        surface.dispatchEvent(new Event('anatomy-profile-shadows'));
        return JSON.parse(surface.dataset.shadowProfile);
      })()`);
      await evaluate(`(() => {
        const search = document.querySelector('input[type=search]');
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(search,'mitral');
        search.dispatchEvent(new Event('input',{ bubbles:true }));
      })()`);
      await wait(`document.querySelector('#structure').options.length === 2`);
    }
    await evaluate(`(() => {
      const select = document.querySelector('#structure');
      select.value = Array.from(select.options).find(option => /mitral valve/i.test(option.text)).value;
      select.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    await click('Isolate structure');
    await wait(`document.querySelector('.mesh-label').textContent.includes('Mitral valve') && !document.querySelector('.mesh-label').hidden`);
    if (phase3) await capture('heart-mitral-isolation', true);
    if (phase4) {
      const selected = await evaluate(`document.querySelector('#structure').value`);
      await click('Educational Anatomy');
      await wait(`document.querySelector('.surface').dataset.heartLook === 'educational' &&
        Array.from(document.querySelectorAll('button')).some(button => button.textContent === 'Exit isolation')`);
      assert.equal(await evaluate(`document.querySelector('#structure').value`), selected);
      await click('Realistic Anatomy');
    }
    await evaluate(`document.querySelector('.camera-tools').style.visibility = ''`);
    await click('Exit isolation');
    await click('Hide structure');
    await wait(`document.querySelector('#structure').selectedOptions[0].text.includes('(hidden)')`);
    await click('Show structure');
    await wait(`!document.querySelector('#structure').selectedOptions[0].text.includes('(hidden)')`);
    await evaluate(`(() => { const slider = document.querySelector('input[type=range]');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(slider,'.38');
      slider.dispatchEvent(new Event('input',{ bubbles:true })); })()`);
    await wait(`document.querySelector('output').textContent === '38%'`);
    await evaluate(`document.querySelector('.toggle input').click()`);
    await wait(`document.querySelector('.mesh-label').hidden`);
    await click('Reset camera');
    const rect = await evaluate(`(() => { const r = document.querySelector('canvas').getBoundingClientRect();
      return {x: r.x + r.width * .5, y: r.y + r.height * .55}; })()`);
    await call('Input.dispatchMouseEvent', { type: 'mouseMoved', ...rect });
    await call('Input.dispatchMouseEvent', { type: 'mousePressed', ...rect, button: 'left', clickCount: 1 });
    await call('Input.dispatchMouseEvent', { type: 'mouseReleased', ...rect, button: 'left', clickCount: 1 });
    const before = await evaluate('Number(document.querySelector(".surface").dataset.frames)');
    await evaluate(`document.querySelector('[aria-label="Zoom in"]').click()`);
    await wait('Number(document.querySelector(".surface").dataset.frames) > ' + before);
    for (const [type, dx] of [['mousePressed', 0], ['mouseMoved', 28], ['mouseReleased', 28]]) {
      await call('Input.dispatchMouseEvent', { type, x: rect.x + dx, y: rect.y, button: 'right', buttons: type === 'mouseReleased' ? 0 : 2, clickCount: 1 });
    }
    await click('Fullscreen');
    await wait(`!!(document.fullscreenElement || document.querySelector('.viewport.expanded'))`);
    await click('Exit fullscreen');
    await wait(`!document.fullscreenElement && !document.querySelector('.viewport.expanded')`);
    await click('Brain');
    await wait(`document.querySelector('[data-model-state]')?.dataset.modelState === 'ready' && document.querySelector('h2').textContent === 'Human Brain'`);
    assert.equal(await evaluate(`document.querySelector('#structure').value`), '');
    failGlbs = true;
    await load('knee', modelVersion, false);
    await click('Open 3D comparison');
    await wait(`document.querySelector('[role=alert] img')?.complete`);
    failGlbs = false;
    await click('Retry 3D preview');
    await wait(`document.querySelector('[data-model-state]')?.dataset.modelState === 'ready'`);
    results.checks.push('Desktop selection, mesh label, isolate, hide, show, transparency, label toggle, zoom, reset, fullscreen entry and exit, organ switch, failed download fallback and retry');
  }
  assert.deepEqual(errors.filter(error => !/Failed to load resource/.test(error) &&
    !(noWebgl && /WebGL context/i.test(error))), []);
  await writeFile(join(output, statsName), JSON.stringify(results, null, 2) + '\n');
  console.log(JSON.stringify(results, null, 2));
} finally {
  clearTimeout(timeout);
  socket?.close();
  browser.kill();
  await new Promise(resolve => server.close(resolve));
}





