import { spawn } from "node:child_process";

const command = process.argv[2] ?? "dev";
const args = process.argv.slice(3);
const env = { ...process.env };

// A terminal inside another Electron app (an editor) can pass these on to
// its children; they would run Electron as Node, or as a packaged app that
// ignores the dev server.
delete env.ELECTRON_RUN_AS_NODE;
delete env.ELECTRON_FORCE_IS_PACKAGED;

const shell = process.platform === "win32";

// The phone page is a separate Vite build that electron-vite does not know
// about. In development it is rebuilt as src/phone changes, so a phone sees
// the current page without `npm run build:phone` (#892); the unpackaged host
// reads out/phone/ for every request.
const phone =
  command === "dev"
    ? spawn(
        "vite",
        [
          "build",
          "--watch",
          "-c",
          "vite.phone.config.ts",
          "--logLevel",
          "warn",
        ],
        { env, shell, stdio: "inherit" },
      )
    : null;

const child = spawn("electron-vite", [command, ...args], {
  env,
  shell,
  stdio: "inherit",
});

child.on("exit", (code, signal) => {
  phone?.kill();
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }
  process.exit(code ?? 1);
});
