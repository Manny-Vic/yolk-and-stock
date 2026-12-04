import { create } from "zustand";
import { persist } from "zustand/middleware";

import { calcOrder, perCaseDiscountCents, validateDiscount } from "@/lib/calc";
import { addDaysISO, fmtCases, fmtPeso, snapQty, todayISO } from "@/lib/money";
import type {
  Account,
  AuditEntry,
  CashEntry,
  Customer,
  DiscountType,
  Expense,
  ExpenseCorrection,
  FulfillmentStatus,
  Order,
  OrderLine,
  OrderRefund,
  Payment,
  PaymentMethod,
  Product,
  PurchaseOrder,
  Settings,
  Shift,
  Staff,
  Supplier,
} from "@/lib/types";
import { shiftSummary } from "@/lib/shift";
import { refundableByMethod } from "@/lib/refund";
import { landedCostPerCase, weightedAverageCost } from "@/lib/costing";
import { purchasePayable, purchaseTotal, returnableCases } from "@/lib/derive";
import {
  SEED_ACCOUNTS,
  SEED_AUDIT,
  SEED_CASH_ENTRIES,
  SEED_CUSTOMERS,
  SEED_EXPENSES,
  SEED_ORDERS,
  SEED_PRODUCTS,
  SEED_PURCHASES,
  SEED_SEQ,
  SEED_SETTINGS,
  SEED_SUPPLIERS,
} from "./seed";

const uid = () => Math.random().toString(36).slice(2, 10);
const now = () => new Date().toISOString();

export const METHOD_ACCOUNT: Record<Exclude<PaymentMethod, "credit">, string> = {
  cash: "acc-cash",
  gcash: "acc-gcash",
  maya: "acc-maya",
  bank: "acc-bank",
};

/** Total cases of one product across all lines of an order (an order can have several lines per product). */
function qtyOf(lines: { productId: string; qty: number }[], productId: string): number {
  return snapQty(lines.filter((l) => l.productId === productId).reduce((sum, l) => sum + l.qty, 0));
}

export const METHOD_LABEL: Record<PaymentMethod, string> = {
  cash: "Cash",
  gcash: "GCash",
  maya: "Maya",
  bank: "Bank transfer",
  credit: "Credit / utang",
};

export interface CartLine extends OrderLine {}

export interface Cart {
  lines: OrderLine[];
  customerId: string | null;
  customerName: string;
  customerAddress: string;
  source: string;
  sourceDetail: string;
  notes: string;
  staffNotes: string;
  fulfillment: "delivery" | "pickup";
  requestedDate: string;
  deliveryFee: number;
  orderDiscount: number;
  orderDiscountType: DiscountType;
}

export const emptyCart = (): Cart => ({
  lines: [],
  customerId: null,
  customerName: "Walk-in Customer",
  customerAddress: "",
  source: "Walk-in",
  sourceDetail: "",
  notes: "",
  staffNotes: "",
  fulfillment: "delivery",
  requestedDate: "",
  deliveryFee: 0,
  orderDiscount: 0,
  orderDiscountType: "fixed",
});

export interface NewPayment {
  method: PaymentMethod;
  amount: number;
  reference?: string | undefined;
  verified?: boolean | undefined;
  /** Credit sales only; falls back to the customer's terms */
  dueDate?: string | undefined;
}

export interface StoreState {
  products: Product[];
  customers: Customer[];
  suppliers: Supplier[];
  orders: Order[];
  expenses: Expense[];
  accounts: Account[];
  cashEntries: CashEntry[];
  purchases: PurchaseOrder[];
  auditLog: AuditEntry[];
  settings: Settings;
  cart: Cart;
  nextSeqOrder: number;
  nextSeqPurchase: number;
  staff: Staff[];
  shifts: Shift[];
  /** Staff member currently using this device — never synced, cleared on reload */
  activeStaffId: string | null;

  // Staff & shifts
  addStaff: (s: Staff) => void;
  removeStaff: (id: string) => void;
  setStaffPinHash: (id: string, pinHash: string) => void;
  signInStaff: (id: string) => void;
  signOutStaff: () => void;
  openShift: (openingFloat: number) => void;
  closeShift: (countedCash: number, notes?: string) => Shift | null;
  /** Replace synced business data with a snapshot (cloud load / restore) */
  applySnapshot: (data: Partial<SyncedState>) => void;

  // Cart / POS
  addToCart: (productId: string, qty?: number) => void;
  setLineQty: (lineId: string, qty: number) => void;
  setLinePrice: (lineId: string, centavos: number) => void;
  setLineDiscount: (lineId: string, value: number, type: DiscountType) => string | null;
  resetLinePrice: (lineId: string) => void;
  removeLine: (lineId: string) => void;
  updateCart: (patch: Partial<Cart>) => void;
  clearCart: () => void;
  loadOrderToCart: (orderId: string) => void;

  // Bulk data clearing
  clearOrders: () => void;
  clearPurchases: () => void;
  clearCustomers: () => void;
  clearExpenses: () => void;
  clearCashFlow: () => void;
  clearAllData: () => void;

