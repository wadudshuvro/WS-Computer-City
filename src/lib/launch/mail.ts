import nodemailer from 'nodemailer';
import { siteName, siteUrl } from '@/lib/launch/site';

/**
 * Result of one delivery attempt.
 *  - sent:     the provider accepted the message
 *  - failed:   a provider was configured but rejected/errored (check the logs)
 *  - skipped:  no provider is configured at all
 */
export type MailResult = 'sent' | 'failed' | 'skipped';

const taka = (value: number) => `৳${Math.round(value).toLocaleString('en-US')}`;

const DELIVERY_NAMES: Record<string, string> = {
  HOME_DELIVERY: 'Home Delivery',
  STORE_PICKUP: 'Store Pickup',
  EXPRESS: 'Express Delivery',
};

function smtpConfigured(): boolean {
  return Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASSWORD);
}

function resendConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY?.trim());
}

/**
 * Sender used for Resend.
 *
 * IMPORTANT: until you verify a domain in Resend you MUST use
 * `onboarding@resend.dev`, and Resend will only deliver to the email address
 * that owns the Resend account. After verifying `wscomputercity.com`, set
 * ORDER_FROM_EMAIL="LogicBay BD <orders@wscomputercity.com>".
 */
function resendFrom(): string {
  const configured = process.env.ORDER_FROM_EMAIL?.trim();
  if (configured) return configured;
  return `${siteName()} <onboarding@resend.dev>`;
}

type Message = {
  to: string;
  subject: string;
  text: string;
  html?: string;
  replyTo?: string;
};

async function sendViaSmtp(message: Message): Promise<MailResult> {
  try {
    const transport = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT || 587),
      secure: Number(process.env.SMTP_PORT || 587) === 465,
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD },
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 15_000,
    });
    const configuredFrom = process.env.SMTP_FROM || '';
    const from =
      configuredFrom && configuredFrom.includes(process.env.SMTP_USER || '\0')
        ? configuredFrom
        : `${siteName()} <${process.env.SMTP_USER}>`;

    await transport.sendMail({
      from,
      to: message.to,
      replyTo: message.replyTo || undefined,
      subject: message.subject,
      text: message.text,
      html: message.html,
    });
    console.info(`[mail] sent via SMTP to ${message.to}`);
    return 'sent';
  } catch (error) {
    console.error('[mail] SMTP delivery failed:', error);
    return 'failed';
  }
}

async function sendViaResend(message: Message): Promise<MailResult> {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  if (!apiKey) return 'skipped';

  const from = resendFrom();
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from,
        to: [message.to],
        reply_to: message.replyTo || undefined,
        subject: message.subject,
        text: message.text,
        html: message.html,
      }),
      signal: AbortSignal.timeout(15_000),
    });

    const body = (await res.json().catch(() => null)) as
      | { id?: string; message?: string; name?: string }
      | null;

    if (!res.ok) {
      console.error(
        `[mail] Resend rejected the message (HTTP ${res.status}) from="${from}" to="${message.to}":`,
        body ?? '(no response body)'
      );
      return 'failed';
    }

    console.info(`[mail] Resend accepted message ${body?.id ?? '(no id)'} to ${message.to}`);
    return 'sent';
  } catch (error) {
    console.error('[mail] Resend request errored:', error);
    return 'failed';
  }
}

/**
 * Tries SMTP first when it is configured (direct delivery to Gmail is very
 * reliable), then Resend. Never throws.
 */
async function deliver(message: Message): Promise<MailResult> {
  if (smtpConfigured()) {
    const result = await sendViaSmtp(message);
    if (result === 'sent') return 'sent';
  }
  if (resendConfigured()) {
    return sendViaResend(message);
  }
  console.warn(
    `[mail] NOT SENT to ${message.to}: no email provider configured. ` +
      'Set RESEND_API_KEY (or SMTP_HOST/SMTP_USER/SMTP_PASSWORD) in .env'
  );
  return 'skipped';
}

/* -------------------------------------------------------------------------- */
/*                              Customer receipt                              */
/* -------------------------------------------------------------------------- */

