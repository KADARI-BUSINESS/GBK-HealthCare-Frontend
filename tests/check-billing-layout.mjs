// Run with node tests/check-billing-layout.mjs. Set CHROME_PATH outside Windows.
import { build } from "vite";
import { createServer } from "node:http";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const { output } = await build({
  configFile: false, logLevel: "error",
  define: { "import.meta.env.VITE_API_BASE_URL": JSON.stringify("http://localhost:5000") },
  build: { write: false, rolldownOptions: { input: "tests/billing-browser.jsx" } },
});
const html = '<!DOCTYPE html><title>Waiting</title><style>' +
  output.filter(file => file.fileName.endsWith(".css")).map(file => file.source).join("") +
  '</style><main></main><script type="module">' +
  output.find(file => file.isEntry).code.replaceAll("</script", "<\\/script") + "</script>";
const server = createServer((_, res) => {
  res.writeHead(200, { "Content-Type": "text/html;charset=utf-8", "Content-Security-Policy": "connect-src 'none'; font-src data:; img-src data:" });
  res.end(html);
});
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
try {
  for (const [size, scenario = ""] of [["1366,768"], ["1440,900"], ["1920,1080"], ["1366,768", "lost"], ["1366,768", "blocked"]]) {
    const [width, height] = size.split(",").map(Number);
    const profile = await mkdtemp(join(tmpdir(), "billing-test-"));
    try {
      const { stdout } = await promisify(execFile)(process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe", [
        "--headless", "--disable-background-networking", "--no-first-run", "--disable-gpu",
        "--user-data-dir=" + profile, "--window-size=" + [width + 16, height + 95].join(","), "--virtual-time-budget=8000",
        "--dump-dom", "http://127.0.0.1:" + server.address().port + "/?" + scenario,
      ], { maxBuffer: 8000000, timeout: 30000 });
      const result = stdout.match(/<title>([^<]+)<\/title>/)?.[1];
      console.log(size, scenario, result);
      if (!result?.startsWith("PASS " + size.replace(",", "/") + "/")) process.exitCode = 1;
    } finally {
      await rm(profile, { recursive: true, force: true, maxRetries: 4 });
    }
  }
} finally {
  server.close();
}