  // Orders
  completeOrder: (payments: NewPayment[]) => string;
  setOrderStatus: (orderId: string, status: FulfillmentStatus) => void;
  /**
   * Take the payments of a CANCELLED order back out of the accounts.
   * "returned": the customer is given the money now (dated today, current shift).
   * "void": no money was really received (dated and tagged like the original sale, so old totals correct themselves).
   * Returns an error message or null.
   */
  refundOrder: (orderId: string, mode: "returned" | "void", reason?: string) => string | null;
  recordPayment: (
    orderId: string,
    input: {
      method: Exclude<PaymentMethod, "credit">;
      amount: number;
      reference?: string | undefined;
      verified?: boolean | undefined;
    },
  ) => void;
  deleteDraftOrder: (orderId: string) => void;

  // Inventory
  adjustStock: (productId: string, delta: number, reason: string, note?: string) => void;
  updateProduct: (productId: string, patch: Partial<Pick<Product, "name" | "defaultPrice" | "cost" | "reorderThreshold" | "supplierId" | "group" | "sellByTray">>) => void;
  /**
   * Put products in a new order (ids of ALL products, in display order). Optionally change some
   * products' variety group at the same time (undefined = no group).
   */
  arrangeProducts: (order: string[], groups?: Record<string, string | undefined>) => void;
  addProduct: (p: Omit<Product, "id" | "reserved">) => void;

  // Customers / suppliers
  addCustomer: (c: Omit<Customer, "id">) => void;
  updateCustomer: (id: string, patch: Partial<Customer>) => void;
  addSupplier: (s: Omit<Supplier, "id">) => void;

  // Purchasing
  addPurchase: (input: { supplierId: string; items: { productId: string; qty: number; cost: number }[]; deliveryCost: number; expectedDate?: string | undefined; termsDays?: number | undefined }) => void;
  /** Send cases back to the supplier; lowers stock and what we owe (refund into accountId if already overpaid) */
  returnPurchase: (purchaseId: string, productId: string, qty: number, reason: string, refundAccountId: string) => string | null;
  receivePurchase: (purchaseId: string, accepted: Record<string, number>, date: string) => void;
  payPurchase: (purchaseId: string, amount: number, accountId: string) => void;

  // Money
  addExpense: (e: Omit<Expense, "id">) => void;
  /**
   * Correct an expense's amount without deleting the old one: the old amount stays in
   * the expense's history, and the account gets a balancing cash entry. Returns an error message or null.
   */
  correctExpense: (id: string, newAmount: number, reason?: string) => string | null;
  addCashEntry: (e: Omit<CashEntry, "id">) => void;

  updateSettings: (patch: Partial<Settings>) => void;
  /** Set every account's opening balance to zero. */
  zeroAccountBalances: () => void;
  /** Change an account's name or opening balance (centavos). */
  updateAccount: (id: string, patch: Partial<Pick<Account, "name" | "opening">>) => void;
  resetDemo: () => void;
  /** Wipe all sample/business records for a clean start. Keeps store settings and staff PINs. */
  startFresh: () => void;
}

/** Keys of the store that are business data shared across devices. */
export const SYNCED_KEYS = [
  "products",
  "customers",
  "suppliers",
  "orders",
  "expenses",
  "accounts",
  "cashEntries",
  "purchases",
  "auditLog",
  "settings",
  "nextSeqOrder",
  "nextSeqPurchase",
  "staff",
  "shifts",
] as const;
export type SyncedState = Pick<StoreState, (typeof SYNCED_KEYS)[number]>;

export function pickSynced(s: StoreState): SyncedState {
  const out: Record<string, unknown> = {};
  for (const k of SYNCED_KEYS) out[k] = s[k];
  return out as SyncedState;
}

type AuditCtx = { auditLog: AuditEntry[]; staff?: Staff[]; activeStaffId?: string | null };

function staffName(state: AuditCtx): string | undefined {
  return state.staff?.find((x) => x.id === state.activeStaffId)?.name;
}

function audit(state: AuditCtx, action: string, detail: string): AuditEntry[] {
  return [{ ts: now(), action, detail, by: staffName(state) }, ...state.auditLog].slice(0, 500);
}

/** Id of the shift currently open, if any. */
export function openShiftId(state: { shifts: Shift[] }): string | undefined {
  return state.shifts.find((x) => !x.closedAt)?.id;
}

function freshSeed() {
  return {
    products: SEED_PRODUCTS.map((p) => ({ ...p })),
    customers: SEED_CUSTOMERS.map((c) => ({ ...c })),
    suppliers: SEED_SUPPLIERS.map((s) => ({ ...s })),
    orders: SEED_ORDERS.map((o) => ({ ...o, lines: o.lines.map((l) => ({ ...l })), payments: o.payments.map((p) => ({ ...p })) })),
    expenses: SEED_EXPENSES.map((e) => ({ ...e })),
    accounts: SEED_ACCOUNTS.map((a) => ({ ...a })),
    cashEntries: SEED_CASH_ENTRIES.map((e) => ({ ...e })),
    purchases: SEED_PURCHASES.map((p) => ({ ...p, items: p.items.map((i) => ({ ...i })) })),
    auditLog: SEED_AUDIT.map((a) => ({ ...a })),
    settings: { ...SEED_SETTINGS },
    cart: emptyCart(),
    nextSeqOrder: SEED_SEQ.order,
    nextSeqPurchase: SEED_SEQ.purchase,
  };
}

