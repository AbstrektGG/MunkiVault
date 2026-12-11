import pkg from "../../package.json";

/** The running MunkiVault version, from package.json. Reported at check-in and compared for updates. */
export const APP_VERSION: string = pkg.version;
