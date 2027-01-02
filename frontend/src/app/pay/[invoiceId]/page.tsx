"use client";

import { use, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  CircleAlert,
  CircleCheck,
  CircleX,
  Clock,
  CreditCard,
} from "lucide-react";
import type { ReactNode } from "react";
import { clearSession, getStoredUser, getToken } from "@/lib/api";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3000";

/** The receipt PDF route now requires the customer's login, so a plain <a href> (no
 * Authorization header) would 401; fetch it with the token instead and open the blob. */
async function openReceiptPdf(invoiceId: string) {
  const token = getToken();
  const res = await fetch(`${API_URL}/public/invoices/${invoiceId}/receipt-pdf`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!res.ok) return;
  const blob = await res.blob();
  window.open(URL.createObjectURL(blob), "_blank", "noopener,noreferrer");
}

interface PayNowData {
  invoiceNumber: string | null;
  customerName: string;
  billingPeriod: string;
  status: string;
  totalAmount: number;
  balanceDue: number;
  dueDate: string | null;
  companyName?: string;
  companyAddress?: string;
  payment: {
    upiVpa?: string;
    bankName?: string;
    bankBranch?: string;
    accountName?: string;
    accountNumber?: string;
    ifsc?: string;
    qrCodeUrl?: string;
  };
  receipt: { id: string; receiptNumber: string } | null;
  payable: boolean;
  gateway:
    | {
        enabled: true;
        provider: string;
        displayName: string;
        mode: "TEST" | "LIVE";
        clientToken?: string;
      }
    | { enabled: false };
}

interface PaddleEvent {
  name?: string;
}
interface PaddleJs {
  Environment: { set(env: "sandbox"): void };
  Initialize(options: {
    token: string;
    eventCallback?: (event: PaddleEvent) => void;
  }): void;
  Checkout: { open(options: { transactionId: string }): void; close(): void };
}
declare global {
  interface Window {
    Paddle?: PaddleJs;
  }
}

type CheckoutOutcome =
  | { status: "PAID"; receiptNumber: string | null; amountPaid?: number | null }
  | { status: "PENDING" }
  | { status: "NEEDS_REVIEW" | "EXPIRED" | "FAILED"; message: string };

/** Smallest part payment taken online, in rupees (the server enforces the same limit). */
const MIN_PART_PAYMENT = 1;

