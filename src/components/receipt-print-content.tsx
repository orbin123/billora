"use client";

import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import type { Bill } from "@/data/workspace";
import { KitchenOrderTicket, RestaurantReceipt } from "./restaurant-receipt";
import styles from "./restaurant-receipt.module.css";

export function ReceiptPrintContent({ children }: { children: ReactNode }) {
  return createPortal(<div aria-hidden="true" className={styles.printOnly}>{children}</div>, document.body);
}

export function BillPrintContent({ bill, paper }: { bill: Bill; paper: 58 | 80 }) {
  return <ReceiptPrintContent>
    <RestaurantReceipt bill={bill} paper={paper} />
    <KitchenOrderTicket bill={bill} paper={paper} />
  </ReceiptPrintContent>;
}
