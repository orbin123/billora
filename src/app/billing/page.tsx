"use client";

import { useCallback, useEffect, useEffectEvent, useId, useRef, useState } from "react";
import { Banknote, Check, CheckCircle2, ChevronLeft, ChevronRight, CookingPot, CreditCard, Menu, Minus, Plus, Printer, ReceiptText, Search, ShoppingBag, Smartphone, Trash2, UtensilsCrossed, X } from "lucide-react";
import { automaticReceiptPrintingEnabled } from "@/lib/receipt-printing";
import { useListPage } from "@/lib/use-list-page";
import { useWorkspaceMutation } from "@/lib/use-workspace-mutation";
import { useWorkspace } from "@/components/workspace-provider";
import { DevicePrinterSetup } from "@/components/device-printer-setup";
import { ReceiptPrintContent } from "@/components/receipt-print-content";
import { RestaurantReceipt } from "@/components/restaurant-receipt";
import { Button } from "@/components/ui/button";
import { listPreviewSize, ListToggle } from "@/components/insight-list";
import { ListPagination } from "@/components/list-pagination";
import { WorkspaceDialog } from "@/components/workspace-dialog";
import { WorkspaceNavigation, WorkspaceProfile } from "@/components/workspace-navigation";
import { currencyFormatter } from "@/data/business-profile";
import { billLineKey, billLineLabel, foodChoices, paymentMethods, totalsFor, type Bill, type BillLine, type Category, type Food, type OrderDetails, type PaymentMethod } from "@/data/workspace";
import styles from "./billing.module.css";
import common from "../categories/categories.module.css";

const initialOrder: OrderDetails = { customerName: "", orderType: "Dine In" };

function saleLimit(food: Food | undefined) {
  return food?.status === "Available" ? food.quantity ?? 999999 : 0;
}

