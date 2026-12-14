export type Web3OrderNotice = {
  orderNumber: string;
  firstName: string;
  lastName?: string;
  email: string;
  mobile: string;
  address: string;
  upazila?: string;
  district: string;
  deliveryLabel: string;
  comment?: string;
  items: {
    name: string;
    variantLabel?: string | null;
    quantity: number;
    unitPrice: number;
    lineTotal: number;
  }[];
  subtotal: number;
  deliveryFee: number;
  total: number;
};

const taka = (value: number) => `৳${Math.round(value).toLocaleString('en-US')}`;

/**
 * Web3Forms only accepts this from a browser. The checkout page calls it
 * after the order is saved, with the product list in the message.
 */
export function sendCheckoutOrderEmail(order: Web3OrderNotice): boolean {
  const accessKey = process.env.NEXT_PUBLIC_WEB3FORMS_ACCESS_KEY?.trim();
  if (!accessKey || typeof document === 'undefined') return false;

  const customer = [order.firstName, order.lastName].filter(Boolean).join(' ');
  const products = order.items.map((item, index) => {
    const variant = item.variantLabel ? ` (${item.variantLabel})` : '';
    return `${index + 1}. ${item.name}${variant} — ${item.quantity} x ${taka(item.unitPrice)} = ${taka(item.lineTotal)}`;
  });
  const message = [
    'New order on LogicBay BD',
    '',
    `Order number: ${order.orderNumber}`,
    '',
    'CUSTOMER',
    `Name: ${customer}`,
    `Mobile: ${order.mobile}`,
    `Email: ${order.email}`,
    '',
    'DELIVERY',
    `Address: ${order.address}`,
    `Upazila / Thana: ${order.upazila || '-'}`,
    `District: ${order.district}`,
    `Delivery: ${order.deliveryLabel}`,
    'Payment: Cash on Delivery',
    `Note: ${order.comment || '-'}`,
    '',
    'PRODUCTS',
    ...products,
    '',
    `Subtotal: ${taka(order.subtotal)}`,
    `Delivery fee: ${taka(order.deliveryFee)}`,
    `TOTAL: ${taka(order.total)}`,
  ].join('\n');
  const productTitle = order.items.map((item) => item.name).join(', ').slice(0, 90);
  const fields: Record<string, string> = {
    access_key: accessKey,
    subject: `New order ${order.orderNumber} — ${productTitle} — ${taka(order.total)}`,
    name: customer,
    email: order.email,
    message,
  };

  const frameName = 'web3forms-order-mail';
  let frame = document.querySelector(`iframe[name="${frameName}"]`);
  if (!frame) {
    const iframe = document.createElement('iframe');
    iframe.name = frameName;
    iframe.hidden = true;
    iframe.setAttribute('aria-hidden', 'true');
    document.body.appendChild(iframe);
    frame = iframe;
  }

  const form = document.createElement('form');
  form.method = 'POST';
  form.action = 'https://api.web3forms.com/submit';
  form.target = frameName;
  form.acceptCharset = 'UTF-8';
  for (const [name, value] of Object.entries(fields)) {
    const input = document.createElement('textarea');
    input.name = name;
    input.value = value;
    input.hidden = true;
    form.appendChild(input);
  }
  document.body.appendChild(form);
  form.submit();
  form.remove();
  return true;
}
