// Calcul des factures + dessin du PDF selon le modèle Ste SAFKO TRADING.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Invoice = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const COMPANY = {
    name: 'Ste SAFKO TRADING',
    activity: 'Commerce en gros',
    address: 'Zaouia Sousse, route msaken',
    tel: '27156158',
    mf: '1846442/G/P/M000',
    rne: '000002/T/D/C/000',
  };

  const DEFAULTS = { defaultTva: 19, timbre: 1, prefix: '' };

  const r3 = (x) => Math.round((x + Number.EPSILON) * 1000) / 1000;
  const fmt = (n) => {
    const [i, d] = r3(n).toFixed(3).split('.');
    return i.replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + '.' + d;
  };

  // ---------- Montant en lettres (français) ----------
  const U = ['zéro', 'un', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf', 'dix', 'onze', 'douze', 'treize', 'quatorze', 'quinze', 'seize'];
  const T = ['', '', 'vingt', 'trente', 'quarante', 'cinquante', 'soixante'];

  function below100(n, final) {
    if (n < 17) return U[n];
    if (n < 20) return 'dix-' + U[n - 10];
    if (n < 70) {
      const t = Math.floor(n / 10), u = n % 10;
      if (u === 0) return T[t];
      if (u === 1) return T[t] + ' et un';
      return T[t] + '-' + U[u];
    }
    if (n < 80) {
      const u = n - 60;
      if (u === 11) return 'soixante et onze';
      return 'soixante-' + below100(u);
    }
    if (n === 80) return final ? 'quatre-vingts' : 'quatre-vingt';
    return 'quatre-vingt-' + below100(n - 80);
  }

  function below1000(n, final) {
    const h = Math.floor(n / 100), r = n % 100;
    if (h === 0) return below100(r, final);
    if (h === 1) return 'cent' + (r ? ' ' + below100(r, final) : '');
    return U[h] + ' cent' + (r ? ' ' + below100(r, final) : final ? 's' : '');
  }

  function words(n) {
    if (n === 0) return 'zéro';
    const parts = [];
    const m = Math.floor(n / 1000000);
    const th = Math.floor(n / 1000) % 1000;
    const rest = n % 1000;
    if (m) parts.push(m === 1 ? 'un million' : below1000(m, false) + ' millions');
    if (th) parts.push(th === 1 ? 'mille' : below1000(th, false) + ' mille');
    if (rest) parts.push(below1000(rest, true));
    return parts.join(' ');
  }

  function amountInWords(amount) {
    const total = Math.round(amount * 1000);
    const d = Math.floor(total / 1000), m = total % 1000;
    const w = words(d);
    const de = d >= 1000000 && d % 1000000 === 0 ? ' de' : '';
    let s = w.charAt(0).toUpperCase() + w.slice(1) + de + ' dinar' + (d > 1 ? 's' : '');
    if (m) s += ' et ' + words(m) + ' millime' + (m > 1 ? 's' : '');
    return s;
  }

  // ---------- Calcul d'une facture ----------
  function tunisDate(iso) {
    const d = new Date(iso);
    const fr = d.toLocaleDateString('fr-FR', { timeZone: 'Africa/Tunis', day: '2-digit', month: '2-digit', year: 'numeric' });
    return fr;
  }

  function computeInvoice(order, settings) {
    const s = Object.assign({}, DEFAULTS, settings || {});
    const src = order.lines.slice();
    (order.shipping || []).forEach((sh) =>
      src.push({ ref: '', label: sh.title || 'Livraison', qty: 1, unitOriginal: sh.original, unitDiscounted: sh.discounted, rate: sh.rate })
    );

    const lines = src.map((l) => {
      const rate = l.rate != null ? l.rate : Number(s.defaultTva);
      const k = order.taxesIncluded ? 1 : 1 + rate / 100;
      const gross = l.unitOriginal * k * l.qty;
      const net = l.unitDiscounted * k * l.qty;
      return {
        ref: l.ref, label: l.label, qty: l.qty, rate,
        puTtc: r3(l.unitOriginal * k), mntTtc: r3(gross), _gross: gross, _net: net,
      };
    });

    const groupsMap = {};
    lines.forEach((l) => {
      const g = (groupsMap[l.rate] = groupsMap[l.rate] || { rate: l.rate, ttcNet: 0, htNet: 0, htGross: 0 });
      g.ttcNet += l._net;
      g.htNet += l._net / (1 + l.rate / 100);
      g.htGross += l._gross / (1 + l.rate / 100);
    });
    const groups = Object.values(groupsMap).sort((a, b) => a.rate - b.rate).map((g) => {
      const base = r3(g.htNet);
      return { rate: g.rate, base, tva: r3(r3(g.ttcNet) - base), htGross: g.htGross };
    });

    const totalHT = r3(groups.reduce((a, g) => a + g.htGross, 0));
    const netHT = r3(groups.reduce((a, g) => a + g.base, 0));
    const remise = Math.max(0, r3(totalHT - netHT));
    const totalTVA = r3(groups.reduce((a, g) => a + g.tva, 0));
    const timbre = r3(Number(s.timbre));
    const netAPayer = r3(netHT + totalTVA + timbre);

    const year = new Date(order.createdAt).toLocaleDateString('en-CA', { timeZone: 'Africa/Tunis' }).slice(0, 4);
    const numero = (s.prefix || '') + year + '/' + String(order.number).padStart(5, '0');

    return {
      numero, date: tunisDate(order.createdAt), orderName: order.name, client: order.client,
      lines, groups, totalHT, remise, netHT, totalTVA, timbre, netAPayer,
      inWords: amountInWords(netAPayer),
    };
  }

  // ---------- Dessin PDF ----------
  const P = (v) => (v * 210) / 920; // px du modèle -> mm

  function paginate(doc, lines) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    const top = P(306) + 0.8, bottom = P(842) - 0.8;
    const pages = [[]];
    let y = top;
    lines.forEach((l) => {
      const desc = doc.splitTextToSize(l.label || '', P(523 - 180) - 3).slice(0, 3);
      const ref = doc.splitTextToSize(l.ref || '', P(180 - 47) - 3).slice(0, 3);
      const n = Math.max(desc.length, ref.length, 1);
      const h = Math.max(6, n * 3.5 + 2.4);
      if (y + h > bottom && pages[pages.length - 1].length) {
        pages.push([]);
        y = top;
      }
      pages[pages.length - 1].push({ l, desc, ref, h, y });
      y += h;
    });
    return pages;
  }

  function drawPage(doc, inv, rows, page, pages) {
    const last = page === pages;
    doc.setDrawColor(0);
    doc.setLineWidth(0.25);
    doc.setTextColor(0);
    const rbox = (x1, y1, x2, y2) => doc.roundedRect(P(x1), P(y1), P(x2 - x1), P(y2 - y1), 3.5, 3.5);
    const T_ = (txt, x, y, o) => doc.text(String(txt), P(x), P(y), Object.assign({ baseline: 'middle' }, o || {}));
    const bold = (sz) => { doc.setFont('helvetica', 'bold'); doc.setFontSize(sz); };
    const norm = (sz) => { doc.setFont('helvetica', 'normal'); doc.setFontSize(sz); };

    // Cadre N° / Date / Page
    rbox(488, 37, 877, 98);
    doc.line(P(488), P(68), P(877), P(68));
    doc.line(P(638), P(37), P(638), P(98));
    doc.line(P(768), P(37), P(768), P(98));
    bold(9);
    T_('Facture N°', 563, 52.5, { align: 'center' });
    T_('Date', 703, 52.5, { align: 'center' });
    T_('Page', 822.5, 52.5, { align: 'center' });
    norm(9);
    T_(inv.numero, 563, 83, { align: 'center' });
    T_(inv.date, 703, 83, { align: 'center' });
    T_(page + '/' + pages, 822.5, 83, { align: 'center' });

    // Société
    bold(12); T_(COMPANY.name, 47, 115);
    norm(9);
    T_(COMPANY.activity, 47, 138);
    T_(COMPANY.address, 47, 167);
    T_('Tél:', 47, 195); T_(COMPANY.tel, 257, 195);
    T_('MF:', 47, 219); T_(COMPANY.mf, 82, 219);
    T_('RNE: ' + COMPANY.rne, 257, 219);

    // Cadre client
    rbox(488, 118, 877, 250);
    bold(9);
    T_('Réf:', 512, 135); T_('Client:', 512, 158); T_('Adresse:', 512, 181);
    T_('Tél:', 512, 215); T_('M.F:', 512, 238); T_('R.N.E:', 697, 238);
    norm(9);
    const c = inv.client || {};
    T_(inv.orderName || '', 578, 135);
    T_(doc.splitTextToSize(c.name || '', P(877 - 578 - 8))[0] || '', 578, 158);
    const adr = doc.splitTextToSize(c.address || '', P(877 - 578 - 8)).slice(0, 2);
    adr.forEach((t, i) => T_(t, 578, 181 + i * 14));
    T_(c.phone || '', 545, 215);
    T_(c.mf || '', 552, 238);

    // Tableau des articles
    doc.setFillColor(238, 238, 238);
    doc.rect(P(47), P(267), P(877 - 47), P(306 - 267), 'F');
    doc.rect(P(47), P(267), P(877 - 47), P(842 - 267));
    doc.line(P(47), P(306), P(877), P(306));
    [180, 523, 603, 681, 774].forEach((x) => doc.line(P(x), P(267), P(x), P(842)));
    bold(9);
    T_('Référence', 55, 287); T_('Désignation', 189, 287);
    T_('Qté', 531, 287); T_('TVA %', 611, 287); T_('PU TTC', 689, 287); T_('Mnt TTC', 782, 287);

    norm(8);
    rows.forEach((r) => {
      const cy = r.y + r.h / 2;
      const hh = (r.desc.length - 1) * 3.5 / 2;
      doc.text(r.ref, P(52), cy - ((r.ref.length - 1) * 3.5) / 2, { baseline: 'middle' });
      doc.text(r.desc, P(185), cy - hh, { baseline: 'middle', lineHeightFactor: 1.15 });
      doc.text(String(r.l.qty), P(597), cy, { align: 'right', baseline: 'middle' });
      doc.text(String(r.l.rate), P(675), cy, { align: 'right', baseline: 'middle' });
      doc.text(fmt(r.l.puTtc), P(768), cy, { align: 'right', baseline: 'middle' });
      doc.text(fmt(r.l.mntTtc), P(871), cy, { align: 'right', baseline: 'middle' });
    });

    // Base TVA
    const gRows = Math.max(1, inv.groups.length);
    const rowH = gRows > 1 ? 4.5 : 6;
    doc.rect(P(47), P(857), P(370 - 47), P(889 - 857) + gRows * rowH);
    doc.line(P(47), P(889), P(370), P(889));
    bold(8.5);
    T_('Base TVA', 55, 873); T_('Taux', 175, 873); T_('Montant', 276, 873);
    if (last) {
      norm(8);
      inv.groups.forEach((g, i) => {
        const y = P(889) + rowH * i + rowH / 2;
        doc.text(fmt(g.base), P(55), y, { baseline: 'middle' });
        doc.text(g.rate + ' %', P(175), y, { baseline: 'middle' });
        doc.text(fmt(g.tva), P(276), y, { baseline: 'middle' });
      });
    }

    bold(9); T_('Cachet et signature', 47, 960);

    // Montant en lettres
    rbox(47, 1008, 512, 1092);
    bold(9); T_('Arrêtée la présente facture à la somme de :', 60, 1030);
    if (last) {
      norm(9);
      const w = doc.splitTextToSize(inv.inWords, P(512 - 47 - 26)).slice(0, 2);
      w.forEach((t, i) => T_(t, 60, 1052 + i * 14));
    }

    // Totaux
    rbox(543, 858, 877, 1090);
    const labels = ['Total HT :', 'Total Remise :', 'Total Net HT :', 'Total TVA :', 'Timbre Fiscal :', 'Net à payer :'];
    const ys = [881, 914, 951, 988, 1022, 1057];
    bold(9);
    labels.forEach((t, i) => T_(t, 561, ys[i]));
    if (last) {
      const vals = [inv.totalHT, inv.remise, inv.netHT, inv.totalTVA, inv.timbre, inv.netAPayer];
      vals.forEach((v, i) => {
        i === 5 ? bold(10) : norm(9);
        T_(fmt(v), 865, ys[i], { align: 'right' });
      });
    }
  }

  function buildPdf(jsPDF, invoices) {
    const doc = new jsPDF({ unit: 'mm', format: 'a4' });
    let first = true;
    invoices.forEach((inv) => {
      const pages = paginate(doc, inv.lines);
      pages.forEach((rows, i) => {
        if (!first) doc.addPage();
        first = false;
        drawPage(doc, inv, rows, i + 1, pages.length);
      });
    });
    return doc;
  }

  const fileName = (inv) => 'Facture_' + inv.numero.replace(/[\/\\]/g, '-') + '.pdf';

  return { COMPANY, DEFAULTS, computeInvoice, buildPdf, amountInWords, fmt, fileName };
});
