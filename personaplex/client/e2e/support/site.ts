/* The only addresses the tests may talk to. Each test allows one of them: the mocks, the network
   blocking and the NetLog check compare with its exact host and port, so another local service
   counts as external. */
export const APP_PORT = 8997;
export const APP_HOST = `127.0.0.1:${APP_PORT}`;
export const HARNESS_PORT = 8996;
export const HARNESS_HOST = `127.0.0.1:${HARNESS_PORT}`;
export const SYSTEM_HARNESS_PORT = 8995;
export const SYSTEM_HARNESS_HOST = `127.0.0.1:${SYSTEM_HARNESS_PORT}`;

export const isAppPath = (url: URL, pathname: string) => url.host === APP_HOST && url.pathname === pathname;
