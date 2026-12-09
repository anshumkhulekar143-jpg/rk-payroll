export interface CustomConnectorItem {
  id: string;
  name: string;
  endpointOrTarget: string;
  mode: 'Webhook' | 'Excel/DBF Bridge' | 'WhatsApp Alert';
  enabled: boolean;
}

export interface WebhookDispatchResult {
  connectorId: string;
  name: string;
  url: string;
  ok: boolean;
  status?: number;
  message: string;
}

const FEATURES_STORAGE_PREFIX = 'rk_payroll_features_v1_';

export function getEnabledCompanyWebhooks(companyId: string): CustomConnectorItem[] {
  try {
    const raw = window.localStorage.getItem(`${FEATURES_STORAGE_PREFIX}${companyId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as { connectors?: CustomConnectorItem[] };
    if (!Array.isArray(parsed.connectors)) return [];
    return parsed.connectors.filter(
      (c) => c.mode === 'Webhook' && c.enabled && /^https?:\/\//i.test((c.endpointOrTarget || '').trim())
    );
  } catch {
    return [];
  }
}

export async function sendSingleWebhook(
  connector: CustomConnectorItem,
  payload: Record<string, unknown>
): Promise<WebhookDispatchResult> {
  const url = (connector.endpointOrTarget || '').trim();
  if (!/^https?:\/\//i.test(url)) {
    return {
      connectorId: connector.id,
      name: connector.name,
      url,
      ok: false,
      message: 'Invalid URL — must start with http:// or https://',
    };
  }

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Payroll-Source': 'RK-AND-SONS-PAYROLL-SUITE',
      },
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      return {
        connectorId: connector.id,
        name: connector.name,
        url,
        ok: false,
        status: response.status,
        message: `HTTP ${response.status} ${response.statusText || 'Error'}`,
      };
    }

    return {
      connectorId: connector.id,
      name: connector.name,
      url,
      ok: true,
      status: response.status,
      message: `Delivered (HTTP ${response.status})`,
    };
  } catch (err) {
    const detail = err instanceof Error ? err.message : 'Network or CORS blocked request';
    return {
      connectorId: connector.id,
      name: connector.name,
      url,
      ok: false,
      message: `${detail} (check URL or server CORS)`,
    };
  }
}

export async function dispatchCompanyWebhooks(
  companyId: string,
  eventName: 'payroll.approved' | 'payroll.direct_payment' | 'payroll.test',
  payload: Record<string, unknown>
): Promise<WebhookDispatchResult[]> {
  const webhooks = getEnabledCompanyWebhooks(companyId);
  if (webhooks.length === 0) return [];

  const body = {
    event: eventName,
    timestamp: new Date().toISOString(),
    companyId,
    ...payload,
  };

  return Promise.all(webhooks.map((hook) => sendSingleWebhook(hook, body)));
}