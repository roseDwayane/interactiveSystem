/* The only address the tests may talk to. The mocks, the network blocking and the NetLog check
   all compare with this exact host and port, so another local service counts as external. */
export const APP_HOST = "127.0.0.1:8997";
export const APP_PORT = 8997;

export const isApp = (url: URL) => url.host === APP_HOST;
export const isAppPath = (url: URL, pathname: string) => isApp(url) && url.pathname === pathname;