export default function BillingPage() {
  const { categories, foods, heldBill, business, money, allows } = useWorkspace();
  const canPrint = allows("Print bills");
  const mutation = useWorkspaceMutation();
  const [menuOpen, setMenuOpen] = useState(false);
  const closeMenu = useCallback(() => setMenuOpen(false), []);
  const [activeCategory, setActiveCategory] = useState<number | null>(null);
  const [query, setQuery] = useState("");
  const [cart, setCart] = useState<BillLine[]>(heldBill?.lines ?? []);
  const [cartOpen, setCartOpen] = useState(false);
  const [choosingFood, setChoosingFood] = useState<number | null>(null);
  const [cartExpanded, setCartExpanded] = useState(false);
  const cartListId = useId();
  const cartList = useRef<HTMLDivElement>(null);
  const catalogHeading = useRef<HTMLHeadingElement>(null);
  const [notice, setNotice] = useState("");
  const held = heldBill !== null;
  const [paymentOpen, setPaymentOpen] = useState(false);
  const [order, setOrder] = useState<OrderDetails>(heldBill ?? initialOrder);
  const [completed, setCompleted] = useState<{ bill: Bill; printReceipt: boolean } | null>(null);
  const [printerSetupOpen, setPrinterSetupOpen] = useState(false);
  const availableCategories = categories.filter((category) => category.status === "Active");
  const filteredFoods = foods.filter((food) =>
    food.status === "Available" &&
    availableCategories.some(({ id }) => id === food.categoryId) &&
    (activeCategory === null || food.categoryId === activeCategory) &&
    food.name.toLowerCase().includes(query.trim().toLowerCase()),
  );
  const foodPage = useListPage(filteredFoods, 12);

  const foodById = new Map(foods.map((food) => [food.id, food]));
  const categoryById = new Map(categories.map((category) => [category.id, category]));
  const stockInCart = new Map<number, number>();
  for (const item of cart) stockInCart.set(item.id, (stockInCart.get(item.id) ?? 0) + item.quantity);
  const itemCount = cart.reduce((sum, item) => sum + item.quantity, 0);
  const pricedCart = cart.map((item) => {
    const food = foodById.get(item.id);
    if (!food) return item;
    if (!item.optionId) return { ...item, name: food.name, price: food.options?.length ? item.price : food.price };
    const choice = foodChoices(food, categoryById.get(food.categoryId)).find(({ id }) => id === item.optionId);
    return choice ? { ...item, name: food.name, optionName: choice.name, price: choice.price } : item;
  });
  const visibleCart = cartExpanded ? pricedCart : pricedCart.slice(0, listPreviewSize);
  const totals = totalsFor(pricedCart, business);
  const checkoutAttempt = useRef<{ input: string; key: string } | null>(null);
  const optionFood = choosingFood === null ? undefined : foodById.get(choosingFood);

  function updateCart(food: Omit<BillLine, "quantity">, amount: number) {
    const limit = saleLimit(foodById.get(food.id));
    const key = billLineKey(food);
    setCart((current) => {
      const used = current.reduce((sum, item) => item.id === food.id ? sum + item.quantity : sum, 0);
      if (amount > 0 && used >= limit) return current;
      const line = current.find((item) => billLineKey(item) === key);
      if (!line) return amount > 0 ? [...current, { ...food, quantity: amount }] : current;
      const quantity = line.quantity + amount;
      if (quantity <= 0) return current.filter((item) => billLineKey(item) !== key);
      return current.map((item) => billLineKey(item) === key ? { ...item, quantity } : item);
    });
    if (amount > 0) setNotice(`${billLineLabel(food)} added to the bill.`);
  }

  function completeBill(payment: PaymentMethod, printReceipt: boolean, received?: number) {
    if (!cart.length) return;
    const checkout = {
      ...order,
      lines: pricedCart.map(({ id, optionId, price, quantity }) => ({ id, optionId, price, quantity })),
      payment, received, currency: business.currency, gstComponentRate: business.gstComponentRate,
    };
    const input = JSON.stringify(checkout);
    if (checkoutAttempt.current?.input !== input) checkoutAttempt.current = { input, key: crypto.randomUUID() };
    void mutation.run({ kind: "checkout", checkout: { ...checkout, key: checkoutAttempt.current.key } }, (bill) => {
      if (!bill) return;
      checkoutAttempt.current = null;
      setCart([]);
      setCartExpanded(false);
      setOrder(initialOrder);
      setPaymentOpen(false);
      setNotice("");
      setCompleted({ bill, printReceipt });
    });
  }

  function startNewBill() {
    setCompleted(null);
    setQuery("");
    setActiveCategory(null);
    foodPage.setPage(1);
    requestAnimationFrame(() => catalogHeading.current?.focus());
  }

  function toggleHold() {
    void mutation.run({ kind: "hold", bill: held ? null : { ...order, lines: cart } }, () => {
      setNotice(held ? "Bill resumed." : "Bill held. You can resume it when you return.");
    });
  }

  return <div className={common.shell}>
    <WorkspaceNavigation styles={common} current="/billing" open={menuOpen} onClose={closeMenu} />
    <main className={common.main}>
      <header className={common.topbar}>
        <div className={common.pageIntro}>
          <button className={common.menuButton} type="button" onClick={() => setMenuOpen(true)} aria-label="Open navigation"><Menu /></button>
          <div><p>Point of sale</p><h1>New bill</h1></div>
        </div>
        <div className="flex items-center gap-2">
          {canPrint && <Button type="button" variant="outline" className="min-h-11 min-w-11 px-2 sm:px-3" onClick={() => setPrinterSetupOpen(true)} aria-label="Printer setup">
            <Printer aria-hidden="true" /><span className="hidden sm:inline">Printer setup</span>
          </Button>}
          <WorkspaceProfile styles={common} />
        </div>
      </header>
      <div className={styles.page}>
        <div className={styles.workspace}>
          <section className={styles.catalogue} aria-label="Food catalogue">
            <div className={styles.catalogueHeading}>
              <h2 ref={catalogHeading} tabIndex={-1}>Food catalogue</h2>
              {foodPage.pageCount === 1 && <p className={styles.foodCount}>{filteredFoods.length} foods</p>}
            </div>
            <label className={styles.searchBox}>
              <Search aria-hidden="true" />
              <input value={query} onChange={(event) => { setQuery(event.target.value); foodPage.setPage(1); }} placeholder="Search foods by name…" aria-label="Search foods" />
              {query && <button type="button" onClick={() => { setQuery(""); foodPage.setPage(1); }} aria-label="Clear search"><X aria-hidden="true" /></button>}
            </label>
            <CategoryFilters categories={availableCategories} selected={activeCategory} onSelect={(category) => {
              setActiveCategory(category);
              foodPage.setPage(1);
            }} />
            {foodPage.pageCount > 1 && <ListPagination pagination={foodPage} label="foods" singular="food" className={styles.cataloguePagination} />}
            {filteredFoods.length ? <div className={styles.foodGrid}>
              {foodPage.items.map((food) => {
                const inCart = cart.find((item) => item.id === food.id && !item.optionId);
                const hasOptions = Boolean(food.options?.length);
                return <article className={styles.foodCard} key={food.id}>
                  <div className={`${styles.foodVisual} ${styles[food.tone] ?? ""}`} aria-hidden="true">
                    {/* eslint-disable-next-line @next/next/no-img-element -- Local file preview. */}
                    {food.image ? <img src={food.image} alt="" /> : <span>{food.emoji}</span>}
                  </div>
                  <div className={styles.foodDetails}><span className={styles.foodCategory}>{categoryById.get(food.categoryId)?.name}</span><h2>{food.name}</h2></div>
                  <div className={styles.foodFooter}>
                    <strong>{hasOptions && "From "}{money.format(food.price)}</strong>
                    {inCart && !hasOptions
                      ? <QuantityControl name={food.name} quantity={inCart.quantity} limit={saleLimit(food)} held={held} onChange={(amount) => updateCart({ id: food.id, name: food.name, price: food.price }, amount)} />
                      : <button className={styles.addFood} type="button"
                          disabled={held || saleLimit(food) <= (stockInCart.get(food.id) ?? 0)}
                          onClick={() => hasOptions ? setChoosingFood(food.id) : updateCart({ id: food.id, name: food.name, price: food.price }, 1)}
                          aria-label={food.quantity === 0 ? undefined : hasOptions ? `Choose options for ${food.name}` : `Add ${food.name}`}>
                          {food.quantity === 0 ? "Sold out" : <><Plus aria-hidden="true" /><span>{hasOptions ? "Options" : "Add"}</span></>}
                        </button>}
                  </div>
                </article>;
              })}
            </div> : <div className={styles.emptyFoods}><CookingPot aria-hidden="true" /><strong>No foods found</strong><span>Try a different search or category.</span><button type="button" onClick={() => { setQuery(""); setActiveCategory(null); }}>Show all foods</button></div>}
          </section>
          <aside className={`${styles.billPanel} ${cartOpen ? styles.billOpen : ""}`} aria-label="Current bill">
            <div className={styles.mobileSheetHandle} />
            <div className={styles.billHeader}>
              <h2>Current bill</h2>
              {held && <span className={styles.heldButton}><Check aria-hidden="true" /> Held</span>}
              <button type="button" className={styles.closeCart} onClick={() => setCartOpen(false)} aria-label="Close current bill"><X /></button>
            </div>
            <div id={cartListId} ref={cartList} className={styles.cartItems}>
              {cart.length ? visibleCart.map((item) => {
                const food = foodById.get(item.id);
                const label = billLineLabel(item);
                const limit = item.quantity + saleLimit(food) - (stockInCart.get(item.id) ?? 0);
                return <article className={styles.cartItem} key={billLineKey(item)}>
                  <span className={`${styles.cartEmoji} ${styles[food?.tone ?? ""] ?? ""}`} aria-hidden="true">{food?.emoji}</span>
                  <div className={styles.cartCopy}><strong>{label}</strong><span>{money.format(item.price)} each</span>
                    <QuantityControl name={label} quantity={item.quantity} limit={limit} held={held} onChange={(amount) => updateCart(item, amount)} compact />
                  </div>
                  <div className={styles.cartPrice}><strong>{money.format(item.price * item.quantity)}</strong>
                    <button type="button" disabled={held} onClick={() => setCart((current) => current.filter((line) => billLineKey(line) !== billLineKey(item)))} aria-label={`Remove ${label} from bill`}><Trash2 aria-hidden="true" /></button>
                  </div>
                </article>;
              }) : <div className={styles.emptyBill}><ShoppingBag aria-hidden="true" /><strong>Your bill is empty</strong><span>Add foods from the menu to get started.</span></div>}
            </div>
            {cart.length > listPreviewSize && <div className={styles.cartToggle}>
              <ListToggle id={cartListId} label="Current bill items" remaining={cart.length - listPreviewSize} expanded={cartExpanded} onToggle={() => {
                if (cartExpanded) cartList.current?.scrollTo({ top: 0 });
                setCartExpanded(!cartExpanded);
              }} />
            </div>}
            <div className={styles.summary}>
              <div><span>Subtotal</span><strong>{money.format(totals.subtotal)}</strong></div>
              <div><span>CGST ({business.gstComponentRate}%)</span><strong>{money.format(totals.cgst)}</strong></div>
              <div><span>SGST ({business.gstComponentRate}%)</span><strong>{money.format(totals.sgst)}</strong></div>
              <div><span>Round off</span><strong>{money.format(totals.roundOff)}</strong></div>
              <div className={styles.grandTotal} aria-live="polite"><span>Grand total</span><strong>{money.format(totals.total)}</strong></div>
            </div>
            <div className={styles.billActions}>
              <button className={styles.holdBill} type="button" onClick={toggleHold} disabled={!cart.length || mutation.pending}>{held ? "Resume bill" : "Hold bill"}</button>
              <button className={styles.checkout} type="button" onClick={() => { mutation.clearError(); setCartOpen(false); setPaymentOpen(true); }} disabled={!cart.length || held || mutation.pending}><ReceiptText aria-hidden="true" /> Checkout</button>
            </div>
          </aside>
        </div>

        <button className={styles.mobileCart} type="button" onClick={() => setCartOpen(true)} aria-expanded={cartOpen} aria-label={`Open current bill with ${itemCount} items`}>
          <span className={styles.mobileCartIcon}><ShoppingBag aria-hidden="true" /><i>{itemCount}</i></span><span><small>Current bill</small><strong>{money.format(totals.total)}</strong></span><span>View bill</span>
        </button>
        {!paymentOpen && mutation.error && <p className={styles.notice} role="alert">{mutation.error}</p>}
        {notice && !mutation.error && <div className={styles.notice} role="status"><Check aria-hidden="true" />{notice}<button type="button" onClick={() => setNotice("")} aria-label="Dismiss message"><X aria-hidden="true" /></button></div>}
        {cartOpen && <button className={styles.billScrim} type="button" tabIndex={-1} aria-label="Dismiss current bill" onClick={() => setCartOpen(false)} />}
        {optionFood && <WorkspaceDialog titleId="food-options-title" onClose={() => setChoosingFood(null)} className={styles.optionsModal}>
          <header className="flex items-center justify-between gap-3">
            <h2 id="food-options-title" className="text-xl font-bold">{optionFood.name}</h2>
            <Button type="button" variant="outline" className="min-h-11 min-w-11" aria-label="Close options" onClick={() => setChoosingFood(null)}><X aria-hidden="true" /></Button>
          </header>
          <p className="mt-2 text-sm text-[var(--muted)]">Choose an option to add to the bill.</p>
          <div className="mt-4 grid gap-2">
            {foodChoices(optionFood, categoryById.get(optionFood.categoryId)).map((option) => (
              <Button key={option.id} type="button" variant="outline" className="min-h-11 w-full justify-between gap-3 text-left whitespace-normal"
                disabled={held || saleLimit(optionFood) <= (stockInCart.get(optionFood.id) ?? 0)}
                onClick={() => {
                  updateCart({ id: optionFood.id, name: optionFood.name, price: option.price, optionId: option.id, optionName: option.name }, 1);
                  setChoosingFood(null);
                }}>
                <span>{option.name}</span><strong>{money.format(option.price)}</strong>
              </Button>
            ))}
          </div>
        </WorkspaceDialog>}
        {paymentOpen && <PaymentDialog total={totals.total} order={order} onOrderChange={setOrder} onClose={() => { if (!mutation.pending) { mutation.clearError(); setPaymentOpen(false); } }} onComplete={completeBill} pending={mutation.pending} error={mutation.error} />}
        {completed && <PaymentSuccess bill={completed.bill} printReceipt={completed.printReceipt} onNewBill={startNewBill} />}
        {printerSetupOpen && canPrint && <WorkspaceDialog titleId="device-printer-title" onClose={() => setPrinterSetupOpen(false)} className={styles.paymentModal}>
          <header><button type="button" onClick={() => setPrinterSetupOpen(false)} aria-label="Close printer setup"><X aria-hidden="true" /></button><h2 id="device-printer-title">Printer setup</h2></header>
          <DevicePrinterSetup />
        </WorkspaceDialog>}
      </div>
    </main>
  </div>;
}

