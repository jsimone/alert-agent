import { EnvHttpProxyAgent, setGlobalDispatcher } from "undici";

/**
 * Node's global fetch ignores HTTP(S)_PROXY by default. Honor the standard
 * proxy environment variables (and NO_PROXY) so connectors work behind
 * corporate/egress proxies. NODE_EXTRA_CA_CERTS covers re-terminated TLS.
 */
export function configureProxyFromEnv(): void {
  if (process.env.HTTPS_PROXY || process.env.https_proxy || process.env.HTTP_PROXY || process.env.http_proxy) {
    setGlobalDispatcher(new EnvHttpProxyAgent());
  }
}