/** ₹ amount in Indian format, e.g. ₹18,040.00. */
function rupees(value: number) {
  return `₹${value.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** Query parameters this page adds itself; everything else came from the gateway. */
const OWN_PARAMS = new Set(["gateway_return", "gateway_cancel"]);

/**
 * Asks the server whether the checkout was paid (the server checks with the
 * gateway itself) and keeps asking for about a minute while it is pending.
 * Returns a function that stops it.
 */
function pollConfirmation(
  invoiceId: string,
  params: Record<string, string>,
  onOutcome: (outcome: CheckoutOutcome) => void,
  onSettled: () => void,
) {
  let cancelled = false;
  let tries = 0;
  const check = async (body: Record<string, string>) => {
    try {
      const res = await fetch(
        `${API_URL}/public/invoices/${invoiceId}/checkout/confirm`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        },
      );
      const json = await res.json().catch(() => null);
      if (cancelled) return;
      if (!res.ok) {
        onOutcome({
          status: "FAILED",
          message: json?.message ?? "We could not confirm the payment.",
        });
        return;
      }
      onOutcome(json);
      if (json.status === "PENDING" && ++tries < 20)
        setTimeout(() => check(params), 3000);
      else onSettled();
    } catch {
      if (!cancelled) onOutcome({ status: "PENDING" });
    }
  };
  check(params);
  return () => {
    cancelled = true;
  };
}

function loadPaddle(): Promise<PaddleJs> {
  if (window.Paddle) return Promise.resolve(window.Paddle);
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://cdn.paddle.com/paddle/v2/paddle.js";
    script.async = true;
    script.onload = () =>
      window.Paddle
        ? resolve(window.Paddle)
        : reject(new Error("Paddle did not load."));
    script.onerror = () => reject(new Error("Paddle did not load."));
    document.head.appendChild(script);
  });
}

/** The result shown when the customer comes back from the gateway. */
function PaymentResult({
  outcome,
  invoiceNumber,
  balanceDue,
  invoiceId,
}: {
  outcome: CheckoutOutcome;
  invoiceNumber: string | null;
  balanceDue: number;
  invoiceId: string;
}) {
  if (outcome.status === "PAID") {
    return (
      <div className="rounded-xl border border-emerald-200 bg-white px-6 py-8 text-center shadow-sm">
        <CircleCheck className="mx-auto h-14 w-14 text-emerald-600" />
        <h2 className="mt-3 text-2xl font-bold text-gray-900">
          Payment successful
        </h2>
        <p className="mt-2 text-sm text-gray-600">
          {outcome.amountPaid ? rupees(outcome.amountPaid) : "Your payment"} was
          received for invoice {invoiceNumber ?? ""}.
        </p>
        <p className="mt-1 text-sm text-gray-600">
          {outcome.receiptNumber
            ? `Receipt ${outcome.receiptNumber} has been emailed to you.`
            : "Your receipt is being emailed to you."}
        </p>
        <p className="mt-3 text-sm font-semibold text-gray-900">
          {balanceDue > 0
            ? `Balance still due: ${rupees(balanceDue)}`
            : "This invoice is now fully paid."}
        </p>
        <button
          type="button"
          onClick={() => openReceiptPdf(invoiceId)}
          className="mt-5 inline-block rounded-lg bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700"
        >
          View Receipt
        </button>
      </div>
    );
  }
  if (outcome.status === "PENDING") {
    return (
      <div className="rounded-xl border border-blue-200 bg-white px-6 py-8 text-center shadow-sm">
        <Clock className="mx-auto h-14 w-14 text-blue-600" />
        <h2 className="mt-3 text-2xl font-bold text-gray-900">
          Confirming your payment…
        </h2>
        <p className="mt-2 text-sm text-gray-600">
          We are checking with the payment gateway. Please keep this page open.
        </p>
      </div>
    );
  }
  if (outcome.status === "NEEDS_REVIEW") {
    return (
      <div className="rounded-xl border border-amber-200 bg-white px-6 py-8 text-center shadow-sm">
        <CircleAlert className="mx-auto h-14 w-14 text-amber-500" />
        <h2 className="mt-3 text-2xl font-bold text-gray-900">
          Payment received, being checked
        </h2>
        <p className="mt-2 text-sm text-gray-600">{outcome.message}</p>
      </div>
    );
  }
  return (
    <div className="rounded-xl border border-red-200 bg-white px-6 py-8 text-center shadow-sm">
      <CircleX className="mx-auto h-14 w-14 text-red-600" />
      <h2 className="mt-3 text-2xl font-bold text-gray-900">
        Payment not successful
      </h2>
      <p className="mt-2 text-sm text-gray-600">{outcome.message}</p>
      <p className="mt-1 text-sm text-gray-600">You can try again below.</p>
    </div>
  );
}

function PayShell({ children }: { children: ReactNode }) {
  return (
    <div className="flex h-screen flex-1 overflow-hidden bg-zinc-50">
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex shrink-0 items-center justify-between border-b border-zinc-200 bg-white px-6 py-3">
          <div className="flex items-center gap-3">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-600 text-xs font-bold text-white">
              C
            </span>
            <span className="text-sm font-semibold text-zinc-700">
              CortexNow
            </span>
          </div>
          <span className="text-xs text-zinc-400">Powered by CortexNow</span>
        </header>
        <main className="flex-1 overflow-y-auto">{children}</main>
      </div>
    </div>
  );
}

export default function PayNowPage({
  params,
}: {
  params: Promise<{ invoiceId: string }>;
}) {
  const { invoiceId } = use(params);
  const router = useRouter();
  const [authChecked, setAuthChecked] = useState(false);
  const [data, setData] = useState<PayNowData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [qrExpanded, setQrExpanded] = useState(false);
  const [reload, setReload] = useState(0);
  const [redirecting, setRedirecting] = useState(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  /** Whole balance, or a part payment of the amount the customer types. */
  const [payMode, setPayMode] = useState<"full" | "part">("full");
  const [partAmount, setPartAmount] = useState("");
  /** Set when the customer has just come back from the gateway. */
  const [outcome, setOutcome] = useState<CheckoutOutcome | null>(null);
  /** Paddle's checkout window is opened once per visit. */
  const paddleOpened = useRef(false);
  /** How the customer arrived, read from the address once (undefined until read). */
  const arrival = useRef<
    | { kind: "return"; params: Record<string, string> }
    | { kind: "cancel" }
    | null
    | undefined
  >(undefined);

  // Requires a signed-in customer account; anyone else is sent to log in and back.
  useEffect(() => {
    const user = getStoredUser();
    if (!getToken() || !user || user.role !== "CUSTOMER") {
      router.replace(`/login?returnTo=${encodeURIComponent(`/pay/${invoiceId}`)}`);
      return;
    }
    setAuthChecked(true);
  }, [invoiceId, router]);

  useEffect(() => {
    if (!authChecked) return;
    let cancelled = false;
    const token = getToken();
    fetch(`${API_URL}/public/invoices/${invoiceId}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    })
      .then(async (res) => {
        if (res.status === 401) {
          // The stored token is stale (expired/invalid) even though it's still in
          // localStorage. The login page itself only checks "is there a token", so
          // without clearing it first it would just bounce straight back here,
          // looping between /login and this page.
          clearSession();
          router.replace(`/login?returnTo=${encodeURIComponent(`/pay/${invoiceId}`)}`);
          throw new Error("Please log in again.");
        }
        if (!res.ok)
          throw new Error(
            res.status === 404
              ? "Invoice not found."
              : res.status === 403
                ? "This invoice does not belong to your account."
                : "Could not load invoice.",
          );
        return res.json();
      })
      .then((json) => {
        if (!cancelled) setData(json);
      })
      .catch((err) => {
        if (!cancelled)
          setError(
            err instanceof Error ? err.message : "Could not load invoice.",
          );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [invoiceId, reload, authChecked]);

  /** Sends the customer to the gateway; `amount` is a part payment, omitted for the whole balance. */
  async function startCheckout(amount?: number) {
    setRedirecting(true);
    setCheckoutError(null);
    try {
      const res = await fetch(
        `${API_URL}/public/invoices/${invoiceId}/checkout`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(amount === undefined ? {} : { amount }),
        },
      );
      const body = await res.json().catch(() => null);
      if (!res.ok || !body?.checkoutUrl)
        throw new Error(
          body?.message ?? "Online payment is unavailable right now.",
        );
      window.location.href = body.checkoutUrl;
    } catch (err) {
      setRedirecting(false);
      setCheckoutError(
        err instanceof Error
          ? err.message
          : "Online payment is unavailable right now.",
      );
    }
  }

  // Back from the gateway: confirm the payment with the server (which asks the gateway itself).
  useEffect(() => {
    // Read the address once and remember it: React may run this effect again (it always
    // does in development), which must still confirm. The address keeps the gateway's
    // reference, so a refresh shows the same result: confirming again is safe, the server
    // answers from what it already recorded.
    if (arrival.current === undefined) {
      const search = new URLSearchParams(window.location.search);
      arrival.current = search.has("gateway_cancel")
        ? { kind: "cancel" }
        : search.has("gateway_return")
          ? {
              kind: "return",
              // Each gateway names the checkout in its own parameters; pass them all on.
              params: Object.fromEntries(
                [...search.entries()].filter(
                  ([k, v]) => !OWN_PARAMS.has(k) && v.length <= 200,
                ),
              ),
            }
          : null;
    }
    const arrived = arrival.current;
    if (!arrived) return;
    if (arrived.kind === "cancel") {
      // The customer left the gateway page without paying: stay here and let them try again.
      setOutcome({
        status: "FAILED",
        message: "The payment was cancelled. No money was charged.",
      });
      return;
    }
    return pollConfirmation(invoiceId, arrived.params, setOutcome, () =>
      setReload((n) => n + 1),
    );
  }, [invoiceId]);

  // Paddle: its checkout opens as a window over this page.
  useEffect(() => {
    if (
      !data ||
      !data.gateway.enabled ||
      data.gateway.provider !== "PADDLE" ||
      paddleOpened.current
    )
      return;
    const transactionId = new URLSearchParams(window.location.search).get(
      "paddle_txn",
    );
    if (!transactionId) return;
    const gateway = data.gateway;
    paddleOpened.current = true;
    window.history.replaceState(null, "", window.location.pathname);
    if (!gateway.clientToken || !data.payable) return;
    let completed = false;
    let stop: (() => void) | undefined;
    loadPaddle()
      .then((paddle) => {
        if (gateway.mode === "TEST") paddle.Environment.set("sandbox");
        paddle.Initialize({
          token: gateway.clientToken!,
          eventCallback: (event) => {
            if (event.name === "checkout.completed" && !completed) {
              completed = true;
              paddle.Checkout.close();
              stop = pollConfirmation(
                invoiceId,
                { paddle_txn: transactionId },
                setOutcome,
                () => setReload((n) => n + 1),
              );
            } else if (event.name === "checkout.closed" && !completed) {
              setCheckoutError(
                "The payment window was closed before paying. You can try again.",
              );
            }
          },
        });
        paddle.Checkout.open({ transactionId });
      })
      .catch(() =>
        setCheckoutError(
          "The payment window could not be opened. Please try again.",
        ),
      );
    return () => stop?.();
  }, [data, invoiceId]);

  if (loading) {
    return (
      <PayShell>
        <div className="flex h-full items-center justify-center text-sm text-zinc-500">
          Loading invoice...
        </div>
      </PayShell>
    );
  }

  if (error || !data) {
    return (
      <PayShell>
        <div className="flex h-full items-center justify-center p-10">
          <div className="rounded-lg border border-red-200 bg-red-50 px-6 py-4 text-sm text-red-700">
            {error ?? "Invoice not found."}
          </div>
        </div>
      </PayShell>
    );
  }

  // With a gateway on, payments go through it; bank and UPI details are for the manual flow only.
  const online = data.gateway.enabled;
  const hasUpi = !online && !!(data.payment.qrCodeUrl || data.payment.upiVpa);
  const hasBank =
    !online && !!(data.payment.bankName || data.payment.accountNumber);
  const gatewayName = data.gateway.enabled ? data.gateway.displayName : "";

  // The amount the Pay button will charge, and why it cannot yet (part payment only).
  const balance = data.balanceDue;
  const typed = partAmount.trim();
  let partError: string | null = null;
  if (payMode === "part") {
    if (!typed) partError = "Enter the amount you want to pay now.";
    else if (!/^\d+(\.\d{1,2})?$/.test(typed))
      partError = "Enter the amount in rupees, with at most two decimals.";
    else if (Number(typed) < MIN_PART_PAYMENT)
      partError = `The amount must be at least ${rupees(MIN_PART_PAYMENT)}.`;
    else if (Number(typed) > balance)
      partError = `The amount cannot be more than the balance due (${rupees(balance)}).`;
    // A part payment is less than what is due; paying it all is the other option.
    else if (Number(typed) === balance)
      partError = `That is the whole balance due. To pay it all, choose "Pay the full balance".`;
  }
  const payAmount = payMode === "part" ? Number(typed) : balance;

  return (
    <PayShell>
      <div className="bg-gray-50 px-6 py-8 min-h-full">
        <div className="mx-auto max-w-4xl space-y-6">
          {/* Result after returning from the gateway */}
          {outcome && (
            <PaymentResult
              outcome={outcome}
              invoiceNumber={data.invoiceNumber}
              balanceDue={data.balanceDue}
              invoiceId={invoiceId}
            />
          )}

          {/* Invoice Summary */}
          <div className="rounded-xl border border-gray-200 bg-white shadow-sm">
            <div className="px-6 py-5 border-b border-gray-100">
              <h2 className="text-xl font-bold text-gray-900">
                Invoice Summary
              </h2>
            </div>
            <div className="p-6">
              <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
                {/* Left: invoice meta */}
                <div className="space-y-3">
                  <MetaRow
                    label="Customer / Organization"
                    value={data.customerName}
                  />
                  <MetaRow
                    label="Invoice Number"
                    value={data.invoiceNumber ?? "-"}
                  />
                  <MetaRow label="Billing Period" value={data.billingPeriod} />
                  {data.dueDate && (
                    <MetaRow label="Due Date" value={data.dueDate} />
                  )}
                  <MetaRow label="Status" value={data.status} />
                </div>

                {/* Right: amount table */}
                <div>
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-left text-gray-500">
                        <th className="pb-2 font-medium">Description</th>
                        <th className="pb-2 font-medium text-right">Amount</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      <tr>
                        <td className="py-2 text-gray-700">
                          Subscription Plan
                        </td>
                        <td className="py-2 text-right font-medium text-gray-900">
                          {rupees(data.totalAmount)}
                        </td>
                      </tr>
                      {data.balanceDue !== data.totalAmount && (
                        <tr>
                          <td className="py-2 text-gray-500">Amount Paid</td>
                          <td className="py-2 text-right text-gray-700">
                            -{rupees(data.totalAmount - data.balanceDue)}
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                  <div className="mt-3 flex items-center justify-between rounded-lg bg-amber-50 px-4 py-3">
                    <span className="font-bold text-gray-900">
                      {data.balanceDue <= 0
                        ? "Paid in Full"
                        : "Total Amount Due"}
                    </span>
                    <span className="text-lg font-bold text-gray-900">
                      {rupees(
                        data.balanceDue <= 0
                          ? data.totalAmount
                          : data.balanceDue,
                      )}
                    </span>
                  </div>
                  {data.balanceDue <= 0 && (
                    <p className="mt-2 text-center text-xs font-medium text-emerald-600">
                      This invoice is fully paid.
                    </p>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Receipt banner (the result card above covers a payment just made) */}
          {data.receipt && outcome?.status !== "PAID" && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-5 py-4 flex items-center justify-between gap-4">
              <div>
                <p className="text-sm font-semibold text-emerald-800">
                  Payment received
                </p>
                <p className="text-xs text-emerald-600 mt-0.5">
                  Receipt {data.receipt.receiptNumber} has been generated for
                  this invoice.
                </p>
              </div>
              <button
                type="button"
                onClick={() => openReceiptPdf(invoiceId)}
                className="shrink-0 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 transition-colors"
              >
                View Receipt
              </button>
            </div>
          )}

          {/* Online payment through the gateway */}
          {online &&
            data.payable &&
            outcome?.status !== "PAID" &&
            outcome?.status !== "PENDING" && (
              <div className="rounded-xl border border-gray-200 bg-white p-6 text-center shadow-sm">
                <p className="text-sm text-gray-500">
                  Pay securely online by UPI, card or net banking.
                </p>
                {data.balanceDue < data.totalAmount && (
                  <p className="mt-1 text-xs text-gray-500">
                    {rupees(data.totalAmount - data.balanceDue)} of{" "}
                    {rupees(data.totalAmount)} is already paid. Only the balance
                    due of {rupees(balance)} can be paid now.
                  </p>
                )}
                <div className="mx-auto mt-4 max-w-sm space-y-2 text-left">
                  <label className="flex cursor-pointer items-center gap-3 rounded-lg border border-gray-200 px-4 py-3 text-sm has-[:checked]:border-emerald-500 has-[:checked]:bg-emerald-50">
                    <input
                      type="radio"
                      name="pay-mode"
                      checked={payMode === "full"}
                      onChange={() => setPayMode("full")}
                      className="accent-emerald-600"
                    />
                    <span className="flex-1 text-gray-700">
                      Pay the full balance
                    </span>
                    <span className="font-semibold text-gray-900">
                      {rupees(balance)}
                    </span>
                  </label>
                  <label className="flex cursor-pointer items-center gap-3 rounded-lg border border-gray-200 px-4 py-3 text-sm has-[:checked]:border-emerald-500 has-[:checked]:bg-emerald-50">
                    <input
                      type="radio"
                      name="pay-mode"
                      checked={payMode === "part"}
                      onChange={() => setPayMode("part")}
                      className="accent-emerald-600"
                    />
                    <span className="flex-1 text-gray-700">
                      Pay part of the balance
                    </span>
                  </label>
                  {payMode === "part" && (
                    <div className="pl-1">
                      <label
                        htmlFor="part-amount"
                        className="text-xs font-medium text-gray-500"
                      >
                        Amount to pay now (₹)
                      </label>
                      <input
                        id="part-amount"
                        type="text"
                        inputMode="decimal"
                        autoFocus
                        value={partAmount}
                        onChange={(e) => setPartAmount(e.target.value)}
                        placeholder={`Less than ${balance.toFixed(2)}`}
                        className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-emerald-500 focus:outline-none focus:ring-1 focus:ring-emerald-500"
                      />
                      {typed && partError ? (
                        <p className="mt-1 text-xs text-red-600">{partError}</p>
                      ) : (
                        !partError && (
                          <p className="mt-1 text-xs text-gray-500">
                            {rupees(balance - payAmount)} will remain due after
                            this payment.
                          </p>
                        )
                      )}
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() =>
                    startCheckout(payMode === "part" ? payAmount : undefined)
                  }
                  disabled={redirecting || !!partError}
                  className="mt-4 inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-6 py-3 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                >
                  <CreditCard className="h-4 w-4" />
                  {redirecting
                    ? `Taking you to ${gatewayName}…`
                    : `Pay ${rupees(partError ? 0 : payAmount)} securely`}
                </button>
                {checkoutError && (
                  <p className="mt-3 text-sm text-red-600">{checkoutError}</p>
                )}
                <p className="mt-3 text-xs text-gray-400">
                  Payments are processed by {gatewayName}. Your receipt is
                  emailed as soon as the payment goes through.
                  {data.gateway.enabled &&
                    data.gateway.mode === "TEST" &&
                    " (Test mode — no real money is charged.)"}
                </p>
              </div>
            )}

          {/* Payment Methods */}
          {(hasUpi || hasBank) && (
            <div>
              <div className="mb-4 flex items-center gap-2.5">
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-100 text-amber-600">
                  <CreditCard className="h-4 w-4" />
                </span>
                <h2 className="text-xl font-bold text-gray-900">
                  Payment Methods
                </h2>
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {/* UPI card */}
                {hasUpi && (
                  <div className="overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
                    <div className="flex items-center gap-3 bg-[#1B2A4A] px-5 py-3.5">
                      {/* UPI flame icon */}
                      <svg
                        viewBox="0 0 24 24"
                        className="h-5 w-5 shrink-0"
                        fill="none"
                      >
                        <path
                          d="M12 2C9 7 7 9 7 13a5 5 0 0010 0c0-4-2-6-5-11z"
                          fill="#FF6B00"
                        />
                        <path
                          d="M12 8c-1.5 2.5-2 4-2 5a2 2 0 004 0c0-1-.5-2.5-2-5z"
                          fill="#FFB347"
                        />
                      </svg>
                      <span className="font-semibold text-white">
                        Scan &amp; Pay via UPI
                      </span>
                    </div>
                    <div className="flex gap-5 p-5">
                      {data.payment.qrCodeUrl && (
                        <div className="flex flex-col items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => setQrExpanded(true)}
                            className="cursor-zoom-in"
                            aria-label="Enlarge QR code"
                          >
                            <img
                              src={data.payment.qrCodeUrl}
                              alt="UPI QR code"
                              className="h-32 w-32 rounded-lg border border-gray-200 object-contain"
                            />
                          </button>
                          <p className="text-[11px] text-gray-400">
                            Scan using any UPI app
                          </p>
                        </div>
                      )}
                      {data.payment.upiVpa && (
                        <div className="flex flex-col justify-center gap-4">
                          <div>
                            <p className="text-xs text-indigo-500 font-medium mb-0.5">
                              UPI ID
                            </p>
                            <p className="font-bold text-gray-900">
                              {data.payment.upiVpa}
                            </p>
                          </div>
                          {data.payment.accountName && (
                            <div className="border-t border-gray-100 pt-3">
                              <p className="text-xs text-indigo-500 font-medium mb-0.5">
                                Beneficiary Name
                              </p>
                              <p className="font-semibold text-gray-900">
                                {data.payment.accountName}
                              </p>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* Bank card */}
                {hasBank && (
                  <div className="overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
                    <div className="flex items-center gap-3 bg-[#1B2A4A] px-5 py-3.5">
                      {/* Bank icon */}
                      <svg
                        viewBox="0 0 24 24"
                        className="h-5 w-5 shrink-0 text-amber-400"
                        fill="currentColor"
                      >
                        <path d="M12 2L3 7h18L12 2zm-7 6v8H4v2h16v-2h-1V8H5zm2 0h2v8H7V8zm4 0h2v8h-2V8zm4 0h2v8h-2V8z" />
                      </svg>
                      <span className="font-semibold text-white">
                        Bank Transfer
                      </span>
                    </div>
                    <div className="flex gap-5 p-5">
                      {/* Bank building illustration */}
                      <div className="shrink-0 flex items-center justify-center">
                        <svg
                          viewBox="0 0 64 64"
                          className="h-20 w-20 text-[#1B2A4A] opacity-20"
                          fill="currentColor"
                        >
                          <path d="M32 4L8 18h48L32 4zM14 20v22H10v4h44v-4h-4V20H14zm4 0h6v22h-6V20zm10 0h6v22h-6V20zm10 0h6v22h-6V20z" />
                        </svg>
                      </div>
                      <div className="flex-1 space-y-2 text-sm">
                        {data.payment.accountName && (
                          <BankRow
                            label="Account Name"
                            value={data.payment.accountName}
                          />
                        )}
                        {data.payment.bankName && (
                          <BankRow
                            label="Bank Name"
                            value={data.payment.bankName}
                          />
                        )}
                        {data.payment.bankBranch && (
                          <BankRow
                            label="Branch"
                            value={data.payment.bankBranch}
                          />
                        )}
                        {data.payment.accountNumber && (
                          <BankRow
                            label="Account Number"
                            value={data.payment.accountNumber}
                          />
                        )}
                        {data.payment.ifsc && (
                          <BankRow label="IFSC" value={data.payment.ifsc} />
                        )}
                      </div>
                    </div>
                    <div className="mx-5 mb-4 flex items-center gap-2 rounded-lg bg-blue-50 px-3 py-2 text-xs text-blue-700">
                      <svg
                        viewBox="0 0 20 20"
                        className="h-4 w-4 shrink-0 fill-current"
                      >
                        <path
                          fillRule="evenodd"
                          d="M18 10A8 8 0 11 2 10a8 8 0 0116 0zm-7-4a1 1 0 11-2 0 1 1 0 012 0zm-1 9a1 1 0 01-1-1v-4a1 1 0 112 0v4a1 1 0 01-1 1z"
                          clipRule="evenodd"
                        />
                      </svg>
                      Please verify the beneficiary name before paying.
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          <p className="text-center text-xs text-gray-400">
            Already paid? This page updates once your payment is recorded.
            Contact us if you have questions.
          </p>
          {data.companyName && (
            <div className="text-center">
              <p className="text-sm font-semibold text-gray-700">
                {data.companyName}
              </p>
              {data.companyAddress && (
                <p className="text-xs text-gray-400">{data.companyAddress}</p>
              )}
            </div>
          )}
        </div>
      </div>

      {qrExpanded && data.payment.qrCodeUrl && (
        <div
          className="fixed inset-0 z-50 flex cursor-zoom-out items-center justify-center bg-black/70 p-6"
          onClick={() => setQrExpanded(false)}
        >
          <div className="flex flex-col items-center">
            <img
              src={data.payment.qrCodeUrl}
              alt="UPI QR code (enlarged)"
              className="max-h-[80vh] max-w-[90vw] rounded-lg bg-white p-4 shadow-xl"
            />
            <p className="mt-3 text-sm text-zinc-200">Tap anywhere to close</p>
          </div>
        </div>
      )}
    </PayShell>
  );
}

function MetaRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start gap-4">
      <span className="w-44 shrink-0 text-sm text-indigo-400">{label}</span>
      <span className="text-sm font-semibold text-gray-900">{value}</span>
    </div>
  );
}

function BankRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-2">
      <span className="text-gray-400 shrink-0">{label}</span>
      <span className="text-right font-semibold text-gray-900">{value}</span>
    </div>
  );
}
