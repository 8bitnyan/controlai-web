/**
 * EMQX REST API v5 client for dynamic auth/ACL management.
 *
 * Endpoints used:
 *  POST   /api/v5/authentication/password_based:built_in_database/users
 *  DELETE /api/v5/authentication/password_based:built_in_database/users/:clientid
 *  POST   /api/v5/authorization/sources/built_in_database/rules/clients
 *  DELETE /api/v5/authorization/sources/built_in_database/rules/clients/:clientid
 *
 * Authentication: HTTP Basic with EMQX API key credentials.
 * Authorization default: no_match = deny (configured at provision time via env var).
 */

export interface EmqxClientConfig {
  /** Base URL of the EMQX node admin endpoint, e.g. http://10.0.1.5:18083 */
  baseUrl: string;
  /** EMQX API key (username for HTTP Basic) */
  apiKey: string;
  /** EMQX API secret (password for HTTP Basic) */
  apiSecret: string;
}

export interface MqttUser {
  clientId: string;
  username: string;
  password: string;
  /** Whether the user is a superuser (bypasses ACL checks) */
  isSuperuser?: boolean;
}

export interface AclRule {
  clientId: string;
  /** MQTT topic filter, may contain wildcards */
  topic: string;
  /** `allow` or `deny` */
  action: 'allow' | 'deny';
  /** `subscribe`, `publish`, or `all` */
  permission: 'subscribe' | 'publish' | 'all';
}

export class EmqxRestClient {
  private readonly config: EmqxClientConfig;

  constructor(config: EmqxClientConfig) {
    this.config = config;
  }

  private get authHeader(): string {
    return `Basic ${Buffer.from(`${this.config.apiKey}:${this.config.apiSecret}`).toString('base64')}`;
  }

  private async request<T = unknown>(
    method: string,
    path: string,
    body?: unknown,
  ): Promise<T> {
    const url = `${this.config.baseUrl}${path}`;
    const res = await fetch(url, {
      method,
      headers: {
        Authorization: this.authHeader,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`EMQX REST ${method} ${path} failed: HTTP ${res.status} — ${text}`);
    }

    // 204 No Content
    if (res.status === 204) return undefined as T;

    const contentType = res.headers.get('content-type') ?? '';
    if (contentType.includes('application/json')) {
      return (await res.json()) as T;
    }
    return undefined as T;
  }

  // ---------------------------------------------------------------------------
  // Health
  // ---------------------------------------------------------------------------

  /**
   * Probe the EMQX node status endpoint.
   * Returns true if the node reports `running`.
   */
  async isHealthy(): Promise<{ healthy: boolean; status?: string; latencyMs?: number }> {
    const start = Date.now();
    try {
      const res = await fetch(`${this.config.baseUrl}/status`, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(5000),
      });
      const latencyMs = Date.now() - start;
      const text = await res.text();
      const healthy = res.ok && text.includes('Node');
      return { healthy, status: text, latencyMs };
    } catch (err) {
      return { healthy: false, status: String(err) };
    }
  }

  // ---------------------------------------------------------------------------
  // Users (built-in database authenticator)
  // ---------------------------------------------------------------------------

  /**
   * Create a new MQTT user in the EMQX built-in database.
   */
  async createUser(user: MqttUser): Promise<void> {
    await this.request('POST', '/api/v5/authentication/password_based:built_in_database/users', {
      user_id: user.username,
      password: user.password,
      is_superuser: user.isSuperuser ?? false,
    });
  }

  /**
   * Delete an MQTT user by username.
   * Does NOT throw if the user does not exist.
   */
  async deleteUser(username: string): Promise<void> {
    try {
      await this.request('DELETE', `/api/v5/authentication/password_based:built_in_database/users/${encodeURIComponent(username)}`);
    } catch (err) {
      if (String(err).includes('404')) return;
      throw err;
    }
  }

  // ---------------------------------------------------------------------------
  // ACL rules (built-in database authorization)
  // ---------------------------------------------------------------------------

  /**
   * Create per-client ACL rules.
   * Sets `no_match = deny` policy by default (configured via EMQX env var at provision time).
   */
  async createAclRules(rules: AclRule[]): Promise<void> {
    // EMQX v5 built-in authorization: POST /api/v5/authorization/sources/built_in_database/rules/clients
    // Each entry is per-clientid with an array of topic rules.
    const grouped = rules.reduce<Record<string, AclRule[]>>((acc, r) => {
      const key = r.clientId;
      (acc[key] ??= []).push(r);
      return acc;
    }, {});

    for (const [clientId, clientRules] of Object.entries(grouped)) {
      const body = {
        clientid: clientId,
        rules: clientRules.map((r) => ({
          topic: r.topic,
          action: r.action,
          permission: r.permission,
        })),
      };
      await this.request('POST', '/api/v5/authorization/sources/built_in_database/rules/clients', body);
    }
  }

  /**
   * Delete all ACL rules for a client id.
   * Does NOT throw if not found.
   */
  async deleteAclRules(clientId: string): Promise<void> {
    try {
      await this.request('DELETE', `/api/v5/authorization/sources/built_in_database/rules/clients/${encodeURIComponent(clientId)}`);
    } catch (err) {
      if (String(err).includes('404')) return;
      throw err;
    }
  }
}

// ---------------------------------------------------------------------------
// Factory
// ---------------------------------------------------------------------------

export function makeEmqxClient(config: EmqxClientConfig): EmqxRestClient {
  return new EmqxRestClient(config);
}
