// API serverless (Vercel) : récupère les commandes Shopify d'une journée.
// Variables d'environnement :
//   APP_PASSWORD           mot de passe d'accès à l'app (obligatoire)
//   SHOPIFY_SHOP           ex. ma-boutique.myshopify.com (obligatoire)
//   SHOPIFY_ACCESS_TOKEN   token shpat_... (si tu en as un)
//   OU SHOPIFY_CLIENT_ID + SHOPIFY_CLIENT_SECRET (app créée dans le Dev Dashboard)
//   SHOPIFY_API_VERSION    optionnel (défaut 2026-10)

const API_VERSION = process.env.SHOPIFY_API_VERSION || '2026-10';
let cached = { token: null, exp: 0 };

async function getToken() {
  if (process.env.SHOPIFY_ACCESS_TOKEN) return process.env.SHOPIFY_ACCESS_TOKEN;
  if (cached.token && Date.now() < cached.exp) return cached.token;

  const { SHOPIFY_SHOP, SHOPIFY_CLIENT_ID, SHOPIFY_CLIENT_SECRET } = process.env;
  if (!SHOPIFY_CLIENT_ID || !SHOPIFY_CLIENT_SECRET) {
    throw new Error('Configure SHOPIFY_ACCESS_TOKEN ou SHOPIFY_CLIENT_ID + SHOPIFY_CLIENT_SECRET.');
  }
  const r = await fetch(`https://${SHOPIFY_SHOP}/admin/oauth/access_token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'client_credentials',
      client_id: SHOPIFY_CLIENT_ID,
      client_secret: SHOPIFY_CLIENT_SECRET,
    }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) {
    throw new Error('Connexion Shopify refusée : ' + (j.error_description || j.error || r.status));
  }
  cached = { token: j.access_token, exp: Date.now() + ((j.expires_in || 86399) - 300) * 1000 };
  return cached.token;
}

const QUERY = `
query Orders($q: String!, $cursor: String) {
  orders(first: 100, after: $cursor, query: $q, sortKey: CREATED_AT) {
    pageInfo { hasNextPage endCursor }
    nodes {
      name
      createdAt
      cancelledAt
      taxesIncluded
      email
      phone
      customAttributes { key value }
      billingAddress { name company address1 address2 city zip phone }
      shippingAddress { name company address1 address2 city zip phone }
      lineItems(first: 100) {
        nodes {
          sku
          title
          variantTitle
          quantity
          originalUnitPriceSet { shopMoney { amount } }
          discountedUnitPriceSet { shopMoney { amount } }
          taxLines { rate }
        }
      }
      shippingLines(first: 5) {
        nodes {
          title
          originalPriceSet { shopMoney { amount } }
          discountedPriceSet { shopMoney { amount } }
          taxLines { rate }
        }
      }
    }
  }
}`;

const money = (s) => Number(s && s.shopMoney ? s.shopMoney.amount : 0) || 0;
const pct = (taxLines) =>
  taxLines && taxLines.length && taxLines[0].rate != null
    ? Math.round(taxLines[0].rate * 10000) / 100
    : null;

function normalize(o) {
  const b = o.billingAddress || {};
  const s = o.shippingAddress || {};
  const addr = (a) => [a.address1, a.address2, a.zip, a.city].filter(Boolean).join(', ');
  const mfAttr = (o.customAttributes || []).find((a) => /^(mf|m\.f|matricule)/i.test(a.key || ''));
  return {
    name: o.name,
    number: Number(String(o.name).replace(/\D/g, '')) || 0,
    createdAt: o.createdAt,
    taxesIncluded: !!o.taxesIncluded,
    client: {
      name: b.company || b.name || s.company || s.name || '',
      address: addr(b) || addr(s),
      phone: b.phone || s.phone || o.phone || '',
      mf: mfAttr ? mfAttr.value : '',
    },
    lines: o.lineItems.nodes.map((l) => ({
      ref: l.sku || '',
      label: l.title + (l.variantTitle ? ' - ' + l.variantTitle : ''),
      qty: l.quantity,
      unitOriginal: money(l.originalUnitPriceSet),
      unitDiscounted: money(l.discountedUnitPriceSet),
      rate: pct(l.taxLines),
    })),
    shipping: o.shippingLines.nodes
      .map((sl) => ({
        title: sl.title || 'Livraison',
        original: money(sl.originalPriceSet),
        discounted: money(sl.discountedPriceSet),
        rate: pct(sl.taxLines),
      }))
      .filter((sl) => sl.original > 0),
  };
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    if (!process.env.APP_PASSWORD) {
      return res.status(500).json({ error: 'APP_PASSWORD non configuré sur le serveur.' });
    }
    if (req.headers['x-app-password'] !== process.env.APP_PASSWORD) {
      return res.status(401).json({ error: 'Mot de passe incorrect.' });
    }
    if (!process.env.SHOPIFY_SHOP) {
      return res.status(500).json({ error: 'SHOPIFY_SHOP non configuré sur le serveur.' });
    }

    const date = String((req.query && req.query.date) || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return res.status(400).json({ error: 'Date invalide (format AAAA-MM-JJ).' });
    }
    // Journée en heure de Tunis (UTC+1, pas d'heure d'été)
    const start = new Date(date + 'T00:00:00+01:00');
    const end = new Date(start.getTime() + 24 * 3600 * 1000);
    const iso = (d) => d.toISOString().replace('.000Z', 'Z');
    const q = `created_at:>='${iso(start)}' created_at:<'${iso(end)}'`;

    const token = await getToken();
    const orders = [];
    let cursor = null;

    for (let i = 0; i < 10; i++) {
      const r = await fetch(`https://${process.env.SHOPIFY_SHOP}/admin/api/${API_VERSION}/graphql.json`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Shopify-Access-Token': token },
        body: JSON.stringify({ query: QUERY, variables: { q, cursor } }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error('Shopify HTTP ' + r.status);
      if (j.errors) throw new Error('Shopify : ' + JSON.stringify(j.errors).slice(0, 300));
      const page = j.data.orders;
      page.nodes.filter((o) => !o.cancelledAt).forEach((o) => orders.push(normalize(o)));
      if (!page.pageInfo.hasNextPage) break;
      cursor = page.pageInfo.endCursor;
    }

    orders.sort((a, b) => a.number - b.number);
    res.status(200).json({ date, orders });
  } catch (e) {
    res.status(500).json({ error: e.message || 'Erreur serveur' });
  }
};
