"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Printer } from "lucide-react";
import type { Bill } from "@/data/workspace";
import { automaticReceiptPrintingEnabled, kitchenTicketQueued, setKitchenTicketQueued } from "@/lib/receipt-printing";
import { ReceiptPrintContent } from "./receipt-print-content";
import { KitchenOrderTicket, RestaurantReceipt } from "./restaurant-receipt";
import { Button } from "./ui/button";
import { useWorkspace } from "./workspace-provider";

type Slip = "receipt" | "kot";
type PrintStatus = "ready" | "setup" | "queued" | "kot-requested";

const printMessages: Record<PrintStatus, string> = {
  ready: "",
  setup: "Automatic receipt printing is off. Print the customer receipt below.",
  queued: "KOT queued. Remove the customer receipt from the printer before releasing the KOT.",
  "kot-requested": "KOT print requested. Check the printer.",
};

export function BillPrintActions({ bill, autoPrintReceipt = false }: { bill: Bill; autoPrintReceipt?: boolean }) {
  const { account, paper } = useWorkspace();
  const [status, setStatus] = useState<PrintStatus>(() => kitchenTicketQueued(account.id, bill.checkoutId) ? "queued" : "ready");
  const [slip, setSlip] = useState<Slip>("receipt");
  const [error, setError] = useState("");
  const attemptedReceipt = useRef(false);

  function requestPrint(nextSlip: Slip) {
    if (nextSlip === "receipt") attemptedReceipt.current = true;
    setError("");
    // The browser snapshots the print content when print() is called.
    flushSync(() => setSlip(nextSlip));
    try {
      window.print();
      const queued = nextSlip === "receipt";
      setKitchenTicketQueued(account.id, bill.checkoutId, queued);
      setStatus(queued ? "queued" : "kot-requested");
    } catch {
      setError(nextSlip === "receipt" ? "Couldn’t start printing the receipt. Try again." : "Couldn’t start printing the KOT. Try again.");
    }
  }

  const printAfterCheckout = useEffectEvent(() => {
    if (attemptedReceipt.current || status === "queued") return;
    if (automaticReceiptPrintingEnabled()) requestPrint("receipt");
    else setStatus("setup");
  });

  useEffect(() => {
    if (!autoPrintReceipt) return;
    const frame = requestAnimationFrame(() => printAfterCheckout());
    return () => cancelAnimationFrame(frame);
  }, [autoPrintReceipt]);

  const canPrintKot = status === "queued" || status === "kot-requested";

  return <div className="grid gap-2 text-center text-sm">
    <p role="status" className={!printMessages[status] ? "sr-only" : undefined}>{printMessages[status]}</p>
    {error && <p role="alert" className="text-rose-800">{error}</p>}
    <div className="flex flex-wrap justify-center gap-2">
      <Button type="button" variant={canPrintKot ? "outline" : "default"} onClick={() => requestPrint("receipt")}>
        <Printer size={16} aria-hidden="true" /> {canPrintKot ? "Reprint customer receipt" : "Print customer receipt"}
      </Button>
      {canPrintKot && <Button type="button" onClick={() => requestPrint("kot")}>
        <Printer size={16} aria-hidden="true" /> {status === "queued" ? "Receipt removed, print KOT" : "Reprint KOT"}
      </Button>}
    </div>
    <ReceiptPrintContent>
      {slip === "receipt" ? <RestaurantReceipt bill={bill} paper={paper} /> : <KitchenOrderTicket bill={bill} paper={paper} />}
    </ReceiptPrintContent>
  </div>;
}
