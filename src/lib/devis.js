// @ts-nocheck
// ─── GÉNÉRATION DU DOCUMENT DEVIS (HTML → PDF) + EMAIL AVEC LIEN DE SIGNATURE ─
import { downloadPDF, generatePDFBase64 } from "./pdfGen";
import { fmtEuro } from "./factures";

// Montant de l'acompte demandé à la signature, en € ou en % du total.
export function montantAcompteDevis(devis) {
  if (!devis?.acompteValeur) return 0;
  const v = Number(devis.acompteValeur) || 0;
  return devis.acompteType === "pourcentage" ? (devis.total || 0) * v / 100 : v;
}

export const STATUT_DEVIS = {
  brouillon: { label: "Brouillon", color: "#64748b", bg: "#f1f5f9" },
  envoye:    { label: "Envoyé",    color: "#0369a1", bg: "#e0f2fe" },
  accepte:   { label: "Accepté",   color: "#059669", bg: "#f0fdf4" },
  refuse:    { label: "Refusé",    color: "#dc2626", bg: "#fef2f2" },
};

export function genererDevisHTML(client, devis, facturation = {}) {
  const dateDevis = devis.date ? new Date(devis.date).toLocaleDateString("fr") : "—";
  const dateValidite = devis.date ? new Date(new Date(devis.date).getTime() + (devis.validiteJours || 30) * 86400000).toLocaleDateString("fr") : "—";
  const lignesVente = (devis.lignes || []).filter(l => l.type === "vente");
  const lignesPresta = (devis.lignes || []).filter(l => l.type === "prestation");

  const ligneRow = (l) => {
    const qte = Number(l.qte) || 1;
    const pu = Number(l.prixUnitaire) || 0;
    return `<tr><td>${l.description || ""}</td><td class="center">${qte}</td><td class="center">${fmtEuro(pu)}</td><td class="center"><strong>${fmtEuro(qte * pu)}</strong></td></tr>`;
  };
  const sectionVente = lignesVente.length ? `
  <div class="section">
    <div class="section-title">Vente de produits</div>
    <table><thead><tr><th>Désignation</th><th class="center">Qté</th><th class="center">Prix unitaire</th><th class="center">Total</th></tr></thead>
    <tbody>${lignesVente.map(ligneRow).join("")}</tbody></table>
  </div>` : "";
  const sectionPresta = lignesPresta.length ? `
  <div class="section">
    <div class="section-title">Prestations</div>
    <table><thead><tr><th>Désignation</th><th class="center">Qté</th><th class="center">Prix unitaire</th><th class="center">Total</th></tr></thead>
    <tbody>${lignesPresta.map(ligneRow).join("")}</tbody></table>
  </div>` : "";

  const sigHTML = devis.signatureClient
    ? `<img src="${devis.signatureClient}" style="max-height:70px;display:block;margin-top:8px;border-radius:6px;"/>`
    : `<div style="border:1.5px dashed #cbd5e1;border-radius:8px;height:70px;"></div>`;
  const acompte = montantAcompteDevis(devis);

  return `<!DOCTYPE html><html lang="fr"><head><meta charset="UTF-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/><title>Devis ${devis.numero} — ${client.nom}</title>
<style>
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:Arial,Helvetica,sans-serif;font-size:11px;color:#1f2937;background:#fff}
.page{max-width:780px;margin:0 auto;padding:40px}
.topbar{display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:36px;padding-bottom:20px;border-bottom:2px solid #1f2937}
.brand{font-size:22px;font-weight:700;color:#1f2937}
.brand-sub{font-size:10px;color:#6b7280;margin-top:3px}
.devis-meta{text-align:right}
.devis-meta h1{font-size:16px;font-weight:700;color:#1f2937;letter-spacing:.5px;margin-bottom:6px}
.devis-meta .num{font-size:12px;color:#1f2937;font-weight:700}
.devis-meta .date{font-size:10.5px;color:#6b7280;margin-top:2px}
.parties{display:grid;grid-template-columns:1fr 1fr;gap:20px;margin-bottom:28px}
.partie h4{font-size:9px;text-transform:uppercase;letter-spacing:.5px;color:#9ca3af;margin-bottom:5px;font-weight:700}
.partie .nom{font-weight:700;font-size:12.5px;color:#1f2937}
.partie .ligne{font-size:10.5px;color:#4b5563;margin-top:2px}
.section{margin-bottom:18px}
.section-title{font-size:9.5px;font-weight:700;text-transform:uppercase;letter-spacing:.5px;color:#6b7280;margin-bottom:6px}
table{width:100%;border-collapse:collapse}
table th{border-bottom:1.5px solid #1f2937;color:#1f2937;font-size:9.5px;text-transform:uppercase;letter-spacing:.3px;padding:6px 8px;text-align:left}
table td{padding:7px 8px;border-bottom:1px solid #e5e7eb;font-size:11px}
.center{text-align:right}
th.center{text-align:right}
.recap-wrap{display:flex;justify-content:flex-end;margin:18px 0}
.recap{min-width:260px}
.recap-row{display:flex;justify-content:space-between;padding:5px 0;font-size:11px;color:#4b5563}
.recap-row.total{border-top:2px solid #1f2937;margin-top:4px;padding-top:8px;font-size:14px;font-weight:700;color:#1f2937}
.mentions{font-size:9.5px;color:#6b7280;line-height:1.6;margin:18px 0}
.rib{font-size:10.5px;color:#374151;line-height:1.7;margin:14px 0;padding:12px 14px;background:#f9fafb;border:1px solid #e5e7eb;border-radius:6px}
.rib-title{font-size:9px;text-transform:uppercase;letter-spacing:.5px;color:#9ca3af;font-weight:700;margin-bottom:4px}
.sig-section{border:1px solid #e5e7eb;border-radius:8px;padding:16px;margin-bottom:20px}
.sig-title{font-size:12px;font-weight:700;color:#1f2937;margin-bottom:6px}
.sig-sub{font-size:10.5px;color:#6b7280;margin-bottom:10px}
.footer{margin-top:20px;text-align:center;font-size:9.5px;color:#9ca3af;padding-top:14px;border-top:1px solid #e5e7eb}
.no-print{margin-bottom:16px;display:flex;gap:8px;flex-wrap:wrap}
.btn-print{background:#1f2937;color:#fff;border:none;padding:12px 24px;border-radius:8px;font-weight:700;cursor:pointer;font-size:14px;font-family:inherit}
@media print{.page{padding:16px}.no-print{display:none!important}@page{margin:10mm}}
</style></head><body>
<div class="page">
<div class="no-print"><button onclick="window.print()" class="btn-print">🖨️ Imprimer / PDF</button></div>
<div class="topbar">
  <div>
    <div class="brand">BRI'BLUE</div>
    <div class="brand-sub">Entretien & Traitement de piscines</div>
  </div>
  <div class="devis-meta">
    <h1>DEVIS</h1>
    <div class="num">N° ${devis.numero}</div>
    <div class="date">Émis le ${dateDevis} · Valable jusqu'au ${dateValidite}</div>
  </div>
</div>
<div class="parties">
  <div class="partie">
    <h4>Émetteur</h4>
    <div class="nom">Dorian Briaire — BRIBLUE</div>
    <div class="ligne">La Seyne-sur-Mer</div>
    <div class="ligne">SIRET 84345436400053</div>
    <div class="ligne">06 67 18 61 15</div>
  </div>
  <div class="partie">
    <h4>Client</h4>
    <div class="nom">${client.nom}</div>
    ${client.adresse ? `<div class="ligne">${client.adresse}</div>` : ""}
    ${client.email ? `<div class="ligne">${client.email}</div>` : ""}
    ${client.tel ? `<div class="ligne">${client.tel}</div>` : ""}
  </div>
</div>
${sectionVente}
${sectionPresta}
<div class="recap-wrap">
  <div class="recap">
    <div class="recap-row total"><span>Total du devis</span><span>${fmtEuro(devis.total)}</span></div>
    ${acompte > 0 ? `<div class="recap-row"><span>Acompte demandé à la signature${devis.acompteType === "pourcentage" ? ` (${devis.acompteValeur}%)` : ""}</span><span>${fmtEuro(acompte)}</span></div>` : ""}
  </div>
</div>
${facturation?.iban ? `
<div class="rib">
  <div class="rib-title">Coordonnées bancaires</div>
  ${facturation.titulaire ? `<div>Titulaire : ${facturation.titulaire}</div>` : ""}
  <div>IBAN : ${facturation.iban}</div>
  ${facturation.bic ? `<div>BIC : ${facturation.bic}</div>` : ""}
</div>` : ""}
<div class="mentions"><strong>TVA non applicable, art. 293 B du CGI.</strong><br/>Devis valable ${devis.validiteJours || 30} jours à compter de sa date d'émission.</div>
<div class="sig-section">
  <div class="sig-title">Bon pour accord</div>
  <div class="sig-sub">${devis.signatureClient ? "Devis accepté et signé par le client." : "Signez ci-dessous pour valider ce devis."}</div>
  ${sigHTML}
</div>
<div class="footer">BRIBLUE · SIRET 84345436400053 · La Seyne-sur-Mer · 06 67 18 61 15</div>
</div>
</body></html>`;
}

