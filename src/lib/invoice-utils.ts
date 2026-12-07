export type RecurrenceInterval = "none" | "weekly" | "biweekly" | "monthly";

export type InvoiceDisplayStatus = "PAID" | "CANCELLED" | "OVERDUE" | "PENDING";

export interface InvoiceLifecycle {
  displayStatus: InvoiceDisplayStatus;
  isOverdue: boolean;
  daysUntilDue: number | null;
  dueLabel: string | null;
}

export function getInvoiceLifecycle(
  inv: { status: string; dueAt?: string | null },
  nowMs: number = Date.now()
): InvoiceLifecycle {
  if (inv.status === "PAID") {
    return { displayStatus: "PAID", isOverdue: false, daysUntilDue: null, dueLabel: null };
  }
  if (inv.status === "CANCELLED") {
    return {
      displayStatus: "CANCELLED",
      isOverdue: false,
      daysUntilDue: null,
      dueLabel: null,
    };
  }

  if (!inv.dueAt) {
    return {
      displayStatus: "PENDING",
      isOverdue: false,
      daysUntilDue: null,
      dueLabel: null,
    };
  }

  const dueMs = Date.parse(inv.dueAt);
  if (!Number.isFinite(dueMs)) {
    return {
      displayStatus: "PENDING",
      isOverdue: false,
      daysUntilDue: null,
      dueLabel: null,
    };
  }

  const diffMs = dueMs - nowMs;
  const dayMs = 86_400_000;

  if (diffMs < 0) {
    const overdueDays = Math.max(1, Math.ceil(Math.abs(diffMs) / dayMs));
    return {
      displayStatus: "OVERDUE",
      isOverdue: true,
      daysUntilDue: -overdueDays,
      dueLabel: `Overdue ${overdueDays}d`,
    };
  }

  const daysUntilDue = Math.ceil(diffMs / dayMs);
  return {
    displayStatus: "PENDING",
    isOverdue: false,
    daysUntilDue,
    dueLabel: daysUntilDue <= 1 ? "Due <1d" : `Due in ${daysUntilDue}d`,
  };
}

export function computeNextDueDateIso(
  interval: RecurrenceInterval,
  fromMs: number = Date.now()
): string | null {
  const dayMs = 86_400_000;
  if (interval === "weekly") return new Date(fromMs + 7 * dayMs).toISOString();
  if (interval === "biweekly") return new Date(fromMs + 14 * dayMs).toISOString();
  if (interval === "monthly") return new Date(fromMs + 30 * dayMs).toISOString();
  return null;
}

export function formatRecurrenceLabel(interval?: string | null): string | null {
  if (interval === "weekly") return "Weekly";
  if (interval === "biweekly") return "Bi-weekly";
  if (interval === "monthly") return "Monthly";
  return null;
}

export function buildInvoiceReminderText(params: {
  title: string;
  clientName?: string | null;
  formattedAmount: string;
  usdcAmount: number;
  checkoutUrl: string;
  dueLabel?: string | null;
  isOverdue?: boolean;
}): string {
  const {
    title,
    clientName,
    formattedAmount,
    usdcAmount,
    checkoutUrl,
    dueLabel,
    isOverdue,
  } = params;

  const greeting = clientName ? `Hi ${clientName},` : "Hi there,";
  const lead = isOverdue
    ? `Quick follow-up — invoice "${title}" is overdue (${dueLabel || "past due"}).`
    : dueLabel
    ? `Friendly reminder for invoice "${title}" (${dueLabel}).`
    : `Friendly reminder for invoice "${title}".`;

  return [
    `${greeting}`,
    lead,
    `Amount due: ${formattedAmount} (${usdcAmount.toFixed(2)} USDC on Solana)`,
    `Pay with any Solana token (or USDC): ${checkoutUrl}`,
  ].join("\n");
}

function escapeCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? "" : String(value);
  if (/[",\r\n]/.test(raw)) {
    return `"${raw.replace(/"/g, '""')}"`;
  }
  return raw;
}

export function buildInvoicesCsv(
  invoices: Array<{
    id: string;
    title: string;
    clientName: string | null;
    status: string;
    fiatCurrency: string;
    fiatAmount: number;
    usdcAmount: number;
    fxRateAtCreation: number;
    recurrenceInterval?: string | null;
    dueAt?: string | null;
    createdAt: string;
    paidAt: string | null;
    paidTokenSymbol: string | null;
    paidTokenAmount: number | null;
    paidTxSignature: string | null;
  }>
): string {
  const headers = [
    "ID",
    "Title",
    "Client",
    "Status",
    "Fiat Currency",
    "Fiat Amount",
    "USDC Amount",
    "FX Rate",
    "Schedule",
    "Due Date",
    "Created At",
    "Paid At",
    "Paid Token",
    "Paid Token Amount",
    "Tx Signature",
  ];

  const rows = invoices.map((inv) =>
    [
      inv.id,
      inv.title,
      inv.clientName ?? "",
      inv.status,
      inv.fiatCurrency,
      inv.fiatAmount,
      inv.usdcAmount,
      inv.fxRateAtCreation,
      inv.recurrenceInterval || "none",
      inv.dueAt || "",
      inv.createdAt,
      inv.paidAt || "",
      inv.paidTokenSymbol || "",
      inv.paidTokenAmount ?? "",
      inv.paidTxSignature || "",
    ]
      .map(escapeCsvCell)
      .join(",")
  );

  return [headers.join(","), ...rows].join("\n");
}