export type OrderMail = {
  to: string;
  orderNumber: string;
  total: number;
  firstName: string;
};

/**
 * Customer receipts only work once a domain is verified in Resend. With the
 * shared `onboarding@resend.dev` sender, Resend can only deliver to the account
 * owner, so sending to customers would just log 422 errors on every order.
 */
function customerReceiptsEnabled(): boolean {
  if (smtpConfigured()) return true;
  const from = process.env.ORDER_FROM_EMAIL?.trim() || '';
  return Boolean(from) && !from.includes('onboarding@resend.dev');
}

export async function sendOrderEmail(mail: OrderMail): Promise<MailResult> {
  if (!customerReceiptsEnabled()) {
    console.info(
      `[mail] customer receipt for order ${mail.orderNumber} skipped: ` +
        'Resend is using onboarding@resend.dev. Verify wscomputercity.com and set ' +
        'ORDER_FROM_EMAIL to enable customer emails.'
    );
    return 'skipped';
  }
  const subject = `Order ${mail.orderNumber} received`;
  const text = `Hello ${mail.firstName}, we received order ${mail.orderNumber}. Total: ${taka(mail.total)}. We will confirm it by phone.`;
  return deliver({ to: mail.to, subject, text });
}

/* -------------------------------------------------------------------------- */
/*                            Admin order notification                        */
/* -------------------------------------------------------------------------- */

export type AdminOrderMail = {
  orderNumber: string;
  placedAt: Date;
  firstName: string;
  lastName?: string | null;
  mobile: string;
  email?: string | null;
  address: string;
  upazila?: string | null;
  district: string;
  deliveryMethod: string;
  paymentMethod: string;
  comment?: string | null;
  items: {
    productName: string;
    productSku?: string | null;
    variantLabel?: string | null;
    quantity: number;
    unitPrice: number;
    lineTotal: number;
  }[];
  subtotal: number;
  deliveryFee: number;
  total: number;
};

/** Inbox that receives a copy of every new order. */
export function orderInbox(): string {
  return (
    process.env.ORDER_NOTIFY_EMAIL?.trim() ||
    process.env.FEEDBACK_TO_EMAIL?.trim() ||
    'wadudshuvro1993@gmail.com'
  );
}

const escapeHtml = (value: string) =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

function paymentLabel(paymentMethod: string): string {
  return paymentMethod === 'CASH_ON_DELIVERY' ? 'Cash on Delivery' : paymentMethod;
}

function adminOrderText(mail: AdminOrderMail): string {
  const customer = [mail.firstName, mail.lastName].filter(Boolean).join(' ');
  const itemLines = mail.items.map((item, index) => {
    const extra = [item.variantLabel, item.productSku ? `SKU ${item.productSku}` : null]
      .filter(Boolean)
      .join(', ');
    return `${index + 1}. ${item.productName}${extra ? ` (${extra})` : ''}\n   ${item.quantity} x ${taka(item.unitPrice)} = ${taka(item.lineTotal)}`;
  });

  return [
    `New order received on ${siteName()}`,
    '',
    `Order number: ${mail.orderNumber}`,
    `Placed at: ${mail.placedAt.toLocaleString('en-GB', { timeZone: 'Asia/Dhaka' })} (Dhaka time)`,
    '',
    `CUSTOMER: ${customer || '-'}`,
    `First name: ${mail.firstName}`,
    `Last name: ${mail.lastName || '-'}`,
    `Mobile: ${mail.mobile}`,
    `Email: ${mail.email || '-'}`,
    '',
    'DELIVERY',
    `Address: ${mail.address}`,
    `Upazila / Thana: ${mail.upazila || '-'}`,
    `District: ${mail.district}`,
    `Delivery method: ${DELIVERY_NAMES[mail.deliveryMethod] || mail.deliveryMethod}`,
    `Payment: ${paymentLabel(mail.paymentMethod)}`,
    `Customer note: ${mail.comment || '-'}`,
    '',
    'ITEMS ORDERED',
    ...itemLines,
    '',
    `Subtotal: ${taka(mail.subtotal)}`,
    `Delivery fee: ${taka(mail.deliveryFee)}`,
    `TOTAL: ${taka(mail.total)}`,
    '',
    `Manage this order: ${siteUrl()}/admin/orders`,
  ].join('\n');
}

