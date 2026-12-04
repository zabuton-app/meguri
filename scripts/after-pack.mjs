// electron-builder afterPack hook: flips the Electron fuses, then ad-hoc signs
// macOS builds.
//
// The fuses are flipped here rather than through the `electronFuses` option
// because electron-builder flips that option's fuses after afterPack: the
// write would land after the ad-hoc signature and invalidate it. Flipping
// first keeps the order fuses → signature on every platform, and the real
// signing electron-builder does with a certificate also comes after this hook.
import { FuseV1Options, FuseVersion } from "@electron/fuses";
import macAdhocSign from "./mac-adhoc-sign.mjs";

export default async function afterPack(context) {
  // These let the shipped binary run arbitrary Node code (ELECTRON_RUN_AS_NODE,
  // NODE_OPTIONS, --inspect). The packaged app relies on none of them; only
  // development tooling does, and it runs the unpackaged Electron.
  await context.packager.addElectronFuses(context, {
    version: FuseVersion.V1,
    [FuseV1Options.RunAsNode]: false,
    [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
    [FuseV1Options.EnableNodeCliInspectArguments]: false,
  });
  await macAdhocSign(context);
}
