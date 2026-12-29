# Zero-Fee UPI Payment Auto-Verification (Optional Upgrade)

By default, LeadsWine uses **Direct UPI QR + 12-digit UTR verification** with **₹0 gateway fees**.
You can verify payments in 1 click inside the Admin Panel.

When you want **automatic activation with ₹0 fee**, set up this free Google Apps Script on the Gmail account receiving your bank/UPI credit alert emails:

```javascript
const WEBHOOK_URL = 'https://YOUR_PROJECT_REF.supabase.co/functions/v1/payment-auto-match';
const WEBHOOK_SECRET = 'YOUR_PAYMENT_WEBHOOK_SECRET';

function checkUpiCredits() {
  const threads = GmailApp.search('is:unread (credited OR "UPI") newer_than:1d', 0, 15);
  for (const thread of threads) {
    for (const msg of thread.getMessages()) {
      if (!msg.isUnread()) continue;
      const body = msg.getPlainBody();
      const orderMatch = body.match(/LW-[A-Z0-9]{6}/);
      const utrMatch = body.match(/\b\d{12}\b/);
      const amtMatch = body.match(/(?:Rs\.?|INR|₹)\s*([\d,]+(?:\.\d{1,2})?)/i);
      if (orderMatch || utrMatch) {
        const res = UrlFetchApp.fetch(WEBHOOK_URL, {
          method: 'post',
          contentType: 'application/json',
          headers: { 'x-webhook-secret': WEBHOOK_SECRET },
          payload: JSON.stringify({
            orderCode: orderMatch ? orderMatch[0] : null,
            utrNumber: utrMatch ? utrMatch[0] : null,
            amountInr: amtMatch ? Number(amtMatch[1].replace(/,/g, '')) : null,
          }),
          muteHttpExceptions: true,
        });
        if (res.getResponseCode() === 200) msg.markRead();
      }
    }
  }
}
```

Set a time-driven trigger every **5 minutes** in Apps Script.
