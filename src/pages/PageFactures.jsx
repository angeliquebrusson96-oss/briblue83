// @ts-nocheck
import React, { useState, useMemo } from "react";
import { DS, Ico } from "../utils/constants";
import { Card, BtnPrimary } from "../components/ui";
import { showConfirm, toastSuccess, toastError } from "../styles";
import { STATUT_FACTURE, telechargerFacturePDF } from "../lib/factures";

function fmtEuro(n) {
  return (Number(n) || 0).toLocaleString("fr", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " €";
}

export function PageFactures({ clients, factures, stock, stockMeta, livraisons, onCreateFacture, onUpdateStatut }) {
  const [showForm, setShowForm] = useState(false);
  const [clientId, setClientId] = useState("");
  const [lignes, setLignes] = useState([]);
  const [showProduits, setShowProduits] = useState(false);

  const list = Object.values(factures || {}).sort((a, b) => (b.creeAt || "").localeCompare(a.creeAt || ""));
  const totalPaye = list.filter(f => f.statut === "payee").reduce((s, f) => s + (f.total || 0), 0);
  const totalEnAttente = list.filter(f => f.statut === "brouillon" || f.statut === "envoyee").reduce((s, f) => s + (f.total || 0), 0);

  const client = clients.find(c => c.id === clientId);
  const livraisonsAFacturer = (livraisons || []).filter(l => l.clientId === clientId && l.statut === "aFacturer");
  const total = lignes.reduce((s, l) => s + (Number(l.qte) || 1) * (Number(l.prixUnitaire) || 0), 0);

  const resetForm = () => { setShowForm(false); setClientId(""); setLignes([]); setShowProduits(false); };

  const addLigneProduit = (nom) => {
    const prix = stockMeta?.[nom]?.prix || 0;
    setLignes(prev => [...prev, { type: "vente", description: nom, qte: 1, prixUnitaire: prix }]);
    setShowProduits(false);
  };
  const addLignePrestation = () => {
    setLignes(prev => [...prev, { type: "prestation", description: "", qte: 1, prixUnitaire: 0 }]);
  };
  const addLigneLivraison = (l) => {
    setLignes(prev => [...prev, { type: "vente", description: l.description || "Livraison du " + l.date, qte: 1, prixUnitaire: Number(l.montant) || 0, livraisonId: l.id }]);
  };
  const updateLigne = (idx, patch) => {
    setLignes(prev => prev.map((l, i) => i === idx ? { ...l, ...patch } : l));
  };
  const removeLigne = (idx) => setLignes(prev => prev.filter((_, i) => i !== idx));

  const handleCreer = () => {
    if (!clientId) { toastError("Choisis un client."); return; }
    if (lignes.length === 0) { toastError("Ajoute au moins une ligne."); return; }
    onCreateFacture(clientId, lignes);
    toastSuccess("Facture créée.");
    resetForm();
  };

  return (
    <div className="fade-in">
      <div style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: 8, marginBottom: 16 }}>
        {[
          { label: "Total factures", val: list.length, color: "#0891b2", bg: "#e0f2fe" },
          { label: "Payé", val: fmtEuro(totalPaye), color: "#059669", bg: "#f0fdf4" },
          { label: "En attente", val: fmtEuro(totalEnAttente), color: "#d97706", bg: "#fffbeb" },
        ].map(s => (
          <div key={s.label} style={{ background: s.bg, borderRadius: 14, padding: "12px 8px", textAlign: "center", border: "1px solid " + s.color + "22" }}>
            <div style={{ fontSize: 18, fontWeight: 900, color: s.color, lineHeight: 1 }}>{s.val}</div>
            <div style={{ fontSize: 10, color: s.color, fontWeight: 700, marginTop: 3, textTransform: "uppercase", letterSpacing: .4 }}>{s.label}</div>
          </div>
        ))}
      </div>

      {!showForm ? (
        <BtnPrimary onClick={() => setShowForm(true)} bg={DS.blue} icon={Ico.plus(13, "#fff")} style={{ width: "100%", marginBottom: 16, borderRadius: DS.radiusSm }}>
          Nouvelle facture
        </BtnPrimary>
      ) : (
        <Card style={{ marginBottom: 16 }}>
          <div style={{ fontWeight: 800, fontSize: 14, color: DS.dark, marginBottom: 10 }}>Nouvelle facture</div>

          <select value={clientId} onChange={e => setClientId(e.target.value)}
            style={{ width: "100%", padding: "10px 12px", borderRadius: 10, border: "1.5px solid " + DS.border, fontSize: 13, fontFamily: "inherit", marginBottom: 12, background: "#fff" }}>
            <option value="">— Choisir un client —</option>
            {clients.map(c => <option key={c.id} value={c.id}>{c.nom}</option>)}
          </select>

          {clientId && (
            <>
              {livraisonsAFacturer.length > 0 && (
                <div style={{ marginBottom: 12 }}>
                  <div style={{ fontSize: 11, fontWeight: 700, color: DS.mid, marginBottom: 6, textTransform: "uppercase", letterSpacing: .4 }}>Livraisons à facturer</div>
                  <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                    {livraisonsAFacturer.map(l => (
                      <button key={l.id} onClick={() => addLigneLivraison(l)} className="btn-hover"
                        style={{ textAlign: "left", padding: "8px 12px", borderRadius: 10, border: "1.5px dashed " + DS.border, background: "#fff", cursor: "pointer", fontFamily: "inherit", fontSize: 12, display: "flex", justifyContent: "space-between" }}>
                        <span>{l.description || "Livraison du " + l.date}</span>
                        <strong>{fmtEuro(l.montant)}</strong>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 12 }}>
                {lignes.map((l, idx) => (
                  <div key={idx} style={{ display: "flex", gap: 6, alignItems: "center", background: "#f8fafc", borderRadius: 10, padding: 8 }}>
                    <span style={{ fontSize: 9, fontWeight: 700, color: l.type === "vente" ? "#0369a1" : "#7c3aed", background: l.type === "vente" ? "#e0f2fe" : "#ede9fe", padding: "3px 6px", borderRadius: 6, flexShrink: 0 }}>
                      {l.type === "vente" ? "Vente" : "Prestation"}
                    </span>
                    <input value={l.description} onChange={e => updateLigne(idx, { description: e.target.value })} placeholder="Description"
                      style={{ flex: 1, minWidth: 0, padding: "6px 8px", borderRadius: 8, border: "1px solid " + DS.border, fontSize: 12, fontFamily: "inherit" }} />
                    <input type="number" min="0" step="1" value={l.qte} onChange={e => updateLigne(idx, { qte: e.target.value })}
                      style={{ width: 44, padding: "6px 4px", borderRadius: 8, border: "1px solid " + DS.border, fontSize: 12, fontFamily: "inherit", textAlign: "center" }} />
                    <input type="number" min="0" step="0.01" value={l.prixUnitaire} onChange={e => updateLigne(idx, { prixUnitaire: e.target.value })}
                      style={{ width: 70, padding: "6px 4px", borderRadius: 8, border: "1px solid " + DS.border, fontSize: 12, fontFamily: "inherit", textAlign: "center" }} />
                    <button onClick={() => removeLigne(idx)} style={{ width: 28, height: 28, borderRadius: 8, background: DS.redSoft, border: "none", cursor: "pointer", flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center" }}>{Ico.trash(12, DS.red)}</button>
                  </div>
                ))}
              </div>

              <div style={{ display: "flex", gap: 8, marginBottom: 12, position: "relative" }}>
                <button onClick={() => setShowProduits(v => !v)} className="btn-hover"
                  style={{ flex: 1, padding: "9px", borderRadius: 10, border: "1.5px solid " + DS.border, background: "#fff", cursor: "pointer", fontFamily: "inherit", fontSize: 12, fontWeight: 700, color: DS.blue }}>
                  + Produit (vente)
                </button>
                <button onClick={addLignePrestation} className="btn-hover"
                  style={{ flex: 1, padding: "9px", borderRadius: 10, border: "1.5px solid " + DS.border, background: "#fff", cursor: "pointer", fontFamily: "inherit", fontSize: 12, fontWeight: 700, color: "#7c3aed" }}>
                  + Prestation
                </button>
                {showProduits && (
                  <div style={{ position: "absolute", top: "100%", left: 0, right: 0, marginTop: 4, background: "#fff", border: "1px solid " + DS.border, borderRadius: 10, maxHeight: 220, overflowY: "auto", zIndex: 10, boxShadow: "0 8px 24px rgba(0,0,0,0.12)" }}>
                    {Object.keys(stock || {}).map(nom => (
                      <button key={nom} onClick={() => addLigneProduit(nom)} className="btn-hover"
                        style={{ width: "100%", textAlign: "left", padding: "9px 12px", border: "none", borderBottom: "1px solid #f1f5f9", background: "#fff", cursor: "pointer", fontFamily: "inherit", fontSize: 12, display: "flex", justifyContent: "space-between" }}>
                        <span>{nom}</span><span style={{ color: DS.mid }}>{fmtEuro(stockMeta?.[nom]?.prix || 0)}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "10px 0", borderTop: "1px solid " + DS.border, marginBottom: 12 }}>
                <span style={{ fontSize: 13, fontWeight: 700, color: DS.mid }}>Total</span>
                <span style={{ fontSize: 20, fontWeight: 900, color: DS.dark }}>{fmtEuro(total)}</span>
              </div>
            </>
          )}

          <div style={{ display: "flex", gap: 8 }}>
            <button onClick={resetForm} style={{ flex: 1, padding: "11px", borderRadius: 10, border: "1.5px solid " + DS.border, background: "#fff", cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 700, color: DS.mid }}>Annuler</button>
            <button onClick={handleCreer} style={{ flex: 2, padding: "11px", borderRadius: 10, border: "none", background: DS.blue, cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 700, color: "#fff" }}>Créer la facture</button>
          </div>
        </Card>
      )}

      {list.length === 0
        ? <div style={{ textAlign: "center", padding: 48, color: "#94a3b8", fontSize: 14 }}>
            <div style={{ fontSize: 48, marginBottom: 12 }}>🧾</div>
            Aucune facture pour le moment
          </div>
        : <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {list.map(f => {
              const cli = clients.find(c => c.id === f.clientId);
              const s = STATUT_FACTURE[f.statut] || STATUT_FACTURE.brouillon;
              return (
                <Card key={f.id}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 8 }}>
                    <div>
                      <div style={{ fontWeight: 800, fontSize: 14, color: DS.dark }}>{f.numero}</div>
                      <div style={{ fontSize: 12, color: DS.mid, marginTop: 2 }}>{cli?.nom || "Client inconnu"} · {f.date ? new Date(f.date).toLocaleDateString("fr") : ""}</div>
                    </div>
                    <span style={{ fontSize: 10, fontWeight: 700, color: s.color, background: s.bg, padding: "4px 10px", borderRadius: 20 }}>{s.label}</span>
                  </div>
                  <div style={{ fontSize: 18, fontWeight: 900, color: DS.dark, marginBottom: 10 }}>{fmtEuro(f.total)}</div>
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                    <button onClick={() => cli && telechargerFacturePDF(cli, f)} className="btn-hover"
                      style={{ padding: "7px 12px", borderRadius: 10, background: DS.light, border: "none", cursor: "pointer", fontSize: 12, color: DS.mid, fontFamily: "inherit", fontWeight: 700 }}>
                      📄 PDF
                    </button>
                    {f.statut === "brouillon" && (
                      <button onClick={() => onUpdateStatut(f.id, "envoyee")} className="btn-hover"
                        style={{ padding: "7px 12px", borderRadius: 10, background: "#e0f2fe", border: "none", cursor: "pointer", fontSize: 12, color: "#0369a1", fontFamily: "inherit", fontWeight: 700 }}>
                        Marquer envoyée
                      </button>
                    )}
                    {(f.statut === "brouillon" || f.statut === "envoyee") && (
                      <button onClick={() => onUpdateStatut(f.id, "payee")} className="btn-hover"
                        style={{ padding: "7px 12px", borderRadius: 10, background: "#f0fdf4", border: "none", cursor: "pointer", fontSize: 12, color: "#059669", fontFamily: "inherit", fontWeight: 700 }}>
                        Marquer payée
                      </button>
                    )}
                    {f.statut !== "annulee" && f.statut !== "payee" && (
                      <button onClick={() => showConfirm("Annuler cette facture ? Son numéro restera réservé (obligation légale), elle sera juste marquée annulée.", () => onUpdateStatut(f.id, "annulee"))} className="btn-hover"
                        style={{ padding: "7px 12px", borderRadius: 10, background: DS.redSoft, border: "none", cursor: "pointer", fontSize: 12, color: DS.red, fontFamily: "inherit", fontWeight: 700 }}>
                        Annuler
                      </button>
                    )}
                  </div>
                </Card>
              );
            })}
          </div>
      }
    </div>
  );
}