export const useStore = create<StoreState>()(
  persist(
    (set, get) => ({
      ...freshSeed(),
      staff: [],
      shifts: [],
      activeStaffId: null,

      // ---------- Staff & shifts ----------
      addStaff: (member) =>
        set((state) => ({
          staff: [...state.staff, member],
          auditLog: audit(state, "Staff added", `${member.name} (${member.role})`),
        })),
      removeStaff: (id) =>
        set((state) => {
          const m = state.staff.find((x) => x.id === id);
          if (!m) return {};
          const owners = state.staff.filter((x) => x.role === "owner");
          if (m.role === "owner" && owners.length <= 1) return {};
          return {
            staff: state.staff.filter((x) => x.id !== id),
            activeStaffId: state.activeStaffId === id ? null : state.activeStaffId,
            auditLog: audit(state, "Staff removed", m.name),
          };
        }),
      setStaffPinHash: (id, pinHash) =>
        set((state) => ({
          staff: state.staff.map((x) => (x.id === id ? { ...x, pinHash } : x)),
          auditLog: audit(state, "PIN changed", state.staff.find((x) => x.id === id)?.name ?? id),
        })),
      signInStaff: (id) =>
        set((state) => ({
          activeStaffId: id,
          auditLog: audit({ ...state, activeStaffId: id }, "Staff signed in", state.staff.find((x) => x.id === id)?.name ?? id),
        })),
      signOutStaff: () => set({ activeStaffId: null, cart: emptyCart() }),

      openShift: (openingFloat) => {
        const st = get();
        if (openShiftId(st)) throw new Error("A shift is already open. Close it first.");
        const me = st.staff.find((x) => x.id === st.activeStaffId);
        if (!me) throw new Error("Sign in with your PIN first.");
        if (openingFloat < 0) throw new Error("Opening float cannot be negative.");
        const shift: Shift = { id: `SH-${uid()}`, staffId: me.id, staffName: me.name, openedAt: now(), openingFloat };
        set((state) => ({
          shifts: [shift, ...state.shifts],
          auditLog: audit(state, "Shift opened", `${me.name} — opening float ${fmtPeso(openingFloat)}`),
        }));
      },

      closeShift: (countedCash, notes) => {
        const st = get();
        const id = openShiftId(st);
        const shift = st.shifts.find((x) => x.id === id);
        if (!shift) return null;
        if (countedCash < 0) throw new Error("Counted cash cannot be negative.");
        const expectedCash = shiftSummary(shift, st.cashEntries).expectedCash;
        const closed: Shift = {
          ...shift,
          closedAt: now(),
          closedBy: staffName(st),
          countedCash,
          expectedCash,
          notes: notes || undefined,
        };
        const diff = countedCash - expectedCash;
        set((state) => ({
          shifts: state.shifts.map((x) => (x.id === shift.id ? closed : x)),
          auditLog: audit(
            state,
            "Shift closed",
            `Expected ${fmtPeso(expectedCash)}, counted ${fmtPeso(countedCash)} — ${diff === 0 ? "balanced" : diff > 0 ? `over ${fmtPeso(diff)}` : `short ${fmtPeso(-diff)}`}`,
          ),
        }));
        return closed;
      },

      applySnapshot: (data) => {
        const patch: Record<string, unknown> = {};
        for (const k of SYNCED_KEYS) if (data[k] !== undefined) patch[k] = data[k];
        set(patch as Partial<StoreState>);
      },

      // ---------- Cart / POS ----------
      addToCart: (productId, qty = 1) => {
        const st = get();
        const p = st.products.find((x) => x.id === productId);
        if (!p) return;
        set((state) => {
          let lines = state.cart.lines;
          if (!state.settings.separateLinesOnRepeat) {
            const existing = lines.find((l) => l.productId === productId);
            if (existing) {
              lines = lines.map((l) => (l.id === existing.id ? { ...l, qty: snapQty(l.qty + qty) } : l));
              return { cart: { ...state.cart, lines } };
            }
          }
          const line: OrderLine = {
            id: uid(),
            productId,
            productName: p.name,
            qty,
            unitPrice: p.defaultPrice,
            discount: 0,
            discountType: "fixed",
            unitCost: p.cost,
          };
          return { cart: { ...state.cart, lines: [...lines, line] } };
        });
      },

      setLineQty: (lineId, qty) => {
        set((state) => {
          if (qty <= 0) {
            return { cart: { ...state.cart, lines: state.cart.lines.filter((l) => l.id !== lineId) } };
          }
          return {
            cart: { ...state.cart, lines: state.cart.lines.map((l) => (l.id === lineId ? { ...l, qty: snapQty(qty) } : l)) },
          };
        });
      },

      setLinePrice: (lineId, centavos) => {
        set((state) => {
          const line = state.cart.lines.find((l) => l.id === lineId);
          if (!line) return {};
          const price = Math.max(0, centavos);
          const product = state.products.find((p) => p.id === line.productId);
          const lines = state.cart.lines.map((l) => (l.id === lineId ? { ...l, unitPrice: price } : l));
          let auditLog = state.auditLog;
          if (product && price !== product.defaultPrice) {
            auditLog = audit(state, "Price override", `${line.productName} set to ${fmtPeso(price)}/case (default ${fmtPeso(product.defaultPrice)})`);
          }
          return { cart: { ...state.cart, lines }, auditLog };
        });
      },

      setLineDiscount: (lineId, value, type) => {
        const st = get();
        const line = st.cart.lines.find((l) => l.id === lineId);
        if (!line) return "Line not found.";
        const err = validateDiscount(value, type, line.unitPrice, st.settings.allowOverDiscount);
        if (err) return err;
        set((state) => {
          let auditLog = state.auditLog;
          const lines = state.cart.lines.map((l) => {
            if (l.id !== lineId) return l;
            if (value > 0) {
              const perCase = type === "percent" ? Math.round(l.unitPrice * (value / 100)) : value;
              auditLog = audit(state, "Discount applied", `${l.productName} −${type === "percent" ? `${value}%` : fmtPeso(perCase)}/case`);
            }
            return { ...l, discount: Math.max(0, value), discountType: type };
          });
          return { cart: { ...state.cart, lines }, auditLog };
        });
        return null;
      },

      resetLinePrice: (lineId) => {
        set((state) => {
          const line = state.cart.lines.find((l) => l.id === lineId);
          if (!line) return {};
          const product = state.products.find((p) => p.id === line.productId);
          if (!product) return {};
          return {
            cart: {
              ...state.cart,
              lines: state.cart.lines.map((l) => (l.id === lineId ? { ...l, unitPrice: product.defaultPrice } : l)),
            },
          };
        });
      },

      removeLine: (lineId) => {
        set((state) => ({ cart: { ...state.cart, lines: state.cart.lines.filter((l) => l.id !== lineId) } }));
      },

      updateCart: (patch) => set((state) => ({ cart: { ...state.cart, ...patch } })),

      clearCart: () => set({ cart: emptyCart() }),

      loadOrderToCart: (orderId) => {
        const st = get();
        const order = st.orders.find((o) => o.id === orderId);
        if (!order || order.status !== "draft") return;
        set({
          cart: {
            lines: order.lines.map((l) => ({ ...l, id: uid() })),
            customerId: order.customerId,
            customerName: order.customerName,
            customerAddress: order.customerAddress ?? "",
            source: order.source,
            sourceDetail: order.sourceDetail ?? "",
            notes: order.notes ?? "",
            staffNotes: order.staffNotes ?? "",
            fulfillment: order.fulfillment,
            requestedDate: order.requestedDate ?? "",
            deliveryFee: order.deliveryFee,
            orderDiscount: order.orderDiscount,
            orderDiscountType: order.orderDiscountType,
          },
          orders: st.orders.filter((o) => o.id !== orderId),
        });
      },

      // ---------- Orders ----------
      completeOrder: (payments) => {
        const st = get();
        const cart = st.cart;
        if (!cart.lines.length) throw new Error("Add at least one product to the order.");
        const reserve = st.settings.reserveOnConfirm;
        const stockErrors: string[] = [];
        for (const productId of new Set(cart.lines.map((l) => l.productId))) {
          const p = st.products.find((x) => x.id === productId);
          if (!p) continue;
          const available = reserve ? p.cases - p.reserved : p.cases;
          if (qtyOf(cart.lines, productId) > available + 1e-9) stockErrors.push(`${p.name} (only ${fmtCases(available)} available)`);
        }
        if (stockErrors.length) throw new Error(`Not enough stock — ${stockErrors.join("; ")}`);

        const totalPayments = payments.reduce((s, p) => s + p.amount, 0);
        const t = calcOrder({ ...cart, payments });
        if (totalPayments > t.total) throw new Error("Total payments cannot exceed the order amount.");
        if (payments.some((p) => p.amount <= 0)) throw new Error("Payment amounts must be greater than zero.");
        const credit = payments.find((p) => p.method === "credit");
        if (credit && !cart.customerId) throw new Error("Credit sales require a customer account.");
        const shiftId = openShiftId(st);
        if (!shiftId) throw new Error("Open a shift before taking orders.");

        const seq = st.nextSeqOrder;
        const id = `ORD-${seq}`;
        const today = todayISO();
        const customer = cart.customerId ? st.customers.find((c) => c.id === cart.customerId) : undefined;
        const order: Order = {
          id,
          createdAt: now(),
          date: today,
          customerId: cart.customerId,
          customerName: cart.customerName.trim() || "Walk-in Customer",
          customerAddress: cart.customerAddress.trim() || undefined,
          source: cart.source,
          sourceDetail: cart.sourceDetail || undefined,
          notes: cart.notes || undefined,
          staffNotes: cart.staffNotes || undefined,
          fulfillment: cart.fulfillment,
          requestedDate: cart.requestedDate || undefined,
          deliveryFee: t.deliveryFee,
          orderDiscount: cart.orderDiscount,
          orderDiscountType: cart.orderDiscountType,
          lines: cart.lines.map((l) => ({ ...l })),
          payments: payments.map((p) => ({
            id: uid(),
            method: p.method,
            amount: p.amount,
            reference: p.reference || undefined,
            verified: p.verified ?? p.method === "cash",
            paidAt: today,
            recordedBy: staffName(st),
            dueDate: p.method === "credit" ? p.dueDate ?? addDaysISO(today, customer?.dueDays ?? 14) : undefined,
          })),
          status: "confirmed",
          reservedCases: reserve ? t.cases : 0,
          stockDeducted: !reserve,
          staffName: staffName(st),
          shiftId,
        };

        set((state) => {
          const products = state.products.map((p) => {
            const q = qtyOf(order.lines, p.id);
            if (!q) return p;
            return reserve ? { ...p, reserved: snapQty(p.reserved + q) } : { ...p, cases: Math.max(0, snapQty(p.cases - q)) };
          });
          const cashEntries = [...state.cashEntries];
          for (const p of payments) {
            if (p.method === "credit") continue; // credit sales create no cash movement
            cashEntries.push({
              id: uid(),
              date: today,
              accountId: METHOD_ACCOUNT[p.method],
              direction: "in",
              amount: p.amount,
              kind: "sale",
              description: `${METHOD_LABEL[p.method]} payment for ${id}`,
              ref: p.reference,
              shiftId: openShiftId(state),
              by: staffName(state),
            });
          }
          const log = credit
            ? audit(state, "Order confirmed", `${id} — ${fmtPeso(t.total)} on credit`)
            : audit(state, "Order confirmed", `${id} — ${fmtPeso(t.total)}`);
          return {
            products,
            orders: [order, ...state.orders],
            cashEntries,
            auditLog: log,
            nextSeqOrder: state.nextSeqOrder + 1,
            cart: emptyCart(),
          };
        });
        return id;
      },

      refundOrder: (orderId, mode, reason) => {
        const st = get();
        const o = st.orders.find((x) => x.id === orderId);
        if (!o) return "Order not found.";
        if (o.status !== "cancelled") return "Only cancelled orders can be refunded.";
        const due = refundableByMethod(o);
        const methods = Object.keys(due) as PaymentMethod[];
        if (!methods.length) return "Nothing left to refund on this order.";
        const ts = new Date().toISOString();
        const by = staffName(st);
        const note = reason?.trim() || undefined;
        const date = mode === "void" ? o.date : todayISO();
        const shiftId = mode === "void" ? o.shiftId : openShiftId(st);
        const refunds: OrderRefund[] = methods.map((m) => ({ id: uid(), ts, amount: due[m]!, method: m, mode, reason: note, by }));
        const total = refunds.reduce((sum, r) => sum + r.amount, 0);
        set((state) => ({
          orders: state.orders.map((x) => (x.id === orderId ? { ...x, refunds: [...(x.refunds ?? []), ...refunds] } : x)),
          cashEntries: [
            ...state.cashEntries,
            ...refunds.map((r) => ({
              id: uid(),
              date,
              accountId: METHOD_ACCOUNT[r.method as Exclude<PaymentMethod, "credit">],
              direction: "out" as const,
              amount: r.amount,
              kind: "refund" as const,
              description: `${mode === "void" ? "Voided payment" : "Refund"} for cancelled ${orderId} (${METHOD_LABEL[r.method]})`,
              ref: orderId,
              shiftId,
              by,
            })),
          ],
          auditLog: audit(
            state,
            mode === "void" ? "Payment voided" : "Order refunded",
            `${orderId} — ${fmtPeso(total)}${note ? ` (${note})` : ""}`,
          ),
        }));
        return null;
      },

      setOrderStatus: (orderId, status) => {
        const st = get();
        const o = st.orders.find((x) => x.id === orderId);
        if (!o || o.status === status) return;
        let products = st.products;
        let reservedCases = o.reservedCases;

        if (status === "fulfilled" && !o.stockDeducted) {
          products = products.map((p) => {
            const q = qtyOf(o.lines, p.id);
            return q ? { ...p, cases: Math.max(0, snapQty(p.cases - q)) } : p;
          });
          reservedCases = 0;
        }
        if (status === "cancelled") {
          if (!o.stockDeducted) reservedCases = 0; // release reservation
          else {
            // return deducted stock
            products = products.map((p) => {
              const q = qtyOf(o.lines, p.id);
              return q ? { ...p, cases: snapQty(p.cases + q) } : p;
            });
          }
        }
        set((state) => ({
          products,
          orders: state.orders.map((x) =>
            x.id === orderId ? { ...x, status, reservedCases, stockDeducted: x.stockDeducted || status === "fulfilled" } : x,
          ),
          auditLog: audit(state, "Order updated", `${orderId} → ${status.replace("_", " ")}`),
        }));
      },

      recordPayment: (orderId, input) => {
        const st = get();
        const order = st.orders.find((o) => o.id === orderId);
        if (!order) throw new Error("Order not found.");
        if (input.amount <= 0) throw new Error("Enter a payment amount greater than zero.");
        const t = calcOrder(order);
        if (input.amount > t.balance) throw new Error("Payment exceeds the remaining balance.");
        const today = todayISO();
        const payment: Payment = {
          id: uid(),
          method: input.method,
          amount: input.amount,
          reference: input.reference || undefined,
          verified: input.verified ?? input.method === "cash",
          paidAt: today,
          recordedBy: staffName(get()),
        };
        set((state) => ({
          orders: state.orders.map((o) => (o.id === orderId ? { ...o, payments: [...o.payments, payment] } : o)),
          cashEntries: [
            ...state.cashEntries,
            {
              id: uid(),
              date: today,
              accountId: METHOD_ACCOUNT[input.method],
              direction: "in",
              amount: input.amount,
              kind: "customer_payment",
              description: `${METHOD_LABEL[input.method]} payment for ${orderId}`,
              ref: payment.reference,
              shiftId: openShiftId(state),
              by: staffName(state),
            },
          ],
          auditLog: audit(state, "Payment recorded", `${orderId} — ${fmtPeso(input.amount)} via ${METHOD_LABEL[input.method]}`),
        }));
      },

      deleteDraftOrder: (orderId) => {
        set((state) => ({
          orders: state.orders.filter((o) => !(o.id === orderId && o.status === "draft")),
          auditLog: audit(state, "Draft deleted", orderId),
        }));
      },

      // ---------- Inventory ----------
      adjustStock: (productId, delta, reason, note) => {
        set((state) => {
          const p = state.products.find((x) => x.id === productId);
          if (!p) return {};
          const cases = Math.max(0, snapQty(p.cases + delta));
          return {
            products: state.products.map((x) => (x.id === productId ? { ...x, cases } : x)),
            auditLog: audit(state, `Stock adjustment — ${reason}`, `${p.name} ${delta > 0 ? "+" : ""}${delta} case(s). ${note ?? ""}`.trim()),
          };
        });
      },

      updateProduct: (productId, patch) => {
        set((state) => {
          const p = state.products.find((x) => x.id === productId);
          if (!p) return {};
          let auditLog = state.auditLog;
          if (patch.defaultPrice !== undefined && patch.defaultPrice !== p.defaultPrice) {
            auditLog = audit(state, "Default price changed", `${p.name}: ${fmtPeso(p.defaultPrice)} → ${fmtPeso(patch.defaultPrice)}/case`);
          }
          return {
            products: state.products.map((x) => (x.id === productId ? { ...x, ...patch } : x)),
            auditLog,
          };
        });
      },

      arrangeProducts: (order, groups) => {
        set((state) => {
          const byId = new Map(state.products.map((p) => [p.id, p]));
          const seen = new Set<string>();
          const next: Product[] = [];
          for (const id of order) {
            const p = byId.get(id);
            if (!p || seen.has(id)) continue;
            seen.add(id);
            next.push(p);
          }
          // Never drop a product: anything not in `order` keeps its place at the end.
          for (const p of state.products) if (!seen.has(p.id)) next.push(p);
          const changed = groups ? Object.keys(groups) : [];
          return {
            products: next.map((p) =>
              changed.includes(p.id) ? { ...p, group: groups![p.id]?.trim() || undefined } : p,
            ),
          };
        });
      },

      addProduct: (input) => {
        set((state) => ({
          products: [...state.products, { ...input, id: `p${uid()}`, reserved: 0 }],
          auditLog: audit(state, "Product added", `${input.name} (${input.size}) — ${fmtPeso(input.defaultPrice)}/case, ${input.cases} case(s) opening stock`),
        }));
      },

      // ---------- Customers / suppliers ----------
      addCustomer: (c) => set((state) => ({ customers: [...state.customers, { ...c, id: `c${uid()}` }] })),
      updateCustomer: (id, patch) =>
        set((state) => ({ customers: state.customers.map((c) => (c.id === id ? { ...c, ...patch } : c)) })),
      addSupplier: (s) => set((state) => ({ suppliers: [...state.suppliers, { ...s, id: `s${uid()}` }] })),

      // ---------- Purchasing ----------
      addPurchase: (input) => {
        set((state) => {
          const po: PurchaseOrder = {
            id: `PO-${state.nextSeqPurchase}`,
            supplierId: input.supplierId,
            date: todayISO(),
            expectedDate: input.expectedDate,
            items: input.items.map((i) => ({ ...i, accepted: 0 })),
            deliveryCost: input.deliveryCost,
            status: "ordered",
            paidAmount: 0,
            termsDays: input.termsDays && input.termsDays > 0 ? input.termsDays : undefined,
            createdBy: staffName(state),
          };
          return {
            purchases: [po, ...state.purchases],
            nextSeqPurchase: state.nextSeqPurchase + 1,
            auditLog: audit(state, "Purchase order created", `${po.id} — ${input.items.length} item(s) from ${state.suppliers.find((s) => s.id === input.supplierId)?.name ?? "supplier"}`),
          };
        });
      },

      receivePurchase: (purchaseId, accepted, date) => {
        set((state) => {
          const po = state.purchases.find((p) => p.id === purchaseId);
          if (!po || po.status !== "ordered") return {};
          const items = po.items.map((it) => ({ ...it, accepted: accepted[it.productId] ?? 0 }));
          const totalAccepted = items.reduce((s, it) => s + it.accepted, 0);
          const costNotes: string[] = [];
          const products = state.products.map((p) => {
            const it = items.find((x) => x.productId === p.id);
            if (!it || it.accepted <= 0) return p;
            const landed = landedCostPerCase(it.cost, po.deliveryCost, totalAccepted);
            const cost = weightedAverageCost(p.cases, p.cost, it.accepted, landed);
            costNotes.push(`${p.name} ${fmtPeso(p.cost)} → ${fmtPeso(cost)}`);
            return { ...p, cases: p.cases + it.accepted, cost };
          });
          const dueDate = po.termsDays ? addDaysISO(date, po.termsDays) : undefined;
          return {
            purchases: state.purchases.map((x) =>
              x.id === purchaseId ? { ...po, items, status: "received", receivedDate: date, dueDate, receivedBy: staffName(state) } : x,
            ),
            products,
            auditLog: audit(state, "Goods received", `${po.id} — ${totalAccepted} case(s). Average cost: ${costNotes.join("; ")}`),
          };
        });
      },

      returnPurchase: (purchaseId, productId, qty, reason, refundAccountId) => {
        const st = get();
        const po = st.purchases.find((p) => p.id === purchaseId);
        if (!po || po.status === "ordered") return "Only received purchases can be returned.";
        const it = po.items.find((x) => x.productId === productId);
        const product = st.products.find((p) => p.id === productId);
        if (!it || !product) return "Product not on this purchase.";
        if (!Number.isInteger(qty) || qty <= 0) return "Enter whole cases to return.";
        if (qty > returnableCases(po, productId)) return `Only ${returnableCases(po, productId)} case(s) can be returned.`;
        if (qty > product.cases - product.reserved) return `Only ${product.cases - product.reserved} unreserved case(s) in stock.`;
        if (!reason.trim()) return "Enter a reason for the return.";
        const ret = { id: uid(), date: todayISO(), productId, qty, cost: it.cost, reason: reason.trim(), by: staffName(st) };
        const updated: PurchaseOrder = { ...po, returns: [...(po.returns ?? []), ret] };
        const owed = purchaseTotal(updated);
        const refund = Math.max(0, updated.paidAmount - owed);
        if (refund > 0) updated.paidAmount = owed;
        if (updated.paidAmount >= owed) updated.status = "paid";
        set((state) => ({
          purchases: state.purchases.map((x) => (x.id === purchaseId ? updated : x)),
          products: state.products.map((p) => (p.id === productId ? { ...p, cases: Math.max(0, p.cases - qty) } : p)),
          cashEntries:
            refund > 0
              ? [...state.cashEntries, { id: uid(), date: todayISO(), accountId: refundAccountId, direction: "in" as const, amount: refund, kind: "supplier_payment" as const, description: `Supplier refund for return on ${po.id}`, shiftId: openShiftId(state), by: staffName(state) }]
              : state.cashEntries,
          auditLog: audit(state, "Purchase return", `${po.id} — ${qty} case(s) ${product.name} returned (${reason.trim()}), credit ${fmtPeso(qty * it.cost)}${refund > 0 ? `, refund ${fmtPeso(refund)}` : ""}`),
        }));
        return null;
      },

      payPurchase: (purchaseId, amount, accountId) => {
        set((state) => {
          const po = state.purchases.find((p) => p.id === purchaseId);
          if (!po) return {};
          const payable = purchasePayable(po);
          if (amount <= 0 || amount > payable) return {};
          const paidAmount = po.paidAmount + amount;
          return {
            purchases: state.purchases.map((x) =>
              x.id === purchaseId
                ? { ...x, paidAmount, status: amount >= payable ? "paid" : x.status, payments: [...(x.payments ?? []), { id: uid(), date: todayISO(), amount, accountId, by: staffName(state) }] }
                : x,
            ),
            cashEntries: [
              ...state.cashEntries,
              { id: uid(), date: todayISO(), accountId, direction: "out", amount, kind: "supplier_payment", description: `Payment for ${po.id}`, shiftId: openShiftId(state), by: staffName(state) },
            ],
            auditLog: audit(state, "Supplier payment", `${po.id} — ${fmtPeso(amount)}`),
          };
        });
      },

      // ---------- Money ----------
      addExpense: (e) => {
        set((state) => ({
          expenses: [{ ...e, id: uid(), by: staffName(state) }, ...state.expenses],
          cashEntries: [
            ...state.cashEntries,
            { id: uid(), date: e.date, accountId: METHOD_ACCOUNT[e.method], direction: "out", amount: e.amount, kind: "expense", description: `${e.category} — ${e.payee}`, shiftId: openShiftId(state), by: staffName(state) },
          ],
          auditLog: audit(state, "Expense recorded", `${e.category} — ${fmtPeso(e.amount)} via ${METHOD_LABEL[e.method]}`),
        }));
      },

      correctExpense: (id, newAmount, reason) => {
        const st = get();
        const exp = st.expenses.find((x) => x.id === id);
        if (!exp) return "Expense not found.";
        const to = Math.round(newAmount);
        if (!Number.isFinite(to) || to <= 0) return "Enter an amount greater than zero.";
        if (to === exp.amount) return "That is already the current amount.";
        const note = reason?.trim() || undefined;
        set((state) => {
          const delta = to - exp.amount;
          const by = staffName(state);
          const correction: ExpenseCorrection = { id: uid(), ts: now(), from: exp.amount, to, reason: note, by };
          return {
            expenses: state.expenses.map((x) =>
              x.id === id ? { ...x, amount: to, corrections: [...(x.corrections ?? []), correction] } : x,
            ),
            // More spent → extra money out. Less spent → the difference comes back in.
            cashEntries: [
              ...state.cashEntries,
              {
                id: uid(),
                date: todayISO(),
                accountId: METHOD_ACCOUNT[exp.method],
                direction: delta > 0 ? "out" : "in",
                amount: Math.abs(delta),
                kind: "expense",
                description: `Correction: ${exp.category} — ${exp.payee} (${fmtPeso(exp.amount)} → ${fmtPeso(to)})`,
                ref: exp.id,
                shiftId: openShiftId(state),
                by,
              },
            ],
            auditLog: audit(
              state,
              "Expense corrected",
              `${exp.category} — ${exp.payee}: ${fmtPeso(exp.amount)} → ${fmtPeso(to)}${note ? ` (${note})` : ""}`,
            ),
          };
        });
        return null;
      },

      addCashEntry: (e) => {
        set((state) => ({
          cashEntries: [{ ...e, id: uid(), shiftId: e.shiftId ?? openShiftId(state), by: e.by ?? staffName(state) }, ...state.cashEntries],
          auditLog: audit(state, "Cash entry", `${e.kind.replace("_", " ")} — ${fmtPeso(e.amount)}`),
        }));
      },

      updateSettings: (patch) => set((state) => ({ settings: { ...state.settings, ...patch } })),

      zeroAccountBalances: () =>
        set((state) => ({
          accounts: state.accounts.map((a) => ({ ...a, opening: 0 })),
          auditLog: audit(state, "Account balances reset", "All opening balances set to zero"),
        })),

      updateAccount: (id, patch) =>
        set((state) => {
          const a = state.accounts.find((x) => x.id === id);
          if (!a) return {};
          const next = {
            ...a,
            ...(patch.name !== undefined ? { name: patch.name.trim() || a.name } : {}),
            ...(patch.opening !== undefined ? { opening: Math.max(0, Math.round(patch.opening)) } : {}),
          };
          const changes: string[] = [];
          if (next.opening !== a.opening) changes.push(`opening balance ${fmtPeso(a.opening)} → ${fmtPeso(next.opening)}`);
          if (next.name !== a.name) changes.push(`renamed "${a.name}" → "${next.name}"`);
          if (!changes.length) return {};
          return {
            accounts: state.accounts.map((x) => (x.id === id ? next : x)),
            auditLog: audit(state, "Account updated", `${a.name}: ${changes.join("; ")}`),
          };
        }),

      startFresh: () =>
        set((state) => ({
          products: [],
          suppliers: [],
          customers: [],
          orders: [],
          purchases: [],
          expenses: [],
          cashEntries: [],
          shifts: [],
          accounts: state.accounts.map((a) => ({ ...a, opening: 0 })),
          cart: emptyCart(),
          nextSeqOrder: 1,
          nextSeqPurchase: 1,
          auditLog: [
            {
              ts: now(),
              action: "Started fresh",
              detail: "All sample records removed; account balances set to zero",
              by: staffName(state),
            },
          ],
        })),

      resetDemo: () => set((state) => ({ ...freshSeed(), shifts: [], auditLog: audit({ ...state, auditLog: [] }, "Demo data reset", "Sample data restored") })),

      // ---------- Bulk data clearing ----------
      clearOrders: () =>
        set((state) => ({
          orders: [],
          products: state.products.map((p) => ({ ...p, reserved: 0 })),
          auditLog: audit(state, "Data cleared", "All orders deleted; reservations released"),
        })),

      clearPurchases: () =>
        set((state) => ({
          purchases: [],
          auditLog: audit(state, "Data cleared", "All purchase orders deleted"),
        })),

      clearCustomers: () =>
        set((state) => ({
          customers: [],
          cart: { ...state.cart, customerId: null, customerName: "Walk-in Customer" },
          auditLog: audit(state, "Data cleared", "All customer accounts deleted"),
        })),

      clearExpenses: () =>
        set((state) => ({
          expenses: [],
          cashEntries: state.cashEntries.filter((e) => e.kind !== "expense"),
          auditLog: audit(state, "Data cleared", "All expenses deleted, including their cash flow entries"),
        })),

      clearCashFlow: () =>
        set((state) => ({
          cashEntries: [],
          auditLog: audit(state, "Data cleared", "All cash flow entries deleted; accounts return to opening balances"),
        })),

      clearAllData: () =>
        set((state) => ({
          orders: [],
          purchases: [],
          customers: [],
          expenses: [],
          cashEntries: [],
          products: state.products.map((p) => ({ ...p, reserved: 0 })),
          cart: emptyCart(),
          nextSeqOrder: 1,
          nextSeqPurchase: 1,
          shifts: [],
          auditLog: [{ ts: now(), action: "Data cleared", detail: "All orders, purchases, customers, expenses, cash flow records, and shifts deleted", by: staffName(state) }],
        })),
    }),
    {
      name: "golden-nest-pos-v1",
      version: 1,
      // Hydrate manually from the root component to avoid SSR mismatches.
      skipHydration: true,
      // Who is at the till is per-device and must re-enter their PIN after reload.
      partialize: (s) => {
        const { activeStaffId: _a, ...rest } = s;
        return rest;
      },
    },
  ),
);

/** Call once on the client after mount. */
export function hydrateStore() {
  if (typeof window === "undefined") return;
  void useStore.persist.rehydrate();
}

export { perCaseDiscountCents };
