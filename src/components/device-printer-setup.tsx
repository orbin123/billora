"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import { Printer } from "lucide-react";
import { automaticReceiptPrintingEnabled, setAutomaticReceiptPrinting, subscribeToReceiptPrinting } from "@/lib/receipt-printing";
import { ReceiptPrintContent } from "./receipt-print-content";
import receiptStyles from "./restaurant-receipt.module.css";
import settingsStyles from "./settings-surface.module.css";
import { Button } from "./ui/button";
import { useWorkspace } from "./workspace-provider";

const printerSetupOnServer = () => false;

export function DevicePrinterSetup() {
  const { paper, allows } = useWorkspace();
  const enabled = useSyncExternalStore(subscribeToReceiptPrinting, automaticReceiptPrintingEnabled, printerSetupOnServer);
  const [tested, setTested] = useState(false);
  const [showTestReceipt, setShowTestReceipt] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const clearTestReceipt = () => setShowTestReceipt(false);
    window.addEventListener("afterprint", clearTestReceipt);
    return () => window.removeEventListener("afterprint", clearTestReceipt);
  }, []);

  if (!allows("Print bills")) return null;

  function testPrint() {
    setError("");
    setTested(false);
    flushSync(() => setShowTestReceipt(true));
    try {
      window.print();
      setTested(true);
    } catch {
      setShowTestReceipt(false);
      setError("Couldn’t start the test print. Check your printer and browser settings.");
    }
  }

  function changeSetting(value: boolean) {
    setError("");
    try {
      setAutomaticReceiptPrinting(value);
      setTested(false);
      setShowTestReceipt(false);
    } catch {
      setError("Couldn’t save this browser’s printing preference. Check that it allows site data.");
    }
  }

  return <div className="mt-4 grid gap-3 text-sm">
    <p role="status">{enabled ? "Automatic customer receipt printing is on in this browser." : "Automatic customer receipt printing is off in this browser."}</p>
    <details className="rounded-xl border border-[var(--border)] px-3">
      <summary className="min-h-11 cursor-pointer py-3 font-semibold">Set up silent printing in Chrome</summary>
      <ol className="list-decimal space-y-2 pb-3 pl-5 text-[var(--muted)]">
        <li>Install your receipt printer’s Windows driver and set it as the default printer. For an 80 mm roll, choose 80 × 297 mm at actual size and set Billora’s receipt width to 80 mm.</li>
        <li>In Chrome 144 or later, have your computer administrator enable the <code>SilentPrintingEnabled</code> and <code>PrintPreviewUseSystemDefaultPrinter</code> policies. They apply to printing from other sites in Chrome too.</li>
        <li>Print a test receipt below. Enable automatic printing when the receipt comes out on the correct printer without a print dialog.</li>
      </ol>
      <a href="https://github.com/orbin123/billora/blob/main/docs/receipt-printing.md" target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center text-[var(--brand-dark)] underline">Windows setup instructions</a>
    </details>
    <div className="flex flex-wrap gap-2">
      <Button type="button" variant="outline" onClick={testPrint}><Printer aria-hidden="true" /> Print test receipt</Button>
      {enabled ? <Button type="button" variant="outline" onClick={() => changeSetting(false)}>Turn off automatic printing</Button>
        : tested && <Button type="button" onClick={() => changeSetting(true)}>It printed without a dialog</Button>}
    </div>
    {tested && !enabled && <p role="status">Check the printed receipt before enabling automatic printing.</p>}
    {error && <p className={settingsStyles.feedback} data-error role="alert">{error}</p>}
    {showTestReceipt && <ReceiptPrintContent>
      <article className={receiptStyles.receipt} data-paper={paper}>
        <header className={receiptStyles.business}><strong>Billora</strong><div>{paper} mm printer test</div></header>
        <div className={receiptStyles.licence}>Test only. No payment taken.</div>
      </article>
    </ReceiptPrintContent>}
  </div>;
}
