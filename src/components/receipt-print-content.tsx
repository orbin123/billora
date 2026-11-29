"use client";

import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import styles from "./restaurant-receipt.module.css";

export function ReceiptPrintContent({ children }: { children: ReactNode }) {
  return createPortal(<div aria-hidden="true" className={styles.printOnly}>{children}</div>, document.body);
}