function CategoryFilters({ categories, selected, onSelect }: {
  categories: Category[]; selected: number | null; onSelect: (category: number | null) => void;
}) {
  const id = useId();
  const scroller = useRef<HTMLDivElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState({ overflow: false, left: false, right: false });

  const updatePosition = useCallback(() => {
    const outer = scroller.current;
    const view = viewport.current;
    const list = track.current;
    if (!outer || !view || !list) return;
    const overflow = list.scrollWidth > outer.clientWidth;
    const left = view.scrollLeft > 1;
    const right = view.scrollLeft + view.clientWidth < view.scrollWidth - 1;
    setPosition((old) => old.overflow === overflow && old.left === left && old.right === right
      ? old : { overflow, left, right });
  }, []);

  useEffect(() => {
    const observer = new ResizeObserver(updatePosition);
    for (const element of [scroller.current, viewport.current, track.current]) {
      if (element) observer.observe(element);
    }
    return () => observer.disconnect();
  }, [updatePosition]);

  function scroll(direction: -1 | 1) {
    const view = viewport.current;
    if (view) view.scrollBy({ left: direction * view.clientWidth * .8 });
  }

  return <div ref={scroller} className={styles.categoryScroller}>
    {position.overflow && <button type="button" className={styles.categoryArrow} aria-label="Scroll categories left"
      aria-controls={id} disabled={!position.left} onClick={() => scroll(-1)}><ChevronLeft aria-hidden="true" /></button>}
    <div id={id} ref={viewport} className={styles.categoryViewport} role="region" aria-label="Food categories"
      tabIndex={position.overflow ? 0 : undefined} onScroll={updatePosition}>
      <div ref={track} className={styles.categoryList}>
        <button type="button" onClick={() => onSelect(null)} className={selected === null ? styles.categoryActive : ""}
          aria-pressed={selected === null}><UtensilsCrossed aria-hidden="true" /> All</button>
        {categories.map(({ id, name }) => <button type="button" key={id} onClick={() => onSelect(id)}
          className={selected === id ? styles.categoryActive : ""} aria-pressed={selected === id}>{name}</button>)}
      </div>
    </div>
    {position.overflow && <button type="button" className={styles.categoryArrow} aria-label="Scroll categories right"
      aria-controls={id} disabled={!position.right} onClick={() => scroll(1)}><ChevronRight aria-hidden="true" /></button>}
  </div>;
}

