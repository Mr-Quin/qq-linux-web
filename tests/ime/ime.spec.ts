import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";

// Run by tests/ime-test.sh, which starts the container and names it here.
const CONTAINER = process.env.QQ_CONTAINER ?? "";

function inApp(...args: string[]): string {
  return execFileSync(
    "docker",
    ["exec", "-u", "1000", "-e", "DISPLAY=:0", CONTAINER, ...args],
    { encoding: "utf8" },
  );
}

// The characters xev saw pressed, read from its "(keysym 0x..., name)" lines.
// Keysyms up to 0xff are Latin-1; 0x01000000 + n is Unicode code point n.
function typed(): string {
  const log = inApp("cat", "/tmp/xev.log");
  const chars: string[] = [];
  let press = false;
  for (const line of log.split("\n")) {
    if (line.startsWith("KeyPress event")) press = true;
    else if (line.startsWith("KeyRelease event")) press = false;
    const m = line.match(/\(keysym 0x([0-9a-f]+),/);
    if (!m || !press) continue;
    const keysym = parseInt(m[1], 16);
    if (keysym >= 0x20 && keysym <= 0xff) chars.push(String.fromCodePoint(keysym));
    else if (keysym >= 0x01000000) chars.push(String.fromCodePoint(keysym - 0x01000000));
  }
  return chars.join("");
}

function focusedWindow(): string {
  return inApp("sh", "-c", "xdotool getwindowfocus getwindowname || true").trim();
}

let xevWindow = "";

test.beforeAll(() => {
  expect(CONTAINER, "QQ_CONTAINER is not set").not.toBe("");
  // QQ and hide-when-idle both take the keyboard focus when they like, so
  // freeze them to keep it on xev.
  execFileSync("docker", [
    "exec", CONTAINER, "sh", "-c", "pkill -STOP -x qq; pkill -STOP -f 'services[.]d/hide-when-idle'; true",
  ]);
  execFileSync("docker", [
    "exec", "-d", "-u", "1000", "-e", "DISPLAY=:0", CONTAINER,
    "sh", "-c", "exec xev -event keyboard -name ime-test > /tmp/xev.log 2>&1",
  ]);
  xevWindow = inApp("xdotool", "search", "--sync", "--name", "^ime-test$").trim().split("\n")[0];
});

test.afterEach(async ({}, testInfo) => {
  if (testInfo.status === testInfo.expectedStatus) return;
  await testInfo.attach("x11-state", {
    body: inApp("sh", "-c", [
      `echo xev window ${xevWindow}`,
      "echo focus $(xdotool getwindowfocus -f)",
      "xdotool getmouselocation",
      "xdotool key x; sleep 1",
      "echo xev presses after xdotool key x: $(grep -c KeyPress /tmp/xev.log)",
      "ps -o pid,stat,args -u $(id -u) | head -40",
    ].join("; ")),
  });
  await testInfo.attach("xev.log", { body: inApp("sh", "-c", "tail -c 20000 /tmp/xev.log || true") });
  await testInfo.attach("container.log", {
    body: execFileSync("docker", ["logs", "--tail", "200", CONTAINER], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }),
  });
});

test("keys and input method text both reach the desktop", async ({ page }) => {
  await page.goto("/");
  const ime = page.locator("#qq-ime-input");
  await expect(page.locator("html")).toHaveClass(/noVNC_connected/, { timeout: 30_000 });
  await expect(ime).toBeAttached();
  await page.locator("#noVNC_container canvas").first().click();
  await expect(ime).toBeFocused();
  inApp("xdotool", "windowactivate", "--sync", xevWindow);
  inApp("xdotool", "windowfocus", "--sync", xevWindow);
  expect(focusedWindow()).toBe("ime-test");

  await page.keyboard.type("ab");

  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Input.imeSetComposition", { text: "ni", selectionStart: 2, selectionEnd: 2 });
  await expect(ime).toHaveValue("ni");
  await cdp.send("Input.imeSetComposition", { text: "nihao", selectionStart: 5, selectionEnd: 5 });
  await cdp.send("Input.insertText", { text: "你好" });
  await expect(ime).toHaveValue("");

  // Text an IME inserts without composing, like full-width punctuation.
  await cdp.send("Input.insertText", { text: "，" });

  await page.keyboard.type("c");

  await expect
    .poll(typed, { timeout: 10_000, message: `focused window: ${focusedWindow()}` })
    .toBe("ab你好，c");
});
