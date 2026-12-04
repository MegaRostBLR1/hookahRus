/**
 * YooKassa webhook bridge for the hookahRus Google Apps Script backend.
 *
 * Deploy as a Cloudflare Worker. Configure:
 *   APPS_SCRIPT_WEB_APP_URL - the existing Apps Script /exec URL
 *   YK_WEBHOOK_SECRET       - a random secret shared with Apps Script Script Properties
 *
 * YooKassa notification data is treated as untrusted. Apps Script retrieves
 * the payment from the authenticated YooKassa API before confirming an order.
 */

const MAX_BODY_LENGTH = 16 * 1024;

const SUPPORTED_EVENTS = new Set([
  "payment.succeeded",
  "payment.canceled",
  "payment.waiting_for_capture"
]);

const YOOKASSA_IPV4_RANGES = [
  ["185.71.76.0", 27],
  ["185.71.77.0", 27],
  ["77.75.153.0", 25],
  ["77.75.156.11", 32],
  ["77.75.156.35", 32],
  ["77.75.154.128", 25]
];

export default {
  async fetch(request, env) {
    if (request.method !== "POST") {
      return new Response("Method Not Allowed", {
        status: 405,
        headers: { Allow: "POST" }
      });
    }

    const appsScriptUrl = getAppsScriptUrl(env.APPS_SCRIPT_WEB_APP_URL);
    if (!appsScriptUrl || !isValidSecret(env.YK_WEBHOOK_SECRET)) {
      console.error("Webhook Worker is missing a valid Apps Script URL or shared secret.");
      return new Response("Webhook endpoint is not configured.", { status: 500 });
    }

    const senderIp = request.headers.get("CF-Connecting-IP") || "";
    if (!isYooKassaIp(senderIp)) {
      return new Response("Forbidden", { status: 403 });
    }

    const declaredLength = Number(request.headers.get("Content-Length") || 0);
    if (declaredLength > MAX_BODY_LENGTH) {
      return new Response("Payload Too Large", { status: 413 });
    }

    let rawBody;
    try {
      rawBody = await request.text();
    } catch (error) {
      return new Response("Unable to read request body.", { status: 400 });
    }

    if (!rawBody || rawBody.length > MAX_BODY_LENGTH) {
      return new Response("Invalid request body.", { status: 400 });
    }

    let notification;
    try {
      notification = JSON.parse(rawBody);
    } catch (error) {
      return new Response("Invalid JSON.", { status: 400 });
    }

    if (!notification || notification.type !== "notification" ||
        typeof notification.event !== "string" ||
        !notification.object || typeof notification.object !== "object") {
      return new Response("Invalid YooKassa notification.", { status: 400 });
    }

    // Acknowledge unrelated events to avoid endless retries if the merchant
    // later enables an additional event that this integration does not use.
    if (!SUPPORTED_EVENTS.has(notification.event)) {
      return new Response("Ignored", { status: 200 });
    }

    const paymentId = String(notification.object.id || "").trim();
    if (!/^[A-Za-z0-9-]{20,80}$/.test(paymentId)) {
      return new Response("Invalid payment ID.", { status: 400 });
    }

    const bridgePayload = {
      action: "yookassa_webhook",
      webhook_token: env.YK_WEBHOOK_SECRET,
      event: notification.event,
      payment_id: paymentId
    };

    try {
      const result = await forwardToAppsScript(appsScriptUrl, bridgePayload);

      if (!result || result.success !== true) {
        console.error("Apps Script did not confirm webhook processing.", {
          event: notification.event,
          paymentId
        });
        return new Response("Payment processing failed. Retry later.", {
          status: 502
        });
      }

      console.log("YooKassa webhook processed.", {
        event: notification.event,
        paymentId,
        status: result.webhook && result.webhook.status
      });

      // YooKassa requires HTTP 200 after the notification has been processed.
      return new Response("OK", { status: 200 });
    } catch (error) {
      console.error("Webhook forwarding failed.", {
        event: notification.event,
        paymentId,
        message: String(error && error.message || error)
      });
      return new Response("Webhook processing unavailable. Retry later.", {
        status: 502
      });
    }
  }
};


function getAppsScriptUrl(value) {
  try {
    const url = new URL(String(value || ""));
    if (url.protocol !== "https:" ||
        url.hostname !== "script.google.com" ||
        !/^\/macros\/s\/[^/]+\/exec$/.test(url.pathname) ||
        url.search || url.hash) {
      return null;
    }
    return url.toString();
  } catch (error) {
    return null;
  }
}


function isValidSecret(value) {
  return typeof value === "string" && value.length >= 32;
}


/**
 * YooKassa documents the source ranges below for HTTP notifications.
 * Keep this allowlist synchronized with the official YooKassa documentation.
 */
function isYooKassaIp(value) {
  const ip = String(value || "").trim().toLowerCase();
  if (!ip || ip.includes(",")) return false;

  if (ip.includes(":")) {
    // YooKassa's documented IPv6 range is 2a02:5180::/32.
    const groups = ip.split(":");
    return groups.length >= 2 &&
      parseInt(groups[0], 16) === 0x2a02 &&
      parseInt(groups[1], 16) === 0x5180;
  }

  const address = ipv4ToNumber(ip);
  if (address === null) return false;

  return YOOKASSA_IPV4_RANGES.some(([network, prefix]) => {
    const base = ipv4ToNumber(network);
    if (base === null) return false;
    const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
    return (address & mask) === (base & mask);
  });
}


function ipv4ToNumber(value) {
  const parts = String(value).split(".");
  if (parts.length !== 4) return null;

  let result = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const octet = Number(part);
    if (octet < 0 || octet > 255) return null;
    result = ((result << 8) | octet) >>> 0;
  }
  return result >>> 0;
}


/**
 * Apps Script ContentService redirects the POST result to a one-time
 * script.googleusercontent.com URL. Follow only that expected Google host.
 */
async function forwardToAppsScript(appsScriptUrl, payload) {
  let response = await fetch(appsScriptUrl, {
    method: "POST",
    headers: {
      "Content-Type": "text/plain;charset=utf-8",
      "Cache-Control": "no-store"
    },
    body: JSON.stringify(payload),
    redirect: "manual"
  });

  if ([301, 302, 303, 307, 308].includes(response.status)) {
    const location = response.headers.get("Location");
    if (!location) {
      throw new Error("Apps Script redirect did not include a Location header.");
    }

    const redirectUrl = new URL(location, appsScriptUrl);
    if (redirectUrl.protocol !== "https:" ||
        redirectUrl.hostname !== "script.googleusercontent.com") {
      throw new Error("Apps Script returned an unexpected redirect host.");
    }

    response = await fetch(redirectUrl.toString(), {
      method: "GET",
      headers: { "Cache-Control": "no-store" },
      redirect: "manual"
    });
  }

  if (!response.ok) {
    throw new Error("Apps Script returned HTTP " + response.status + ".");
  }

  const responseText = await response.text();
  let result;
  try {
    result = JSON.parse(responseText);
  } catch (error) {
    throw new Error("Apps Script returned a non-JSON response.");
  }

  return result;
}
