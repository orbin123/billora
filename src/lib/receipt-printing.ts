const settingKey = "billora.automatic-receipt-printing";
const settingChange = "billora:receipt-printing-change";

export function automaticReceiptPrintingEnabled() {
  try {
    return window.localStorage.getItem(settingKey) === "enabled";
  } catch {
    return false;
  }
}

export function setAutomaticReceiptPrinting(enabled: boolean) {
  if (enabled) window.localStorage.setItem(settingKey, "enabled");
  else window.localStorage.removeItem(settingKey);
  window.dispatchEvent(new Event(settingChange));
}

export function subscribeToReceiptPrinting(callback: () => void) {
  window.addEventListener(settingChange, callback);
  window.addEventListener("storage", callback);
  return () => {
    window.removeEventListener(settingChange, callback);
    window.removeEventListener("storage", callback);
  };
}

function kitchenQueueKey(accountId: string, billId: string) {
  return `billora.kitchen-ticket-queued:${accountId}:${billId}`;
}

export function kitchenTicketQueued(accountId: string, billId: string) {
  try {
    return window.sessionStorage.getItem(kitchenQueueKey(accountId, billId)) === "yes";
  } catch {
    return false;
  }
}

export function setKitchenTicketQueued(accountId: string, billId: string, queued: boolean) {
  try {
    const key = kitchenQueueKey(accountId, billId);
    if (queued) window.sessionStorage.setItem(key, "yes");
    else window.sessionStorage.removeItem(key);
  } catch {
    // The current dialog can still keep the KOT queued when storage is unavailable.
  }
}