function adminOrderHtml(mail: AdminOrderMail): string {
  const customer = [mail.firstName, mail.lastName].filter(Boolean).join(' ') || '-';
  const row = (label: string, value: string) =>
    `<tr><td style="padding:7px 12px;border-bottom:1px solid #e5e7eb;color:#6b7280;font-size:13px;white-space:nowrap;vertical-align:top">${escapeHtml(label)}</td><td style="padding:7px 12px;border-bottom:1px solid #e5e7eb;color:#111827;font-size:13px;font-weight:600">${escapeHtml(value)}</td></tr>`;

  const itemRows = mail.items
    .map((item) => {
      const extra = [item.variantLabel, item.productSku ? `SKU ${item.productSku}` : null]
        .filter(Boolean)
        .join(' · ');
      return `<tr>
        <td style="padding:8px 12px;border-bottom:1px solid #e5e7eb;font-size:13px">
          <div style="font-weight:600;color:#111827">${escapeHtml(item.productName)}</div>
          ${extra ? `<div style="color:#6b7280;font-size:12px">${escapeHtml(extra)}</div>` : ''}
        </td>
        <td style="padding:8px 12px;border-bottom:1px solid #e5e7eb;text-align:center;font-size:13px">${item.quantity}</td>
        <td style="padding:8px 12px;border-bottom:1px solid #e5e7eb;text-align:right;font-size:13px">${escapeHtml(taka(item.unitPrice))}</td>
        <td style="padding:8px 12px;border-bottom:1px solid #e5e7eb;text-align:right;font-size:13px;font-weight:600">${escapeHtml(taka(item.lineTotal))}</td>
      </tr>`;
    })
    .join('');

  return `<!doctype html>
<html><body style="margin:0;padding:24px;background:#f3f4f6;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif">
  <div style="max-width:640px;margin:0 auto;background:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e5e7eb">
    <div style="background:#0f172a;padding:20px 24px">
      <div style="color:#ffffff;font-size:18px;font-weight:700">New order received</div>
      <div style="color:#94a3b8;font-size:13px;margin-top:4px">${escapeHtml(siteName())}</div>
    </div>
    <div style="padding:20px 24px 8px">
      <div style="font-size:22px;font-weight:800;color:#111827">${escapeHtml(taka(mail.total))}</div>
      <div style="color:#6b7280;font-size:13px;margin-top:2px">Order ${escapeHtml(mail.orderNumber)} · ${escapeHtml(mail.placedAt.toLocaleString('en-GB', { timeZone: 'Asia/Dhaka' }))} (Dhaka)</div>
    </div>
    <div style="padding:8px 12px 0">
      <table style="width:100%;border-collapse:collapse">
        ${row('Customer', customer)}
        ${row('Mobile', mail.mobile)}
        ${row('Email', mail.email || '-')}
        ${row('Address', mail.address)}
        ${row('Upazila / Thana', mail.upazila || '-')}
        ${row('District', mail.district)}
        ${row('Delivery', DELIVERY_NAMES[mail.deliveryMethod] || mail.deliveryMethod)}
        ${row('Payment', paymentLabel(mail.paymentMethod))}
        ${row('Customer note', mail.comment || '-')}
      </table>
    </div>
    <div style="padding:20px 12px 0">
      <div style="padding:0 12px 8px;font-size:12px;font-weight:700;letter-spacing:.06em;color:#6b7280">ITEMS ORDERED</div>
      <table style="width:100%;border-collapse:collapse">
        <thead>
          <tr>
            <th style="padding:6px 12px;text-align:left;font-size:11px;color:#6b7280;text-transform:uppercase">Product</th>
            <th style="padding:6px 12px;text-align:center;font-size:11px;color:#6b7280;text-transform:uppercase">Qty</th>
            <th style="padding:6px 12px;text-align:right;font-size:11px;color:#6b7280;text-transform:uppercase">Unit</th>
            <th style="padding:6px 12px;text-align:right;font-size:11px;color:#6b7280;text-transform:uppercase">Total</th>
          </tr>
        </thead>
        <tbody>${itemRows}</tbody>
      </table>
    </div>
    <div style="padding:16px 24px 4px">
      <table style="width:100%;border-collapse:collapse">
        <tr><td style="padding:4px 0;color:#6b7280;font-size:13px">Subtotal</td><td style="padding:4px 0;text-align:right;font-size:13px">${escapeHtml(taka(mail.subtotal))}</td></tr>
        <tr><td style="padding:4px 0;color:#6b7280;font-size:13px">Delivery fee</td><td style="padding:4px 0;text-align:right;font-size:13px">${escapeHtml(taka(mail.deliveryFee))}</td></tr>
        <tr><td style="padding:8px 0;border-top:1px solid #e5e7eb;font-weight:800;font-size:14px">TOTAL TO COLLECT</td><td style="padding:8px 0;border-top:1px solid #e5e7eb;text-align:right;font-weight:800;font-size:14px">${escapeHtml(taka(mail.total))}</td></tr>
      </table>
    </div>
    <div style="padding:12px 24px 24px">
      <a href="${escapeHtml(siteUrl())}/admin/orders" style="display:inline-block;background:#0f172a;color:#ffffff;text-decoration:none;padding:10px 18px;border-radius:8px;font-size:13px;font-weight:600">Open in admin</a>
    </div>
  </div>
</body></html>`;
}