function PaymentSuccess({ bill, printReceipt, onNewBill }: { bill: Bill; printReceipt: boolean; onNewBill: () => void }) {
  const { paper, allows } = useWorkspace();
  const canPrint = allows("Print bills");
  const [printStatus, setPrintStatus] = useState<"idle" | "setup" | "requested" | "failed">("idle");
  const attempted = useRef(false);
  const money = currencyFormatter(bill.business.currency);

  function printSavedReceipt() {
    try {
      window.print();
      setPrintStatus("requested");
    } catch {
      setPrintStatus("failed");
    }
  }

  const printAfterSave = useEffectEvent(() => {
    if (!canPrint || !printReceipt || attempted.current) return;
    attempted.current = true;
    if (automaticReceiptPrintingEnabled()) printSavedReceipt();
    else setPrintStatus("setup");
  });

  useEffect(() => {
    if (!canPrint || !printReceipt) return;
    const frame = requestAnimationFrame(() => printAfterSave());
    return () => cancelAnimationFrame(frame);
  }, [canPrint, printReceipt]);

  return <>
    <WorkspaceDialog titleId="payment-success-title" onClose={onNewBill} className={styles.successModal}>
      <header className={styles.successHeader}>
        <span className={styles.successIcon}><Check aria-hidden="true" /></span>
        <h2 id="payment-success-title">Payment successful</h2>
        <p>{bill.id} saved</p>
      </header>
      <div className={styles.successTotal}>
        <span>Amount paid</span>
        <strong>{money.format(bill.total)}</strong>
      </div>
      <dl className={styles.successDetails}>
        <div><dt>Payment method</dt><dd>{bill.payment}</dd></div>
        <div><dt>Order type</dt><dd>{bill.orderType}</dd></div>
        {bill.customerName && <div><dt>Customer</dt><dd>{bill.customerName}</dd></div>}
        {bill.received !== undefined && <div><dt>Cash received</dt><dd>{money.format(bill.received)}</dd></div>}
        {bill.change !== undefined && <div><dt>Change to return</dt><dd>{money.format(bill.change)}</dd></div>}
      </dl>
      {canPrint && <div className="mt-3 grid justify-items-center gap-2 text-center text-sm">
        {printStatus === "setup" && <p role="status">Automatic printing is off. Print this receipt below, then open Printer setup on the New bill page.</p>}
        {printStatus === "failed" && <p className="text-rose-800" role="alert">Bill saved. Couldn’t start printing.</p>}
        {printStatus === "requested" && <p role="status">Print requested. Check the receipt printer.</p>}
        <Button type="button" variant="outline" onClick={() => { attempted.current = true; printSavedReceipt(); }}>
          <Printer aria-hidden="true" /> {printStatus === "requested" ? "Reprint receipt" : "Print receipt"}
        </Button>
      </div>}
      <button className={styles.completePayment} type="button" onClick={onNewBill}><Plus aria-hidden="true" /> New bill</button>
    </WorkspaceDialog>
    {canPrint && <ReceiptPrintContent><RestaurantReceipt bill={bill} paper={paper} /></ReceiptPrintContent>}
  </>;
}