export async function telechargerDevisPDF(client, devis, facturation) {
  const html = genererDevisHTML(client, devis, facturation);
  const nomFichier = `devis-${devis.numero}-${(client.nom || "client").replace(/\s+/g, "-")}.pdf`;
  await downloadPDF(html, nomFichier);
}

export async function envoyerDevisEmail(client, devis, facturation) {
  if (!client?.email) return false;
  try {
    const html = genererDevisHTML(client, devis, facturation);
    const nomFichier = `devis-${devis.numero}-${(client.nom || "client").replace(/\s+/g, "-")}.pdf`;
    const pdfBase64 = await generatePDFBase64(html);
    const sigLink = `${window.location.origin}/devis-sign.html?clientId=${client.id}&devisId=${devis.id}`;
    const dateStr = new Date(devis.date || new Date()).toLocaleDateString("fr", { day: "2-digit", month: "long", year: "numeric" });
    const res = await fetch("/api/send-email", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        from: "BRIBLUE <rapport-piscine@briblue83.com>",
        to: [client.email],
        bcc: ["briblue83@hotmail.com"],
        subject: `Devis ${devis.numero} — BRIBLUE`,
        html: `<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;padding:20px">
          <h2 style="color:#0369a1">Votre devis BRIBLUE</h2>
          <p>Bonjour <strong>${client.nom}</strong>,</p>
          <p>Veuillez trouver ci-joint votre devis <strong>${devis.numero}</strong>, émis le <strong>${dateStr}</strong>, d'un montant de <strong>${fmtEuro(devis.total)}</strong>.</p>
          <table width="100%" cellpadding="0" cellspacing="0" style="margin:20px 0;">
            <tr><td style="background:#0369a1;border-radius:10px;padding:14px 24px;text-align:center;">
              <a href="${sigLink}" style="color:#ffffff;font-size:16px;font-weight:bold;text-decoration:none;display:block;">➡ Cliquez ici pour valider le devis</a>
            </td></tr>
          </table>
          <p style="margin-top:24px">Cordialement,<br/><strong>Dorian Briaire</strong><br/>BRI BLUE — Entretien & Traitement de piscines<br/>06 67 18 61 15</p>
        </div>`,
        text: `Bonjour ${client.nom},\n\nVotre devis ${devis.numero}, émis le ${dateStr} (${fmtEuro(devis.total)}), est en pièce jointe. Pour le valider : ${sigLink}\n\nCordialement,\nDorian Briaire - BRI BLUE`,
        attachments: [{ filename: nomFichier, content: pdfBase64 }],
      }),
    });
    return res.ok;
  } catch (e) {
    console.warn("[briblue] envoyerDevisEmail échoué:", e?.message);
    return false;
  }
}
