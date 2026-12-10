/**
 * Whether this launch is `beekeeper-studio bks ...`. Launcher flags (such as
 * --no-sandbox) come first, so `bks` is the first positional argument.
 * `electron <app path>` (dev, e2e) puts the app path at argv[1]; a packaged
 * build does not.
 */
export function isCliLaunch(
  argv: string[] = process.argv,
  defaultApp: boolean = !!(process as any).defaultApp,
): boolean {
  return cliLaunchArgs(argv, defaultApp) !== null;
}

/** The arguments after `bks` in `beekeeper-studio bks ...`, or null for a normal launch. */
export function cliLaunchArgs(
  argv: string[] = process.argv,
  defaultApp: boolean = !!(process as any).defaultApp,
): string[] | null {
  const appArgs = argv.slice(defaultApp ? 2 : 1);
  const index = appArgs.findIndex((arg) => !arg.startsWith("-"));
  return index >= 0 && appArgs[index] === "bks"
    ? appArgs.slice(index + 1)
    : null;
}
