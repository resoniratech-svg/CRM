// ==============================================================================
// Resonira CRM: Service Worker for Web Push Incoming Call Alerts (PWA)
// ==============================================================================

self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = { customerName: 'Customer', phone: '' };
  }

  const customerName = payload.customerName || 'Customer';
  const businessName = payload.businessName ? ` (${payload.businessName})` : '';
  const phone = payload.phone || '';
  const callRequestId = payload.callRequestId || '';

  const title = `Call ${customerName}`;
  const options = {
    body: `${phone}${businessName} — Tap Call to dial via SIM`,
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    requireInteraction: true,
    vibrate: [400, 200, 400, 200, 400],
    tag: callRequestId ? `call-${callRequestId}` : 'resonira-call',
    renotify: true,
    data: {
      callRequestId,
      phone,
    },
    actions: [
      { action: 'call', title: 'Call' },
      { action: 'decline', title: 'Decline' },
    ],
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const callRequestId = data.callRequestId || '';
  const phone = (data.phone || '').replace(/[^\d+]/g, '');
  const action = event.action || 'call';

  const openCompanionUrl = async (urlPath, messageType) => {
    const allClients = await self.clients.matchAll({
      type: 'window',
      includeUncontrolled: true,
    });

    for (const client of allClients) {
      if (client.url && client.url.includes('/companion')) {
        if ('focus' in client) await client.focus();
        client.postMessage({
          type: messageType,
          callRequestId,
          phone,
        });
        return;
      }
    }

    if (self.clients.openWindow) {
      await self.clients.openWindow(urlPath);
    }
  };

  if (action === 'decline') {
    const declineUrl = callRequestId
      ? `/companion?decline=${encodeURIComponent(callRequestId)}`
      : '/companion';
    event.waitUntil(openCompanionUrl(declineUrl, 'DECLINE_PUSH_CALL'));
    return;
  }

  // Action === 'call' or body tap:
  // Best-effort tap-free tel: launch on Android Chrome, falling back to /companion?call=<id>
  event.waitUntil(
    (async () => {
      const companionCallUrl = callRequestId
        ? `/companion?call=${encodeURIComponent(callRequestId)}`
        : '/companion';

      if (action === 'call' && phone && self.clients.openWindow) {
        try {
          await self.clients.openWindow(`tel:${phone}`);
          // Notify any open companion window so it can update status/ringtone
          const allClients = await self.clients.matchAll({
            type: 'window',
            includeUncontrolled: true,
          });
          for (const client of allClients) {
            client.postMessage({
              type: 'INCOMING_PUSH_CALL',
              callRequestId,
              phone,
            });
          }
          return;
        } catch {
          // Browser blocked tel: scheme from Service Worker -> fall back to companion overlay
        }
      }

      await openCompanionUrl(companionCallUrl, 'INCOMING_PUSH_CALL');
    })()
  );
});
