// Which build produced a report. `__APP_VERSION__` is package.json's version
// at build time (Vite `define`), the commit is `VITE_APP_VERSION` — what
// every workflow sets to the deployed sha (`deploy.yml`, `docker.yml`, the
// store packaging scripts). A dev server has no sha and says so.
export interface AppBuild {
  version: string;
  commit: string;
}

/** The running build; `env` is injectable so the test does not depend on the harness's own env. */
export function appBuild(env: Record<string, string | undefined> = import.meta.env): AppBuild {
  return {
    version: typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'dev',
    commit: env.VITE_APP_VERSION ?? 'dev',
  };
}
