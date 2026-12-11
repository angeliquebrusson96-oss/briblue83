// @ts-nocheck
// ─── GÉNÉRATION DU DOCUMENT FACTURE (HTML → PDF via pdfGen.js) ──────────────
// BRIBLUE est en franchise en base de TVA (auto-entrepreneur) : la facture
// ne doit JAMAIS afficher de taux ni de montant de TVA, et doit porter la
// mention légale obligatoire "TVA non applicable, art. 293 B du CGI".
import { downloadPDF, generatePDFBase64 } from "./pdfGen";

export const STATUT_FACTURE = {
  brouillon: { label: "Brouillon", color: "#64748b", bg: "#f1f5f9" },
  envoyee:   { label: "Envoyée",   color: "#0369a1", bg: "#e0f2fe" },
  payee:     { label: "Payée",     color: "#059669", bg: "#f0fdf4" },
  annulee:   { label: "Annulée",   color: "#dc2626", bg: "#fef2f2" },
};

export function fmtEuro(n) {
  return (Number(n) || 0).toLocaleString("fr", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " €";
}

// Montant de l'acompte, que la facture le saisisse en € ou en % du total.
export function montantAcompte(facture) {
  if (!facture?.acompteValeur) return 0;
  const v = Number(facture.acompteValeur) || 0;
  return facture.acompteType === "pourcentage" ? (facture.total || 0) * v / 100 : v;
}
export function resteAPayer(facture) {
  return Math.max(0, (facture.total || 0) - montantAcompte(facture));
}

export function genererFactureHTML(client, facture) {
  const dateFacture = facture.date ? new Date(facture.date).toLocaleDateString("fr") : "—";
  // Paiement comptant par défaut (pas de délai usuel pour des clients particuliers) :
  // à adapter au cas par cas si besoin de mentionner une échéance différée.
  const lignesVente = (facture.lignes || []).filter(l => l.type === "vente");
  const lignesPresta = (facture.lignes || []).filter(l => l.type === "prestation");
  const acompte = montantAcompte(facture);
  const reste = resteAPayer(facture);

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

  return `<!DOCTYPE html><html lang="fr"><head><meta charset="UTF-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/><title>Facture ${facture.numero} — ${client.nom}</title>
<style>
@import url('https://fonts.googleapis.com/css2?family=Nunito:wght@400;500;600;700;800;900&display=swap');
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:'Inter',system-ui,sans-serif;font-size:12px;color:#1e293b;background:#fff}
.page{max-width:780px;margin:0 auto;padding:32px}
.topbar{display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:24px}
.brand{font-size:32px;font-weight:900;color:#0c1222;letter-spacing:-1.5px}
.brand span{color:#0369a1}
.facture-meta{text-align:right}
.facture-meta h1{font-size:20px;font-weight:900;color:#0c1222;margin-bottom:4px}
.facture-meta .num{font-size:13px;color:#0369a1;font-weight:700}
.facture-meta .date{font-size:11px;color:#64748b;margin-top:2px}
.parties{display:grid;grid-template-columns:1fr 1fr;gap:20px;margin-bottom:24px}
.partie{border:1px solid #e2e8f0;border-radius:10px;padding:14px 16px}
.partie h4{font-size:10px;text-transform:uppercase;letter-spacing:.5px;color:#64748b;margin-bottom:6px}
.partie .nom{font-weight:800;font-size:14px;color:#0c1222}
.partie .ligne{font-size:11px;color:#475569;margin-top:2px}
.section{margin-bottom:20px}
.section-title{background:linear-gradient(135deg,#0c1222,#1a365d);color:#fff;padding:10px 18px;border-radius:10px 10px 0 0;font-weight:800;font-size:11px;text-transform:uppercase;letter-spacing:1px}
table{width:100%;border-collapse:collapse;border:1px solid #e2e8f0}
table th{background:#f0f9ff;color:#0369a1;font-size:10px;text-transform:uppercase;letter-spacing:.5px;padding:8px 12px;text-align:left;border:1px solid #e2e8f0}
table td{padding:7px 12px;border:1px solid #e2e8f0;font-size:12px}
.center{text-align:center}
.recap{background:linear-gradient(135deg,#0c1222,#1a365d);color:#fff;border-radius:12px;padding:20px 24px;margin:20px 0;display:flex;justify-content:space-between;align-items:center}
.recap .label{font-size:11px;text-transform:uppercase;letter-spacing:1px;color:rgba(255,255,255,0.7)}
.recap .total{font-size:26px;font-weight:900}
.mentions{background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:16px 18px;font-size:10.5px;color:#64748b;line-height:1.7;margin-bottom:20px}
.mentions strong{color:#1e293b}
.footer{margin-top:24px;text-align:center;font-size:10px;color:#94a3b8;padding-top:16px;border-top:1px solid #e2e8f0}
.no-print{margin-bottom:16px;display:flex;gap:8px;flex-wrap:wrap}
.btn-print{background:linear-gradient(135deg,#0c1222,#1a365d);color:#fff;border:none;padding:14px 28px;border-radius:12px;font-weight:700;cursor:pointer;font-size:15px;font-family:inherit}
@media print{.page{padding:16px}.no-print{display:none!important}@page{margin:10mm}}
</style></head><body>
<div class="page">
<div class="no-print"><button onclick="window.print()" class="btn-print">🖨️ Imprimer / PDF</button></div>
<div class="topbar">
  <div class="brand">Bri<span>&#x2019;</span>blue</div>
  <div class="facture-meta">
    <h1>FACTURE</h1>
    <div class="num">N° ${facture.numero}</div>
    <div class="date">Date d'émission : ${dateFacture}</div>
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
${acompte > 0 ? `
<div class="section">
  <table>
    <tbody>
      <tr><td>Total facture</td><td class="center" style="width:160px"><strong>${fmtEuro(facture.total)}</strong></td></tr>
      <tr><td>Acompte versé${facture.acompteType === "pourcentage" ? ` (${facture.acompteValeur}%)` : ""}</td><td class="center">- ${fmtEuro(acompte)}</td></tr>
    </tbody>
  </table>
</div>` : ""}
<div class="recap">
  <div class="label">${acompte > 0 ? "Reste à payer" : "Total à payer"}</div>
  <div class="total">${fmtEuro(reste)}</div>
</div>
<div class="mentions">
  <strong>TVA non applicable, art. 293 B du CGI.</strong><br/>
  Paiement à réception, sauf accord contraire.<br/>
  En cas de retard de paiement, une indemnité forfaitaire pour frais de recouvrement ainsi que des pénalités de retard pourront être appliquées, conformément à la réglementation en vigueur.
</div>
<div class="footer">BRIBLUE · SIRET 84345436400053 · La Seyne-sur-Mer · 06 67 18 61 15</div>
</div>
</body></html>`;
}

export async function telechargerFacturePDF(client, facture) {
  const html = genererFactureHTML(client, facture);
  const nomFichier = `facture-${facture.numero}-${(client.nom || "client").replace(/\s+/g, "-")}.pdf`;
  await downloadPDF(html, nomFichier);
}

// Envoi automatique de la facture par email dès sa création (PDF en pièce jointe).
// Ne bloque jamais la création de la facture elle-même si l'envoi échoue.
export async function envoyerFactureEmail(client, facture) {
  if (!client?.email) return false;
  try {
    const html = genererFactureHTML(client, facture);
    const nomFichier = `facture-${facture.numero}-${(client.nom || "client").replace(/\s+/g, "-")}.pdf`;
    const pdfBase64 = await generatePDFBase64(html);
    const reste = resteAPayer(facture);
    const res = await fetch("/api/send-email", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        from: "BRIBLUE <rapport-piscine@briblue83.com>",
        to: [client.email],
        bcc: ["briblue83@hotmail.com"],
        subject: `Facture ${facture.numero} — BRIBLUE`,
        html: `<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;padding:20px">
          <h2 style="color:#0369a1">Votre facture BRIBLUE</h2>
          <p>Bonjour <strong>${client.nom}</strong>,</p>
          <p>Veuillez trouver ci-joint votre facture <strong>${facture.numero}</strong> d'un montant de <strong>${fmtEuro(reste)}</strong>.</p>
          <p style="margin-top:24px">Cordialement,<br/><strong>Dorian Briaire</strong><br/>BRI BLUE — Entretien & Traitement de piscines<br/>06 67 18 61 15</p>
        </div>`,
        text: `Bonjour ${client.nom},\n\nVotre facture ${facture.numero} (${fmtEuro(reste)}) est en pièce jointe.\n\nCordialement,\nDorian Briaire - BRI BLUE`,
        attachments: [{ filename: nomFichier, content: pdfBase64 }],
      }),
    });
    return res.ok;
  } catch (e) {
    console.warn("[briblue] envoyerFactureEmail échoué:", e?.message);
    return false;
  }
}