/**
 * Emails the shop owner every new order with the full customer + item details.
 * Never throws: an email problem must not stop a customer from ordering.
 */
export async function sendAdminOrderEmail(mail: AdminOrderMail): Promise<MailResult> {
  const to = orderInbox();
  const customer = [mail.firstName, mail.lastName].filter(Boolean).join(' ');
  const subject = `New order ${mail.orderNumber} - ${customer || mail.mobile} - ${taka(mail.total)}`;

  const result = await deliver({
    to,
    subject,
    text: adminOrderText(mail),
    html: adminOrderHtml(mail),
    replyTo: mail.email || undefined,
  });

  if (result !== 'sent') {
    // Keep a compact, greppable record so a missed notification is never invisible.
    console.error(
      `[mail] ADMIN NOTIFICATION ${result.toUpperCase()} for order ${mail.orderNumber} -> ${to}. ` +
        `Order is still saved; check /admin/orders.`
    );
  }

  return result;
}

/* -------------------------------------------------------------------------- */
/*                                Public feedback                             */
/* -------------------------------------------------------------------------- */

export type FeedbackMail = {
  name: string;
  phone: string;
  email?: string | null;
  area: 'Website' | 'Platform' | 'Product';
  subject: string;
  details: string;
  pageUrl?: string | null;
};

/** Inbox for the public “report a problem” form. */
export function feedbackInbox(): string {
  return (
    process.env.FEEDBACK_TO_EMAIL?.trim() ||
    process.env.ORDER_NOTIFY_EMAIL?.trim() ||
    'wadudshuvro1993@gmail.com'
  );
}

export async function sendFeedbackEmail(mail: FeedbackMail): Promise<MailResult> {
  const to = feedbackInbox();
  const subject = `${siteName()} — ${mail.area} issue: ${mail.subject}`;
  const text = [
    `A shopper reported a problem on the ${siteName()} ${mail.area.toLowerCase()}.`,
    '',
    `Issue area: ${mail.area}`,
    `Summary: ${mail.subject}`,
    '',
    'What they wrote:',
    mail.details,
    '',
    `Reported by: ${mail.name}`,
    `Phone: ${mail.phone}`,
    `Email: ${mail.email || 'Not given'}`,
    `Page: ${mail.pageUrl || 'Not given'}`,
  ].join('\n');

  return deliver({
    to,
    subject,
    text,
    replyTo: mail.email || undefined,
  });
}