function QuantityControl({ name, quantity, limit, held, onChange, compact }: {
  name: string; quantity: number; limit: number; held: boolean; onChange: (amount: number) => void; compact?: boolean;
}) {
  return <div className={compact ? styles.cartStepper : styles.foodStepper} aria-label={`${name} quantity`}>
    <button type="button" disabled={held} onClick={() => onChange(-1)} aria-label={`Remove one ${name}`}><Minus aria-hidden="true" /></button>
    <span>{quantity}</span>
    <button type="button" disabled={held || quantity >= limit} onClick={() => onChange(1)} aria-label={`Add one ${name}`}><Plus aria-hidden="true" /></button>
  </div>;
}

function PaymentDialog({ total, order, onOrderChange, onClose, onComplete, pending, error }: {
  total: number;
  order: OrderDetails;
  onOrderChange: (order: OrderDetails) => void;
  onClose: () => void;
  onComplete: (method: PaymentMethod, printReceipt: boolean, received?: number) => void;
  pending: boolean;
  error: string;
}) {
  const { money, business, allows } = useWorkspace();
  const canPrint = allows("Print bills");
  const [printReceipt, setPrintReceipt] = useState(true);
  const [method, setMethod] = useState<PaymentMethod>("Cash");
  const [received, setReceived] = useState(total.toFixed(2));
  const cash = method === "Cash";
  const valid = !cash || (received.trim().length > 0 && Number.isFinite(Number(received)) && Number(received) >= total);
  const change = cash && valid ? Math.round((Number(received) - total) * 100) / 100 : 0;

  return <WorkspaceDialog titleId="payment-title" onClose={onClose} className={styles.paymentModal}>
    <header><button type="button" onClick={onClose} aria-label="Back to bill"><X /></button><div><p>Checkout</p><h2 id="payment-title">Payment</h2></div></header>
    <div className={styles.paymentTotal}><span>Grand total</span><strong>{money.format(total)}</strong></div>
    <div className={styles.orderDetails}>
      <label className="workspace-field">Customer name <input autoComplete="off" maxLength={80} placeholder="Optional" value={order.customerName} onChange={(event) => onOrderChange({ ...order, customerName: event.target.value })} /></label>
      <label className="workspace-field">Order type
        <select value={order.orderType} onChange={(event) => onOrderChange({ ...order, orderType: event.target.value === "Dine In" ? "Dine In" : "Pick Up" })}>
          <option>Dine In</option>
          <option>Pick Up</option>
        </select>
      </label>
    </div>
    <fieldset className={styles.methodField}><legend>Payment method</legend>
      <div>{paymentMethods.map((label) => {
        const Icon = label === "Cash" ? Banknote : label === "Card" ? CreditCard : Smartphone;
        return <button type="button" key={label} className={method === label ? styles.methodActive : ""} onClick={() => setMethod(label)} aria-pressed={method === label}><Icon />{label}</button>;
      })}</div>
    </fieldset>
    {cash ? <label className={styles.receivedField}><span>Received amount <small>{business.currency}</small></span>
      <input inputMode="decimal" type="number" min={total} step="0.01" aria-label="Received amount" value={received} onChange={(event) => setReceived(event.target.value)} />
      {!valid && <small role="status">Enter at least {money.format(total)}.</small>}
    </label> : <div className={styles.digitalPayment}><Smartphone /><span><strong>{method} selected</strong><small>Collect {money.format(total)} from the customer, then confirm below.</small></span></div>}
    {cash && <div className={styles.changeRow}><span>Change</span><strong>{money.format(change)}</strong></div>}
    {error && <p className="mt-3 text-sm text-rose-800" role="alert">{error}</p>}
    {canPrint && <label className="mt-2 flex min-h-11 cursor-pointer items-center gap-2 text-sm font-medium">
      <input className="size-4 accent-[var(--brand)]" type="checkbox" checked={printReceipt} disabled={pending} onChange={(event) => setPrintReceipt(event.target.checked)} />
      Print receipt
    </label>}
    <button className={styles.completePayment} type="button" disabled={!valid || pending} onClick={() => onComplete(method, canPrint && printReceipt, cash ? Number(received) : undefined)}><CheckCircle2 /> {pending ? "Saving bill…" : "Complete payment"}</button>
  </WorkspaceDialog>;
}
