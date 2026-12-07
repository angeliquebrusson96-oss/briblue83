// @ts-nocheck
import React, { useState } from "react";
import { DS, Ico, RAPPORT_STATUS, SAISONS_META, STATUT_LIV, MOIS, MOIS_L, AC } from "../utils/constants";
import {
  alerteClient, totalAnnuel, isEntretienType, isControleType, daysUntil,
  getMoisVal, getPlanningMois, getSaison, calcMensualites, getNMoisContrat, getPH, getCL, getTemp,
  getResumePassage, getRapportStatus, generateCarnetCode, exportRdvToICS,
  TODAY, MOIS_NOW, YEAR_NOW,
  calculerPassagesPrevusContrat, isPassageDansContrat, isPassageEffectue
} from "../utils/helpers";
import { useIsMobile, Modal, RapportStatusPicker, Avatar, PhotoImg } from "./ui";
import { showConfirm, toastSuccess } from "../styles";
import { FormLivraison, envoyerEmailLivraison } from "./FormLivraison";
import { VersementsClient, LivraisonsClient } from "../pages/PageGestion";

// Forward-declared imports (defined in FormPassage to avoid circular deps)
// ouvrirRapport, envoyerEmail, ouvrirContrat, envoyerContratSignature
// These are passed in as props or imported lazily. For now import from FormPassage.
import { ouvrirRapport, envoyerEmail, ouvrirContrat, envoyerContratSignature } from "./FormPassage";

// ─── DURÉE CONTRAT ────────────────────────────────────────────────────────────
const DUREES_CONTRAT = [
  { key:"12", label:"Annuel",      sub:"12 mois", mois:12, color:"#7c3aed" },
  { key:"6",  label:"Semestriel",  sub:"6 mois",  mois:6,  color:"#0891b2" },
  { key:"3",  label:"Trimestriel", sub:"3 mois",  mois:3,  color:"#059669" },
  { key:"custom", label:"Autre",   sub:"libre",   mois:null, color:"#64748b" },
];

function computeDateFin(dateDebutStr, nMois) {
  if (!dateDebutStr || !nMois) return "";
  const d = new Date(dateDebutStr);
  const result = new Date(d.getFullYear(), d.getMonth() + nMois, d.getDate());
  // Si le jour déborde (ex : 31 jan + 1 mois → fév), on prend le dernier jour du mois cible
  if (result.getDate() !== d.getDate()) {
    return new Date(d.getFullYear(), d.getMonth() + nMois + 1, 0).toISOString().slice(0, 10);
  }
  return result.toISOString().slice(0, 10);
}

function detectDuree(dateDebutStr, dateFinStr) {
  if (!dateDebutStr || !dateFinStr) return "12"; // annuel par défaut
  const debut = new Date(dateDebutStr), fin = new Date(dateFinStr);
  // Borne exclusive (fin+1 jour) → nombre de mois réels
  const next = new Date(fin.getFullYear(), fin.getMonth(), fin.getDate() + 1);
  const months = (next.getFullYear() - debut.getFullYear()) * 12 + (next.getMonth() - debut.getMonth());
  if (months === 12) return "12";
  if (months === 6)  return "6";
  if (months === 3)  return "3";
  return "custom";
}

// ─── PASSAGE DETAIL MODAL ────────────────────────────────────────────────────
export function PassageDetailModal({ passage, client, onClose }) {
  const isMobile = useIsMobile();
  if (!passage) return null;

  const val = (v, u="") => (v!==""&&v!==null&&v!==undefined) ? `${v}${u?" "+u:""}` : "—";
  const ouiNon = (v) => v===true ? "Oui" : v===false ? "Non" : "—";
  const liste = (arr) => Array.isArray(arr)&&arr.length ? arr.join(", ") : (arr||"—");
  const etoiles = (n) => n>0 ? "★".repeat(n)+"☆".repeat(5-n)+" "+n+"/5" : "—";

  const photos = [
    passage.photoArrivee ? {src:passage.photoArrivee, label:"Arrivée"} : null,
    ...((passage.photos||[]).filter(Boolean).map((src,i)=>({src, label:`Arrivée ${i+2}`}))),
    passage.photoDepart ? {src:passage.photoDepart, label:"Départ"} : null,
    ...((passage.photosDepart||[]).filter(Boolean).map((src,i)=>({src, label:`Départ ${i+2}`}))),
  ].filter(Boolean);

  const rapportStatus = getRapportStatus(passage);
  const rapportMeta = RAPPORT_STATUS[rapportStatus] || RAPPORT_STATUS.cree;
  const isCtrl = isControleType(passage.type);

  const BlockIcon = ({name, size=14, color="currentColor"}) => {
    const s = {width:size,height:size,viewBox:"0 0 24 24",fill:"none",stroke:color,strokeWidth:"2",strokeLinecap:"round",strokeLinejoin:"round"};
    switch(name) {
      case "wrench":    return <svg {...s}><path d="M14.7 6.3a1 1 0 000 1.4l1.6 1.6a1 1 0 001.4 0l3.77-3.77a6 6 0 01-7.94 7.94l-6.91 6.91a2.12 2.12 0 01-3-3l6.91-6.91a6 6 0 017.94-7.94l-3.76 3.76z"/></svg>;
      case "water":     return <svg {...s}><path d="M12 2.69l5.66 5.66a8 8 0 11-11.31 0z"/></svg>;
      case "pool":      return <svg {...s}><rect x="2" y="6" width="20" height="12" rx="2"/><path d="M2 14c2.5 2.5 5 2.5 7.5 0s5-2.5 7.5 0 5 2.5 7.5 0"/></svg>;
      case "flask":     return <svg {...s}><path d="M9 3h6v5l3 9a3 3 0 01-3 3H9a3 3 0 01-3-3l3-9V3z"/><path d="M9 3h6"/><path d="M6.5 15h11"/></svg>;
      case "check":     return <svg {...s}><path d="M22 11.08V12a10 10 0 11-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>;
      case "camera":    return <svg {...s}><path d="M23 19a2 2 0 01-2 2H3a2 2 0 01-2-2V8a2 2 0 012-2h4l2-3h6l2 3h4a2 2 0 012 2z"/><circle cx="12" cy="13" r="4"/></svg>;
      case "pen":       return <svg {...s}><path d="M12 19l7-7 3 3-7 7-3-3z"/><path d="M18 13l-1.5-7.5L2 2l3.5 14.5L13 18z"/><path d="M2 2l7.586 7.586"/><circle cx="11" cy="11" r="2"/></svg>;
      default: return null;
    }
  };
  const Block = ({title, iconName, color=DS.blue, children}) => (
    <div style={{borderRadius:16,overflow:"hidden",border:"1px solid rgba(255,255,255,0.5)",marginBottom:12,background:"rgba(255,255,255,0.45)",backdropFilter:"blur(16px) saturate(180%)",WebkitBackdropFilter:"blur(16px) saturate(180%)"}}>
      <div style={{background:`linear-gradient(135deg, ${color}18, ${color}08)`,borderBottom:"1px solid "+color+"22",padding:"10px 14px",display:"flex",alignItems:"center",gap:8}}>
        <div style={{width:24,height:24,borderRadius:8,background:color+"22",display:"flex",alignItems:"center",justifyContent:"center",color}}>
          <BlockIcon name={iconName} size={13} color={color}/>
        </div>
        <span style={{fontSize:12,fontWeight:800,color,textTransform:"uppercase",letterSpacing:.7}}>{title}</span>
      </div>
      <div style={{padding:"12px 14px"}}>{children}</div>
    </div>
  );

  const Row = ({label, value, color}) => (
    <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",padding:"6px 0",borderBottom:"1px solid "+DS.light,gap:12}}>
      <span style={{fontSize:13,color:DS.mid,fontWeight:500,flexShrink:0}}>{label}</span>
      <span style={{fontSize:13,fontWeight:600,color:color||DS.dark,textAlign:"right",wordBreak:"break-word",whiteSpace:"pre-wrap",lineHeight:1.5}}>{value}</span>
    </div>
  );

  return (
    <Modal title="Aperçu du passage" onClose={onClose} wide>
      {/* Header */}
      <div style={{background:"linear-gradient(135deg,#0e7490,#06b6d4)",borderRadius:DS.radiusSm,padding:"14px 16px",marginBottom:16,display:"flex",alignItems:"center",gap:12}}>
        <div style={{width:44,height:44,borderRadius:12,background:isCtrl?"rgba(6,182,212,0.25)":"rgba(14,165,233,0.25)",display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0}}>
          {isCtrl ? Ico.drop(22,"#67e8f9") : Ico.wrench(22,"#7dd3fc")}
        </div>
        <div style={{flex:1}}>
          <div style={{fontWeight:900,fontSize:16,color:"#fff",letterSpacing:-0.3}}>{client?.nom||passage.clientId}</div>
          <div style={{display:"flex",gap:8,marginTop:5,flexWrap:"wrap"}}>
            <span style={{background:"rgba(255,255,255,0.15)",color:"rgba(255,255,255,0.9)",fontSize:12,fontWeight:600,padding:"2px 10px",borderRadius:20}}>{new Date(passage.date).toLocaleDateString("fr",{weekday:"long",day:"2-digit",month:"long",year:"numeric"})}</span>
            <span style={{background:rapportMeta.bg,color:rapportMeta.color,fontSize:12,fontWeight:700,padding:"2px 10px",borderRadius:20}}>{rapportMeta.label}</span>
          </div>
        </div>
      </div>

      {/* Intervention */}
      <Block title="Intervention" iconName="wrench" color={DS.blue}>
        <Row label="Type" value={passage.type||"—"}/>
        <Row label="Technicien" value={passage.tech||"—"}/>
        {passage.actions&&<Row label="Actions" value={passage.actions}/>}
        {passage.obs&&<Row label="Observations" value={passage.obs} color={DS.orange}/>}
      </Block>

      {/* Analyses */}
      {(passage.chloreLibre||passage.ph||passage.alcalinite||passage.stabilisant||passage.tChlore||passage.tPH||passage.tSel||passage.tPhosphate||passage.tStabilisant) && (
        <Block title="Analyses eau" iconName="water" color={DS.teal}>
          <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(140px,1fr))",gap:0}}>
            {passage.tChlore!==""&&passage.tChlore!==null&&passage.tChlore!==undefined&&<Row label="Chlore (appareil)" value={val(passage.tChlore,"ppm")} color={+passage.tChlore>=0.5&&+passage.tChlore<=3?DS.green:DS.red}/>}
            {passage.tPH!==""&&passage.tPH!==null&&passage.tPH!==undefined&&<Row label="pH (appareil)" value={val(passage.tPH)} color={+passage.tPH>=7.0&&+passage.tPH<=7.6?DS.green:DS.red}/>}
            {passage.tSel!==""&&passage.tSel!==null&&passage.tSel!==undefined&&<Row label="Sel" value={val(passage.tSel,"g/L")}/>}
            {passage.tPhosphate!==""&&passage.tPhosphate!==null&&passage.tPhosphate!==undefined&&<Row label="Phosphate" value={val(passage.tPhosphate,"ppm")}/>}
            {passage.tStabilisant!==""&&passage.tStabilisant!==null&&passage.tStabilisant!==undefined&&<Row label="Stabilisant" value={val(passage.tStabilisant,"ppm")}/>}
            {passage.chloreLibre!==""&&passage.chloreLibre!==null&&passage.chloreLibre!==undefined&&<Row label="Chlore libre" value={val(passage.chloreLibre,"ppm")}/>}
            {passage.ph!==""&&passage.ph!==null&&passage.ph!==undefined&&<Row label="pH bandelette" value={val(passage.ph)}/>}
            {passage.alcalinite!==""&&passage.alcalinite!==null&&passage.alcalinite!==undefined&&<Row label="Alcalinité" value={val(passage.alcalinite,"ppm")}/>}
            {passage.stabilisant!==""&&passage.stabilisant!==null&&passage.stabilisant!==undefined&&<Row label="Stabilisant (band.)" value={val(passage.stabilisant,"ppm")}/>}
          </div>
          {passage.stabilisantHaut&&<div style={{marginTop:8,background:DS.orangeSoft,borderRadius:8,padding:"6px 10px",fontSize:12,fontWeight:700,color:DS.orange}}>⚠️ Stabilisant HAUT signalé</div>}
        </Block>
      )}

      {/* État bassin */}
      {(passage.qualiteEau||(passage.etatFond||[]).length||(passage.etatParois||[]).length) && (
        <Block title="État bassin" iconName="pool" color={DS.green}>
          {passage.qualiteEau&&<Row label="Qualité eau" value={passage.qualiteEau}/>}
          {(passage.etatFond||[]).length>0&&<Row label="Fond" value={liste(passage.etatFond)}/>}
          {(passage.etatParois||[]).length>0&&<Row label="Parois" value={liste(passage.etatParois)}/>}
          {(passage.etatLocal||[]).length>0&&<Row label="Local" value={liste(passage.etatLocal)}/>}
        </Block>
      )}

      {/* Correctifs */}
      {(passage.corrChlore||passage.corrPH||passage.corrSel||passage.corrAlgicide||passage.corrAlcafix||passage.corrAutre) && (
        <Block title="Correctifs apportés" iconName="flask" color={DS.purple}>
          <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(140px,1fr))",gap:0}}>
            {passage.corrChlore&&<Row label="Chlore" value={passage.corrChlore}/>}
            {passage.corrPH&&<Row label="pH" value={passage.corrPH}/>}
            {passage.corrSel&&<Row label="Sel" value={passage.corrSel}/>}
            {passage.corrAlgicide&&<Row label="Algicide" value={passage.corrAlgicide}/>}
            {passage.corrPeroxyde&&<Row label="Peroxyde" value={passage.corrPeroxyde}/>}
            {passage.corrChloreChoc&&<Row label="Chlore choc" value={passage.corrChloreChoc}/>}
            {passage.corrPhosphate&&<Row label="Phosphate" value={passage.corrPhosphate}/>}
            {passage.corrAlcafix&&<Row label="Alcafix" value={passage.corrAlcafix}/>}
            {passage.corrAutre&&<Row label="Autre" value={passage.corrAutre}/>}
          </div>
        </Block>
      )}

      {/* Clôture */}
      <Block title="Clôture" iconName="check" color={DS.orange}>
        <Row label="Devis à faire" value={ouiNon(passage.devis)}/>
        <Row label="Prise d'échantillon" value={ouiNon(passage.priseEchantillon)}/>
        <Row label="Présence client" value={ouiNon(passage.presenceClient)}/>
        <Row label="Ressenti" value={etoiles(passage.ressenti)}/>
        {passage.livraisonProduits&&<Row label="Livraison produits" value={ouiNon(passage.livraisonProduits)}/>}
        {(passage.produitsLivres||[]).length>0&&<Row label="Produits livrés" value={liste(passage.produitsLivres)}/>}
        {passage.commentaires&&<div style={{marginTop:8,padding:"10px 12px",background:DS.light,borderRadius:8,fontSize:13,color:DS.dark,lineHeight:1.6,whiteSpace:"pre-wrap",wordBreak:"break-word"}}>{passage.commentaires}</div>}
      </Block>

      {/* Photos */}
      {photos.length>0&&(
        <Block title={`Photos (${photos.length})`} iconName="camera" color={DS.mid}>
          <div style={{display:"grid",gridTemplateColumns:isMobile?"1fr 1fr":"repeat(3,1fr)",gap:8}}>
            {photos.map((ph,i)=>(
              <div key={i} style={{position:"relative",borderRadius:10,overflow:"hidden",border:"1px solid "+DS.border}}>
                <PhotoImg src={ph.src} alt={ph.label} style={{width:"100%",height:isMobile?90:110,objectFit:"cover",display:"block"}}/>
                <span style={{position:"absolute",bottom:4,left:5,fontSize:9,fontWeight:700,color:"#fff",background:"rgba(0,0,0,0.6)",borderRadius:4,padding:"1px 6px"}}>{ph.label}</span>
              </div>
            ))}
          </div>
        </Block>
      )}

      {/* Signatures */}
      {(passage.signatureTech||passage.signatureClient)&&(
        <Block title="Signatures" iconName="pen" color={DS.mid}>
          <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(140px,1fr))",gap:12}}>
            {passage.signatureTech&&<div><div style={{fontSize:10,fontWeight:700,color:DS.mid,marginBottom:6}}>TECHNICIEN</div><PhotoImg src={passage.signatureTech} style={{width:"100%",maxHeight:60,objectFit:"contain",borderRadius:8,border:"1px solid "+DS.border,background:"#fafafa"}}/></div>}
            {passage.signatureClient&&<div><div style={{fontSize:10,fontWeight:700,color:DS.mid,marginBottom:6}}>CLIENT</div><PhotoImg src={passage.signatureClient} style={{width:"100%",maxHeight:60,objectFit:"contain",borderRadius:8,border:"1px solid "+DS.border,background:"#fafafa"}}/></div>}
          </div>
        </Block>
      )}
    </Modal>
  );
}

// ─── FICHE CLIENT ─────────────────────────────────────────────────────────────
export function FicheClient({ client, passages, livraisons=[], rdvs=[], produitsStock=[], stockMeta={}, contrats={}, versements={}, onToggleVersement, onUpdateContrat, onDeleteContrat, onResetContratSignatures, onUpdateClient, onSaveLivraison, onDeleteLivraison, onUpdateStatutLivraison, onEdit, onDelete, onDeletePassage, onClose, onAddPassage, onEditPassage, onUpdatePassageStatus, onAddRdv, onEditRdv, onDeleteRdv, retardsCarnet={}, onToggleRetardCarnet, onEditLivraison, initialTab }) {
  const [tab, setTab] = useState(initialTab || "gestion");
  const [notesPrivees, setNotesPrivees] = useState(client.notesPrivees||"");
  const [notesSaved, setNotesSaved] = useState(false);
  const saveNotesPrivees = () => {
    if (onUpdateClient) { onUpdateClient({...client, notesPrivees}); setNotesSaved(true); setTimeout(()=>setNotesSaved(false),2000); }
  };
  const [detailPassageFiche, setDetailPassageFiche] = useState(null);
  const [showFormLiv, setShowFormLiv] = useState(false);
  // État d'édition inline du contrat
  const [editContrat, setEditContrat] = useState(false);
  const [editContratData, setEditContratData] = useState(null);
  const openEditContrat = () => {
    const debut = client.dateDebut || "";
    const fin   = client.dateFin   || "";
    const preset = detectDuree(debut, fin);
    // Détecte le nombre de mois si "Autre" (ni 12, 6, ni 3)
    const customMois = (() => {
      if (!debut || !fin) return "";
      const d = new Date(debut), f = new Date(fin);
      const nxt = new Date(f.getFullYear(), f.getMonth(), f.getDate()+1);
      const n = (nxt.getFullYear()-d.getFullYear())*12 + (nxt.getMonth()-d.getMonth());
      return (preset === "custom" && n > 0) ? String(n) : "";
    })();
    setEditContratData({
      formule:         client.formule || "VAC",
      dateDebut:       debut,
      dateFin:         fin,
      dureePreset:     preset,       // "12" | "6" | "3" | "custom"
      dureeCustom:     customMois,   // uniquement si custom
      prixPassageE:    client.prixPassageE || 0,
      prixPassageC:    client.prixPassageC || 0,
      notesTarifaires: client.notesTarifaires || "",
      moisParMois:     JSON.parse(JSON.stringify(client.moisParMois || {})),
    });
    setEditContrat(true);
  };
  const saveEditContrat = () => {
    if (!editContratData || !onUpdateClient) return;
    // eslint-disable-next-line no-unused-vars
    const { dureePreset, dureeCustom, ...dataToSave } = editContratData; // champs UI, ne pas persister
    const tE = Object.values(dataToSave.moisParMois||{}).reduce((s,v)=>s+(v.entretien||0),0);
    const tC = Object.values(dataToSave.moisParMois||{}).reduce((s,v)=>s+(v.controle||0),0);
    const prix = tE*(dataToSave.prixPassageE||0)+tC*(dataToSave.prixPassageC||0);
    onUpdateClient({...client, ...dataToSave, prix});
    setEditContrat(false);
    setEditContratData(null);
  };
  const setECD = (k,v) => setEditContratData(p=>({...p,[k]:v}));
  const setECDMois = (m,type,v) => setEditContratData(p=>({...p,moisParMois:{...p.moisParMois,[m]:{...p.moisParMois[m],[type]:Math.max(0,parseInt(v)||0)}}}));

  // Applique une durée prédéfinie : met à jour dureePreset + recalcule dateFin si dateDebut renseignée
  const applyDureePreset = (key) => {
    const dur = DUREES_CONTRAT.find(d => d.key === key);
    setEditContratData(prev => ({
      ...prev,
      dureePreset: key,
      dateFin: dur?.mois && prev.dateDebut
        ? computeDateFin(prev.dateDebut, dur.mois)
        : prev.dateFin,
    }));
  };

  // Quand dateDebut change : recalcule dateFin si une durée est active
  const changeDebut = (val) => {
    setEditContratData(prev => {
      const dur = DUREES_CONTRAT.find(d => d.key === prev.dureePreset);
      const nCustom = parseInt(prev.dureeCustom, 10);
      const nMois = dur?.mois || (prev.dureePreset === "custom" && nCustom > 0 ? nCustom : null);
      return {
        ...prev,
        dateDebut: val,
        dateFin: nMois && val ? computeDateFin(val, nMois) : prev.dateFin,
      };
    });
  };
  const [editLiv, setEditLiv] = useState(null);
  const [selectedMois, setSelectedMois] = useState(null);
  const [expandedEv, setExpandedEv] = useState(null);
  const isMobile = useIsMobile();
  const al = alerteClient(client, passages);
  const col = AC[al] || AC.ok;
  const rdvClient = rdvs.filter(r=>r.clientId===client.id).sort((a,b)=>a.date.localeCompare(b.date));
  const contractStart = client.dateDebut ? client.dateDebut.slice(0,10) : null;
  const contractEnd = client.dateFin ? client.dateFin.slice(0,10) : null;
  const inContract = (p) => {
    if(contractStart && contractEnd){ const d=String(p.date).slice(0,10); return d>=contractStart && d<=contractEnd; }
    return new Date(p.date).getFullYear()===YEAR_NOW;
  };
  const passC = passages.filter(p=>p.clientId===client.id).sort((a,b)=>new Date(b.date)-new Date(a.date));
  const passContrat = passC.filter(inContract);
  const contratClient = Object.values(contrats).find(c=>c.clientId===client.id) || null;
  const totalE = totalAnnuel(client.moisParMois||client.saisons,"entretien");
  const totalC = totalAnnuel(client.moisParMois||client.saisons,"controle");
  const total = calculerPassagesPrevusContrat(client);
  const passEffectues = passC.filter(p=>isPassageDansContrat(p,client)&&isPassageEffectue(p));
  const effE = passEffectues.filter(p=>isEntretienType(p.type)).length;
  const effC = passEffectues.filter(p=>isControleType(p.type)).length;
  const effRapports = passEffectues.length;
  // Déductions manuelles (boutons +/- du planning) — s'ajoutent aux rapports réels
  const effManuel = Object.values(client.passagesManuel||{}).reduce((s,v)=>s+(Number(v)||0),0);
  const eff = effRapports + effManuel;
  const jours = daysUntil(client.dateFin);
  const rest = Math.max(0,total-eff);
  const moisNow = new Date().getMonth()+1;
  const yearNow = new Date().getFullYear();
  // Passages du mois courant : rapports + déductions manuelles du mois
  const mKeyNow = `${contractStart?contractStart.slice(0,4):yearNow}-${String(moisNow).padStart(2,"0")}`;
  const manuelNow = (client.passagesManuel||{})[mKeyNow]||0;
  const passagesCeMois = passContrat.filter(p=>new Date(p.date).getMonth()+1===moisNow&&new Date(p.date).getFullYear()===yearNow).length + manuelNow;
  const prevuCeMois = (getMoisVal(client.moisParMois||client.saisons||{},moisNow).entretien||0)+(getMoisVal(client.moisParMois||client.saisons||{},moisNow).controle||0);
  const restantsCeMois = Math.max(0, prevuCeMois - passagesCeMois);
  const pct = total>0?Math.round(eff/total*100):0;
  const mensualite = (()=>{const {m11}=calcMensualites(client.prix||0, getNMoisContrat(client));return m11;})();

  const TabIcon = ({name, size=16, color="currentColor"}) => {
    const s = {width:size,height:size,viewBox:"0 0 24 24",fill:"none",stroke:color,strokeWidth:"2",strokeLinecap:"round",strokeLinejoin:"round"};
    switch(name) {
      case "historique": return <svg {...s}><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>;
      case "passages":   return <svg {...s}><path d="M14.7 6.3a1 1 0 000 1.4l1.6 1.6a1 1 0 001.4 0l3.77-3.77a6 6 0 01-7.94 7.94l-6.91 6.91a2.12 2.12 0 01-3-3l6.91-6.91a6 6 0 017.94-7.94l-3.76 3.76z"/></svg>;
      case "saisons":    return <svg {...s}><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>;
      case "infos":      return <svg {...s}><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>;
      case "rdvs":       return <svg {...s}><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/><circle cx="12" cy="15" r="1.5" fill={color}/></svg>;
      case "livraisons": return <svg {...s}><path d="M16 16V7a1 1 0 00-1-1H4a1 1 0 00-1 1v9h13z"/><path d="M16 10h3l3 3v3h-6"/><circle cx="6" cy="19" r="2"/><circle cx="18" cy="19" r="2"/></svg>;
      case "carnet":     return <svg {...s}><path d="M4 4.5A2.5 2.5 0 016.5 2H20v20H6.5A2.5 2.5 0 014 19.5v-15z"/><path d="M8 7h8M8 11h8M8 15h5"/></svg>;
      case "contrat":    return <svg {...s}><path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/><polyline points="10 9 9 9 8 9"/></svg>;
      case "gestion":    return <svg {...s}><circle cx="12" cy="12" r="3"/><path d="M19.07 4.93a10 10 0 010 14.14M4.93 4.93a10 10 0 000 14.14"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2"/></svg>;
      case "paiements":  return <svg {...s}><rect x="1" y="4" width="22" height="16" rx="2"/><line x1="1" y1="10" x2="23" y2="10"/></svg>;
      default: return null;
    }
  };
  const TABS = [
    {id:"gestion",    label:"Général",   color:"#0891b2"},   // vue d'ensemble + actions
    {id:"historique", label:"Historique",color:"#64748b"},   // chronologie complète
    {id:"passages",   label:"Rapports",  color:"#7c3aed"},   // rapports d'intervention
    {id:"infos",      label:"Infos",     color:"#0284c7"},   // coordonnées client
    {id:"contrat",    label:"Contrat",   color:"#059669"},   // contrat + paiements
    {id:"paiements",  label:"Gestion",   color:"#0f766e"},   // mensualités + livraisons dues (vue condensée)
    {id:"saisons",    label:"Planning",  color:"#0891b2"},   // planning mensuel
    {id:"rdvs",       label:"RDV",       color:"#6d28d9"},   // rendez-vous
    {id:"livraisons", label:"Livraisons",color:"#d97706"},   // livraisons produits
    {id:"carnet",     label:"Carnet",    color:"#be185d"},   // carnet numérique client
  ];

  // Dégradé hero si pas de photo
  const heroGrad = (() => {
    const grads = [
      "linear-gradient(160deg,#0c1f3f 0%,#0369a1 60%,#0891b2 100%)",
      "linear-gradient(160deg,#1e1b4b 0%,#4c1d95 60%,#7c3aed 100%)",
      "linear-gradient(160deg,#064e3b 0%,#065f46 60%,#059669 100%)",
      "linear-gradient(160deg,#7f1d1d 0%,#991b1b 60%,#dc2626 100%)",
      "linear-gradient(160deg,#0c4a6e 0%,#075985 60%,#0891b2 100%)",
    ];
    return grads[(client.nom?.charCodeAt(0)||0) % grads.length];
  })();

  return (
    <>
    <Modal title="" onClose={onClose} wide defaultFull>
      <div style={{margin:isMobile?"-18px -20px 0":"-24px -28px 0"}}>

        {/* ══ HERO HEADER ══ */}
        <div style={{position:"relative",height:isMobile?190:210,overflow:"hidden",flexShrink:0}}>

          {/* Fond : dégradé toujours présent + photo par-dessus si disponible.
               Si PhotoImg retourne null (idb: introuvable), le dégradé reste visible. */}
          <div style={{position:"absolute",inset:0,background:heroGrad}}>
            <div style={{position:"absolute",right:-40,top:-40,width:180,height:180,borderRadius:"50%",background:"rgba(255,255,255,0.07)",pointerEvents:"none"}}/>
            <div style={{position:"absolute",left:-20,bottom:-30,width:130,height:130,borderRadius:"50%",background:"rgba(255,255,255,0.05)",pointerEvents:"none"}}/>
          </div>
          {client.photoPiscine && (
            <PhotoImg src={client.photoPiscine} alt="" style={{position:"absolute",inset:0,width:"100%",height:"100%",objectFit:"contain",display:"block",background:"rgba(0,0,0,0.55)"}}/>
          )}

          {/* Dégradé de bas vers le haut (overlay) */}
          <div style={{position:"absolute",inset:0,background:"linear-gradient(0deg, rgba(5,10,25,0.82) 0%, rgba(5,10,25,0.35) 55%, rgba(0,0,0,0.12) 100%)"}}/>

          {/* Bouton fermer */}
          <button onClick={onClose}
            style={{position:"absolute",top:12,right:12,width:34,height:34,borderRadius:17,background:"rgba(0,0,0,0.45)",backdropFilter:"blur(12px)",WebkitBackdropFilter:"blur(12px)",border:"1.5px solid rgba(255,255,255,0.25)",cursor:"pointer",display:"flex",alignItems:"center",justifyContent:"center",zIndex:10,WebkitTapHighlightColor:"transparent",transition:"background .15s"}}>
            <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.5" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
          </button>

          {/* Badge alerte */}
          <div style={{position:"absolute",top:12,left:14}}>
            <span style={{fontSize:10,fontWeight:800,color:col.tx,background:col.bg,padding:"4px 11px",borderRadius:20,border:"1.5px solid "+col.tx+"55",backdropFilter:"blur(10px)",WebkitBackdropFilter:"blur(10px)",boxShadow:"0 2px 8px rgba(0,0,0,0.15)"}}>
              {col.lbl}
            </span>
          </div>

          {/* Contenu bas : civilité + nom + sous-titre + stats */}
          <div style={{position:"absolute",bottom:0,left:0,right:0,padding:"0 18px 14px"}}>

            {/* Civilité + Nom */}
            <div style={{marginBottom:4}}>
              {client.civilite&&(
                <span style={{fontSize:12,fontWeight:700,color:"rgba(255,255,255,0.7)",letterSpacing:.5,display:"block",marginBottom:2,textTransform:"uppercase"}}>
                  {client.civilite === "M." ? "Monsieur" : client.civilite === "Mme" ? "Madame" : "Mademoiselle"}
                </span>
              )}
              <div style={{fontSize:isMobile?22:28,fontWeight:900,color:"#fff",lineHeight:1.1,letterSpacing:-0.5,textShadow:"0 2px 8px rgba(0,0,0,0.5)"}}>
                {client.nom}
              </div>
              <div style={{fontSize:12,color:"rgba(255,255,255,0.65)",marginTop:4,fontWeight:600,display:"flex",gap:8,alignItems:"center",flexWrap:"wrap"}}>
                {client.formule&&<span>{client.formule}</span>}
                {client.bassin&&<><span style={{opacity:.4}}>·</span><span>{client.bassin}</span></>}
                {client.volume&&<><span style={{opacity:.4}}>·</span><span>{client.volume} m³</span></>}
                {client.adresse&&<><span style={{opacity:.4}}>·</span><span style={{overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap",maxWidth:140}}>{client.adresse.split(",")[0]}</span></>}
              </div>
            </div>

            {/* Barre de stats */}
            <div style={{display:"flex",gap:6,marginTop:10,flexWrap:"wrap"}}>
              {total>0&&(
                <div style={{display:"flex",alignItems:"center",gap:4,background:"rgba(255,255,255,0.15)",backdropFilter:"blur(10px)",WebkitBackdropFilter:"blur(10px)",borderRadius:20,padding:"4px 10px",border:"1px solid rgba(255,255,255,0.2)"}}>
                  <svg width={11} height={11} viewBox="0 0 24 24" fill="none" stroke={pct>=100?"#4ade80":"#7dd3fc"} strokeWidth="2.5" strokeLinecap="round"><polyline points="20 6 9 17 4 12"/></svg>
                  <span style={{fontSize:11,fontWeight:800,color:"#fff"}}>{eff}/{total}</span>
                  <span style={{fontSize:10,color:"rgba(255,255,255,0.6)",fontWeight:600}}>passages</span>
                </div>
              )}
              {pct>0&&(
                <div style={{display:"flex",alignItems:"center",gap:4,background:"rgba(255,255,255,0.15)",backdropFilter:"blur(10px)",WebkitBackdropFilter:"blur(10px)",borderRadius:20,padding:"4px 10px",border:"1px solid rgba(255,255,255,0.2)"}}>
                  <span style={{fontSize:11,fontWeight:900,color:pct>=100?"#4ade80":pct>=60?"#7dd3fc":"#fbbf24"}}>{pct}%</span>
                  <span style={{fontSize:10,color:"rgba(255,255,255,0.6)",fontWeight:600}}>réalisé</span>
                </div>
              )}
              {jours!==null&&(
                <div style={{display:"flex",alignItems:"center",gap:4,background:jours<=30?"rgba(251,146,60,0.3)":"rgba(255,255,255,0.15)",backdropFilter:"blur(10px)",WebkitBackdropFilter:"blur(10px)",borderRadius:20,padding:"4px 10px",border:`1px solid ${jours<=30?"rgba(251,146,60,0.5)":"rgba(255,255,255,0.2)"}`}}>
                  <svg width={11} height={11} viewBox="0 0 24 24" fill="none" stroke={jours<=30?"#fb923c":"rgba(255,255,255,0.7)"} strokeWidth="2.5" strokeLinecap="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
                  <span style={{fontSize:11,fontWeight:800,color:jours<=30?"#fb923c":"#fff"}}>{jours>=0?jours+" j":"Expiré"}</span>
                </div>
              )}
              {client.prix>0&&(
                <div style={{display:"flex",alignItems:"center",gap:4,background:"rgba(255,255,255,0.15)",backdropFilter:"blur(10px)",WebkitBackdropFilter:"blur(10px)",borderRadius:20,padding:"4px 10px",border:"1px solid rgba(255,255,255,0.2)"}}>
                  <span style={{fontSize:11,fontWeight:800,color:"#fff"}}>{client.prix}€</span>
                  <span style={{fontSize:10,color:"rgba(255,255,255,0.6)",fontWeight:600}}>/an</span>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* ══ BARRE DES ONGLETS ══ */}
        <div style={{background:"rgba(255,255,255,0.92)",backdropFilter:"blur(20px)",WebkitBackdropFilter:"blur(20px)",borderBottom:"1px solid rgba(0,0,0,0.06)",overflowX:"auto",WebkitOverflowScrolling:"touch",scrollbarWidth:"none",padding:"10px 10px 8px",display:"flex",gap:4}}>
          {TABS.map(({id,label})=>{
            const active=tab===id;
            const TAB_COLORS = {gestion:"#0891b2",historique:"#64748b",passages:"#7c3aed",saisons:"#0891b2",contrat:"#059669",paiements:"#0f766e",infos:"#0284c7",rdvs:"#6d28d9",livraisons:"#d97706",carnet:"#be185d"};
            const tcol = TAB_COLORS[id]||"#64748b";
            return (
              <button key={id} onClick={()=>setTab(id)}
                style={{flexShrink:0,padding:"7px 12px",borderRadius:20,border:"none",cursor:"pointer",fontWeight:active?800:500,fontSize:isMobile?11:12,fontFamily:"inherit",background:active?tcol:"transparent",color:active?"#fff":"#64748b",display:"flex",alignItems:"center",gap:5,WebkitTapHighlightColor:"transparent",transition:"all .18s",whiteSpace:"nowrap",boxShadow:active?`0 3px 12px ${tcol}55`:"none"}}>
                <TabIcon name={id} size={12} color={active?"#fff":"#94a3b8"}/>
                {label}
              </button>
            );
          })}
        </div>
      </div>

      <div style={{paddingTop:16}}>

      {/* ══ GESTION ══ */}
      {tab==="gestion" && (()=>{
        const carnetUrl2=window.location.origin+window.location.pathname+"?carnet="+generateCarnetCode(client.id);
        const hasAlert = al !== "ok";
        const livsEnAttente = (livraisons||[]).filter(l=>l.statut==="aFacturer").length;

        return (
          <div className="fade-in" style={{display:"flex",flexDirection:"column",gap:14}}>

            {/* ── Alerte détaillée ── */}
            {hasAlert && (()=>{
              const mpmPlan = getPlanningMois(client.moisParMois || client.saisons || {});
              const cs = client.dateDebut?.slice(0,10);
              const ce = client.dateFin?.slice(0,10);

              // Mois passés avec passages manquants (pour "orange")
              const moisRetard = [];
              for (let m = 1; m < moisNow; m++) {
                const prevuM = (mpmPlan[m]?.e||0)+(mpmPlan[m]?.c||0);
                if (!prevuM) continue;
                const mStr = `${yearNow}-${String(m).padStart(2,"0")}-01`;
                if (cs && mStr < cs.slice(0,8)+"01") continue;
                if (ce && mStr > ce) continue;
                const faitRapports = passContrat.filter(p => {
                  const d = new Date(p.date);
                  return d.getMonth()+1===m && d.getFullYear()===yearNow;
                }).length;
                // Ajoute les déductions manuelles (+/-) faites sur ce mois passé — sinon
                // le "en retard" ignore les ajustements du planning et ne compte que les rapports.
                const mKey = `${cs?cs.slice(0,4):yearNow}-${String(m).padStart(2,"0")}`;
                const manuelM = (client.passagesManuel||{})[mKey]||0;
                const fait = faitRapports + manuelM;
                if (fait < prevuM) moisRetard.push({ m, manquants: prevuM - fait, fait, prevu: prevuM });
              }
              const totalManquants = moisRetard.reduce((s,r)=>s+r.manquants,0);

              // Passages du mois courant encore à faire (pour "aFaire")
              const prevuE = mpmPlan[moisNow]?.e||0;
              const prevuC = mpmPlan[moisNow]?.c||0;
              const faitE = passContrat.filter(p=>new Date(p.date).getMonth()+1===moisNow && new Date(p.date).getFullYear()===yearNow && isEntretienType(p.type)).length;
              const faitC = passContrat.filter(p=>new Date(p.date).getMonth()+1===moisNow && new Date(p.date).getFullYear()===yearNow && isControleType(p.type)).length;
              const restE = Math.max(0, prevuE-faitE);
              const restC = Math.max(0, prevuC-faitC);

              const joursStr = jours !== null ? (jours===0 ? "Aujourd'hui !" : jours===1 ? "Demain" : `Dans ${jours} j`) : null;
              const dateFinFmt = client.dateFin ? new Date(client.dateFin).toLocaleDateString("fr",{day:"2-digit",month:"long",year:"numeric"}) : null;

              // Lignes de détail selon le type d'alerte
              const lignes = {
                rouge: [
                  joursStr && { icon:"⏰", txt: `Fin de contrat : ${joursStr}${dateFinFmt?` (${dateFinFmt})`:""}`, strong:true },
                  rest>0 && { icon:"📋", txt: `${rest} passage${rest>1?"s":""} non effectué${rest>1?"s":""} sur ${total} prévus` },
                  restantsCeMois>0 && { icon:"🔧", txt: `${restantsCeMois} à faire ce mois — ne pas oublier avant la fin` },
                ].filter(Boolean),
                jaune: [
                  joursStr && { icon:"📅", txt: `Fin de contrat le ${dateFinFmt||"—"} (${joursStr})` },
                  rest>0 && { icon:"📋", txt: `${rest} passage${rest>1?"s":""} restant${rest>1?"s":""} sur ${total} prévus` },
                  restantsCeMois>0 && { icon:"🔧", txt: `${restantsCeMois} passage${restantsCeMois>1?"s":""} à planifier ce mois` },
                ].filter(Boolean),
                orange: [
                  { icon:"⚠️", txt: `${totalManquants} passage${totalManquants>1?"s":""} en retard sur ${moisRetard.length} mois`, strong:true },
                  ...moisRetard.slice(0,4).map(r=>({ icon:"📆", txt:`${MOIS_L[r.m]} : ${r.fait}/${r.prevu} effectué${r.fait>1?"s":""}` })),
                  moisRetard.length>4 && { icon:"…", txt:`+ ${moisRetard.length-4} autre${moisRetard.length-4>1?"s":""} mois concerné${moisRetard.length-4>1?"s":""}` },
                ].filter(Boolean),
                aFaire: [
                  { icon:"🗓️", txt:`${MOIS_L[moisNow]} : ${restantsCeMois} passage${restantsCeMois>1?"s":""} à effectuer`, strong:true },
                  restE>0 && { icon:"🔧", txt:`${restE} entretien${restE>1?"s":""} (${faitE}/${prevuE} fait${faitE>1?"s":""})` },
                  restC>0 && { icon:"💧", txt:`${restC} contrôle${restC>1?"s":""} (${faitC}/${prevuC} fait${faitC>1?"s":""})` },
                  rest-restantsCeMois>0 && { icon:"📋", txt:`${rest-restantsCeMois} passage${rest-restantsCeMois>1?"s":""} restant${rest-restantsCeMois>1?"s":""} sur le reste du contrat` },
                ].filter(Boolean),
              };
              const rows = lignes[al] || [];

              return (
                <div style={{borderRadius:14,overflow:"hidden",border:`1.5px solid ${col.tx}33`,background:col.bg+"55"}}>
                  {/* En-tête */}
                  <div style={{padding:"11px 14px",background:col.bg,borderBottom:`1px solid ${col.tx}22`,display:"flex",alignItems:"center",gap:10}}>
                    <div style={{width:32,height:32,borderRadius:10,background:"rgba(255,255,255,0.6)",display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0}}>
                      <svg width={15} height={15} viewBox="0 0 24 24" fill="none" stroke={col.tx} strokeWidth="2.4" strokeLinecap="round"><path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
                    </div>
                    <span style={{fontSize:13,fontWeight:800,color:col.tx}}>{col.lbl}</span>
                  </div>
                  {/* Lignes de détail */}
                  <div style={{padding:"10px 14px",display:"flex",flexDirection:"column",gap:6}}>
                    {rows.map((row,i)=>(
                      <div key={i} style={{display:"flex",alignItems:"baseline",gap:8}}>
                        <span style={{fontSize:13,flexShrink:0,lineHeight:1}}>{row.icon}</span>
                        <span style={{fontSize:12,color:col.tx,fontWeight:row.strong?700:500,lineHeight:1.4}}>{row.txt}</span>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })()}

            {/* ── Actions rapides ── */}
            <div>
              <div style={{fontSize:10,fontWeight:800,color:DS.mid,textTransform:"uppercase",letterSpacing:.8,marginBottom:10}}>Actions rapides</div>
              <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:10}}>
                {[
                  {label:"Nouveau passage",emoji:"📋",col:"#0891b2",grad:"linear-gradient(135deg,#0891b2,#06b6d4)",onClick:onAddPassage},
                  {label:"Nouveau RDV",emoji:"📅",col:"#7c3aed",grad:"linear-gradient(135deg,#7c3aed,#a78bfa)",onClick:onAddRdv},
                  {label:"Livraison produits",emoji:"📦",col:"#059669",grad:"linear-gradient(135deg,#059669,#34d399)",onClick:()=>{setEditLiv(null);setShowFormLiv(true);}},
                  {label:"Modifier client",emoji:"✏️",col:"#64748b",grad:"linear-gradient(135deg,#64748b,#94a3b8)",onClick:onEdit},
                ].map(a=>(
                  <button key={a.label} onClick={a.onClick}
                    style={{display:"flex",flexDirection:"column",alignItems:"flex-start",gap:8,padding:"14px 14px",borderRadius:16,border:"none",background:a.grad,cursor:"pointer",fontFamily:"inherit",textAlign:"left",boxShadow:`0 4px 16px ${a.col}33`,WebkitTapHighlightColor:"transparent",minHeight:76,position:"relative",overflow:"hidden"}}>
                    <div style={{position:"absolute",right:-10,bottom:-10,fontSize:36,opacity:.18,lineHeight:1}}>{a.emoji}</div>
                    <div style={{width:34,height:34,borderRadius:10,background:"rgba(255,255,255,0.22)",display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0}}>
                      <span style={{fontSize:18,lineHeight:1}}>{a.emoji}</span>
                    </div>
                    <span style={{fontSize:12,fontWeight:800,color:"#fff",lineHeight:1.3,letterSpacing:.1}}>{a.label}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* ── Notes privées ── */}
            <div style={{background:"rgba(255,255,255,0.6)",borderRadius:16,border:"1px solid #ede9fe",overflow:"hidden",boxShadow:"0 2px 12px rgba(124,58,237,0.07)"}}>
              <div style={{padding:"12px 16px",background:"linear-gradient(135deg,#7c3aed12,#a78bfa18)",borderBottom:"1px solid #ddd6fe44",display:"flex",alignItems:"center",gap:10}}>
                <div style={{width:32,height:32,borderRadius:10,background:"linear-gradient(135deg,#7c3aed,#a78bfa)",display:"flex",alignItems:"center",justifyContent:"center",boxShadow:"0 4px 12px #7c3aed33"}}>
                  <svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round"><path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
                </div>
                <span style={{fontSize:12,fontWeight:800,color:"#4c1d95",textTransform:"uppercase",letterSpacing:.7}}>Notes privées</span>
                <span style={{marginLeft:"auto",fontSize:10,color:"#94a3b8",fontWeight:600,background:"rgba(148,163,184,0.12)",borderRadius:6,padding:"2px 8px"}}>🔒 Privé</span>
              </div>
              <div style={{padding:"12px 14px"}}>
                <textarea
                  value={notesPrivees}
                  onChange={e=>setNotesPrivees(e.target.value)}
                  placeholder="Informations privées, habitudes client, accès propriété, préférences techniques..."
                  style={{width:"100%",padding:"10px 12px",borderRadius:10,border:"1.5px solid #e2e8f0",fontSize:13,minHeight:90,resize:"vertical",boxSizing:"border-box",fontFamily:"inherit",color:"#0f172a",background:"rgba(255,255,255,0.7)",lineHeight:1.5,outline:"none"}}/>
                <button onClick={saveNotesPrivees}
                  style={{marginTop:8,height:36,width:"100%",borderRadius:9,background:notesSaved?"linear-gradient(135deg,#059669,#34d399)":"linear-gradient(135deg,#7c3aed,#8b5cf6)",border:"none",cursor:"pointer",fontWeight:700,fontSize:12,color:"#fff",fontFamily:"inherit",display:"flex",alignItems:"center",justifyContent:"center",gap:6,transition:"background .3s",WebkitTapHighlightColor:"transparent"}}>
                  {notesSaved
                    ? <><svg width={13} height={13} viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"/></svg> Sauvegardé !</>
                    : <><svg width={13} height={13} viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round"><path d="M19 21H5a2 2 0 01-2-2V5a2 2 0 012-2h11l5 5v11a2 2 0 01-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/></svg> Sauvegarder</>
                  }
                </button>
              </div>
            </div>

            {/* ── Carnet numérique ── */}
            <div style={{background:"linear-gradient(135deg,#0c1f3f,#0e3460)",borderRadius:16,padding:"16px 18px",display:"flex",alignItems:"center",gap:14,boxShadow:"0 6px 24px rgba(8,145,178,0.28)",border:"1px solid rgba(56,189,248,0.15)"}}>
              <div style={{width:48,height:48,borderRadius:14,background:"rgba(8,145,178,0.28)",border:"1px solid rgba(56,189,248,0.35)",display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0,boxShadow:"0 4px 14px rgba(56,189,248,0.2)"}}>
                <TabIcon name="carnet" size={22} color="#38bdf8"/>
              </div>
              <div style={{flex:1,minWidth:0}}>
                <div style={{fontSize:14,fontWeight:900,color:"#fff",marginBottom:3,letterSpacing:-.2}}>Carnet client</div>
                <div style={{fontSize:11,color:"rgba(255,255,255,0.45)",fontWeight:500}}>Lien partageable pour le client</div>
              </div>
              <button onClick={()=>window.open(carnetUrl2,"_blank")}
                style={{padding:"10px 16px",borderRadius:12,background:"linear-gradient(135deg,rgba(56,189,248,0.25),rgba(56,189,248,0.15))",border:"1px solid rgba(56,189,248,0.4)",cursor:"pointer",fontWeight:800,fontSize:12,color:"#7dd3fc",fontFamily:"inherit",WebkitTapHighlightColor:"transparent",flexShrink:0,whiteSpace:"nowrap"}}>
                Ouvrir →
              </button>
            </div>

            {/* ── Zone danger ── */}
            <div style={{background:"linear-gradient(135deg,#fff5f5,#fef2f2)",borderRadius:16,border:"1.5px solid #fecaca",padding:"14px 16px"}}>
              <div style={{fontSize:10,fontWeight:800,color:"#b91c1c",textTransform:"uppercase",letterSpacing:.7,marginBottom:10,display:"flex",alignItems:"center",gap:6}}>
                <span style={{fontSize:14}}>⚠️</span> Zone danger
              </div>
              <button onClick={onDelete}
                style={{width:"100%",height:46,borderRadius:12,background:"#fef2f2",border:"2px solid #fca5a5",cursor:"pointer",fontWeight:800,fontSize:13,color:"#dc2626",fontFamily:"inherit",display:"flex",alignItems:"center",justifyContent:"center",gap:8,WebkitTapHighlightColor:"transparent",transition:"all .2s"}}>
                {Ico.trash(15,"#dc2626")} Supprimer ce client définitivement
              </button>
            </div>

          </div>
        );
      })()}

      {/* -- HISTORIQUE -- */}
      {tab==="historique" && (()=>{
        const passClient2 = passages.filter(p=>p.clientId===client.id);
        const livClient   = (livraisons||[]).filter(l=>l.clientId===client.id);
        const rdvClient2  = (rdvs||[]).filter(r=>r.clientId===client.id);

        const TYPE_CFG = {
          passage_e: { icon:"🔧", color:"#0891b2", bg:"#eff6ff" },
          passage_c: { icon:"💧", color:"#0e7490", bg:"#ecfdf5" },
          livraison: { icon:"📦", color:"#f59e0b", bg:"#fffbeb" },
          rdv:       { icon:"📅", color:"#818cf8", bg:"#f5f3ff" },
          contrat:   { icon:"📄", color:"#0891b2", bg:"#e0f2fe" },
        };

        const events = [
          ...(client.dateDebut?[{
            id:"contrat", date:client.dateDebut, kind:"contrat",
            title:"Début de contrat", sub:client.formule+(client.prix?" · "+client.prix+"€/an":""),
            badge:"Contrat", badgeColor:"#0891b2",
          }]:[]),
          ...passClient2.map(p=>({
            id:p.id, date:p.date, kind:isControleType(p.type)?"passage_c":"passage_e",
            title:p.type||"Passage",
            sub:p.tech?"par "+p.tech:"",
            badge:p.ok?"Effectué":"En cours",
            badgeColor:p.ok?"#059669":"#f59e0b",
            ph:getPH(p), chlore:getCL(p),
            photo:p.photoArrivee||p.photoDepart||(p.photos||[])[0]||"",
            resume:getResumePassage(p),
            _p:p,
          })),
          ...livClient.map(l=>({
            id:l.id, date:l.date, kind:"livraison",
            title:"Livraison produits",
            sub:(l.produits||[]).slice(0,3).join(", ")+(l.produits?.length>3?" +"+(l.produits.length-3):""),
            // ⚠️ Deux vocabulaires coexistent sur le statut d'une livraison :
            // FormLivraison.jsx écrit paye/facture/aFacturer, alors que le
            // toggle "marquer payé" de PageGestion.jsx écrit payee/livree.
            badge:["paye","payee"].includes(l.statut)?"Payé":l.statut==="facture"?"Facturé":"À facturer",
            badgeColor:["paye","payee"].includes(l.statut)?"#059669":"#f59e0b",
            montant:l.montant, _l:l,
          })),
          ...rdvClient2.map(r=>({
            id:r.id, date:r.date, kind:"rdv",
            title:r.type||"RDV",
            sub:[r.heure,r.duree?r.duree+" min":null].filter(Boolean).join(" · "),
            badge:r.date>=TODAY?"À venir":"Passé",
            badgeColor:r.date>=TODAY?"#818cf8":"#94a3b8",
            _r:r,
          })),
        ].sort((a,b)=>b.date.localeCompare(a.date));

        if(!events.length) return <div className="fade-in" style={{textAlign:"center",padding:"48px 0",color:"#94a3b8",fontSize:14}}>Aucun historique</div>;

        const grouped={};
        events.forEach(ev=>{ const d=new Date(ev.date); const k=`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}`; if(!grouped[k]) grouped[k]=[]; grouped[k].push(ev); });

        return (
          <div className="fade-in">
            <div style={{display:"grid",gridTemplateColumns:"repeat(3,1fr)",gap:8,marginBottom:16}}>
              {[
                {label:"Passages",val:passClient2.length,color:"#0891b2",bg:"#eff6ff"},
                {label:"Livraisons",val:livClient.length,color:"#f59e0b",bg:"#fffbeb"},
                {label:"RDV",val:rdvClient2.length,color:"#818cf8",bg:"#f5f3ff"},
              ].map(s=>(
                <div key={s.label} style={{background:s.bg,borderRadius:12,padding:"10px 8px",textAlign:"center",border:"1px solid "+s.color+"22"}}>
                  <div style={{fontSize:22,fontWeight:900,color:s.color,lineHeight:1}}>{s.val}</div>
                  <div style={{fontSize:10,color:s.color,fontWeight:700,marginTop:3,textTransform:"uppercase",letterSpacing:.4}}>{s.label}</div>
                </div>
              ))}
            </div>

            {Object.keys(grouped).sort((a,b)=>b.localeCompare(a)).map(key=>{
              const [yr,mo]=key.split("-");
              return (
                <div key={key} style={{marginBottom:20}}>
                  <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",marginBottom:10,paddingBottom:6,borderBottom:"2px solid rgba(6,182,212,0.15)"}}>
                    <span style={{fontSize:13,fontWeight:800,color:"#0f172a",letterSpacing:-0.3}}>{MOIS_L[parseInt(mo)]} {yr}</span>
                    <span style={{fontSize:11,color:"#94a3b8",fontWeight:600,background:"#f8fafc",padding:"2px 8px",borderRadius:20}}>{grouped[key].length} év.</span>
                  </div>

                  <div style={{display:"flex",flexDirection:"column",gap:6}}>
                    {grouped[key].map((ev,i)=>{
                      const cfg = TYPE_CFG[ev.kind]||TYPE_CFG.passage_e;
                      const isExp = expandedEv===ev.id;
                      const d = new Date(ev.date);
                      const phOk = ev.ph>=7&&ev.ph<=7.6;
                      const clOk = ev.chlore>=0.5&&ev.chlore<=3;

                      return (
                        <div key={ev.id||i}
                          style={{background:"rgba(255,255,255,0.6)",borderRadius:14,border:"1px solid "+(isExp?cfg.color+"44":"rgba(255,255,255,0.5)"),overflow:"hidden",transition:"all .2s",boxShadow:isExp?"0 4px 16px "+cfg.color+"18":"0 1px 4px rgba(0,0,0,0.04)"}}>

                          <div onClick={()=>setExpandedEv(isExp?null:ev.id)}
                            style={{display:"flex",alignItems:"center",gap:10,padding:"11px 14px",cursor:"pointer"}}>

                            <div style={{width:38,height:38,borderRadius:11,background:cfg.bg,display:"flex",alignItems:"center",justifyContent:"center",fontSize:17,flexShrink:0,border:"1px solid "+cfg.color+"22"}}>
                              {cfg.icon}
                            </div>

                            <div style={{flex:1,minWidth:0}}>
                              <div style={{fontSize:13,fontWeight:700,color:"#0f172a",marginBottom:2,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{ev.title}</div>
                              <div style={{fontSize:11,color:"#64748b",display:"flex",alignItems:"center",gap:6,flexWrap:"wrap"}}>
                                <span>{d.toLocaleDateString("fr",{day:"2-digit",month:"short"})}</span>
                                {ev.sub&&<><span style={{color:"#cbd5e1"}}>·</span><span style={{overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap",maxWidth:120}}>{ev.sub}</span></>}
                              </div>
                            </div>

                            {(ev.ph||ev.chlore)&&(
                              <div style={{display:"flex",gap:4,flexShrink:0}}>
                                {ev.ph&&<div style={{background:phOk?"#dcfce7":"#fef3c7",borderRadius:6,padding:"2px 6px",textAlign:"center"}}>
                                  <div style={{fontSize:8,fontWeight:700,color:phOk?"#166534":"#92400e"}}>pH</div>
                                  <div style={{fontSize:12,fontWeight:900,color:phOk?"#16a34a":"#d97706",lineHeight:1}}>{ev.ph}</div>
                                </div>}
                                {ev.chlore&&<div style={{background:clOk?"#dcfce7":"#fef3c7",borderRadius:6,padding:"2px 6px",textAlign:"center"}}>
                                  <div style={{fontSize:8,fontWeight:700,color:clOk?"#166534":"#92400e"}}>Cl</div>
                                  <div style={{fontSize:12,fontWeight:900,color:clOk?"#16a34a":"#d97706",lineHeight:1}}>{ev.chlore}</div>
                                </div>}
                              </div>
                            )}

                            <div style={{display:"flex",alignItems:"center",gap:6,flexShrink:0}}>
                              <span style={{fontSize:10,fontWeight:700,color:ev.badgeColor,background:ev.badgeColor+"18",padding:"2px 7px",borderRadius:10,whiteSpace:"nowrap"}}>{ev.badge}</span>
                              <svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="#94a3b8" strokeWidth="2.5" strokeLinecap="round" style={{transition:"transform .2s",transform:isExp?"rotate(90deg)":"rotate(0deg)"}}><polyline points="9 18 15 12 9 6"/></svg>
                            </div>
                          </div>

                          {isExp&&(
                            <div style={{borderTop:"1px solid "+cfg.color+"22",padding:"12px 14px",background:cfg.bg+"44"}}>
                              {ev.photo&&(
                                <div style={{marginBottom:10}}>
                                  <PhotoImg src={ev.photo} alt="" style={{width:"100%",maxHeight:120,objectFit:"cover",borderRadius:10,border:"1px solid "+DS.border}}/>
                                </div>
                              )}
                              {ev.resume&&(
                                <div style={{fontSize:13,color:"#334155",lineHeight:1.6,marginBottom:10,padding:"8px 10px",background:"rgba(255,255,255,0.6)",borderRadius:8}}>{ev.resume}</div>
                              )}
                              {ev.montant&&(
                                <div style={{fontSize:15,fontWeight:900,color:cfg.color,marginBottom:10}}>{Number(ev.montant).toLocaleString("fr")} €</div>
                              )}
                              <div style={{display:"flex",gap:6,flexWrap:"wrap"}}>
                                {ev._p&&<>
                                  <button onClick={e=>{e.stopPropagation();setDetailPassageFiche(ev._p);}} style={{flex:1,padding:"7px 10px",borderRadius:8,background:"rgba(255,255,255,0.7)",border:"1px solid "+DS.border,cursor:"pointer",fontSize:12,fontWeight:700,color:DS.mid,fontFamily:"inherit",display:"flex",alignItems:"center",justifyContent:"center",gap:4}}>
                                    {Ico.search(11,DS.mid)} Aperçu
                                  </button>
                                  <button onClick={e=>{e.stopPropagation();ouvrirRapport(ev._p,client);}} style={{flex:1,padding:"7px 10px",borderRadius:8,background:DS.blueSoft,border:"none",cursor:"pointer",fontSize:12,fontWeight:700,color:DS.blue,fontFamily:"inherit",display:"flex",alignItems:"center",justifyContent:"center",gap:4}}>
                                    {Ico.pdf(11,DS.blue)} PDF
                                  </button>
                                  {client.email&&<button onClick={e=>{e.stopPropagation();showConfirm(`Envoyer le rapport par email à ${client.email} ?`,()=>envoyerEmail(ev._p,client,onUpdatePassageStatus));}} style={{flex:1,padding:"7px 10px",borderRadius:8,background:DS.greenSoft,border:"none",cursor:"pointer",fontSize:12,fontWeight:700,color:DS.green,fontFamily:"inherit",display:"flex",alignItems:"center",justifyContent:"center",gap:4}}>
                                    {Ico.send(11,DS.green)} Email
                                  </button>}
                                  <button onClick={e=>{e.stopPropagation();onEditPassage&&onEditPassage(ev._p);}} style={{padding:"7px 10px",borderRadius:8,background:"rgba(255,255,255,0.7)",border:"1px solid "+DS.border,cursor:"pointer",fontSize:12,fontWeight:700,color:DS.mid,fontFamily:"inherit",display:"flex",alignItems:"center",justifyContent:"center",gap:4}}>
                                    {Ico.edit(11,DS.mid)}
                                  </button>
                                </>}
                                {ev._l&&<>
                                  <button onClick={e=>{e.stopPropagation();setEditLiv(ev._l);setShowFormLiv(true);}} style={{flex:1,padding:"7px 10px",borderRadius:8,background:"rgba(255,255,255,0.7)",border:"1px solid "+DS.border,cursor:"pointer",fontSize:12,fontWeight:700,color:DS.mid,fontFamily:"inherit",display:"flex",alignItems:"center",justifyContent:"center",gap:4}}>
                                    {Ico.edit(11,DS.mid)} Modifier
                                  </button>
                                  {client.email&&<button onClick={e=>{e.stopPropagation();showConfirm(`Envoyer le bon de livraison par email à ${client.email} ?`,()=>envoyerEmailLivraison(ev._l,client));}} style={{flex:1,padding:"7px 10px",borderRadius:8,background:DS.greenSoft,border:"none",cursor:"pointer",fontSize:12,fontWeight:700,color:DS.green,fontFamily:"inherit",display:"flex",alignItems:"center",justifyContent:"center",gap:4}}>
                                    {Ico.send(11,DS.green)} Email
                                  </button>}
                                </>}
                                {ev._r&&<>
                                  <button onClick={e=>{e.stopPropagation();onEditRdv&&onEditRdv(ev._r);}} style={{flex:1,padding:"7px 10px",borderRadius:8,background:"rgba(255,255,255,0.7)",border:"1px solid "+DS.border,cursor:"pointer",fontSize:12,fontWeight:700,color:DS.mid,fontFamily:"inherit",display:"flex",alignItems:"center",justifyContent:"center",gap:4}}>
                                    {Ico.edit(11,DS.mid)} Modifier
                                  </button>
                                  <button onClick={e=>{e.stopPropagation();exportRdvToICS(ev._r,client);}} style={{flex:1,padding:"7px 10px",borderRadius:8,background:DS.purpleSoft,border:"none",cursor:"pointer",fontSize:12,fontWeight:700,color:DS.purple,fontFamily:"inherit",display:"flex",alignItems:"center",justifyContent:"center",gap:4}}>
                                    {Ico.download(11,DS.purple)} Calendrier
                                  </button>
                                </>}
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        );
      })()}

      {/* -- PASSAGES / RAPPORTS -- */}
      {tab==="passages" && (
        <div className="fade-in">
          <div style={{display:"flex",gap:8,marginBottom:14}}>
            <button onClick={onAddPassage} style={{flex:1,height:44,borderRadius:12,background:"linear-gradient(135deg,#0284c7,#0891b2)",border:"none",cursor:"pointer",fontWeight:700,fontSize:13,color:"#fff",fontFamily:"inherit",display:"flex",alignItems:"center",justifyContent:"center",gap:6,boxShadow:"0 2px 8px rgba(8,145,178,0.35)",WebkitTapHighlightColor:"transparent"}}>
              {Ico.plus(13,"#fff")} Nouveau passage
            </button>
            {passC.length>0&&onDeletePassage&&(
              <button onClick={()=>showConfirm(`Supprimer TOUS les ${passC.length} passages ?`,()=>passC.forEach(p=>onDeletePassage(p.id)))}
                style={{height:44,width:44,borderRadius:12,background:DS.redSoft,border:"none",cursor:"pointer",display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0}}>
                {Ico.trash(14,DS.red)}
              </button>
            )}
          </div>
          {passC.length===0
            ? <div style={{textAlign:"center",color:DS.mid,padding:32,fontSize:14}}>Aucun passage enregistré</div>
            : passC.map(p=>{
              const phOk=p.ph>=7.0&&p.ph<=7.6;
              const clOk=p.chlore>=0.5&&p.chlore<=3.0;
              const isCtrl=isControleType(p.type);
              const rapportStatus=getRapportStatus(p);
              const rapportMeta=RAPPORT_STATUS[rapportStatus] || RAPPORT_STATUS.cree;
              return (
                <div key={p.id} style={{background:"rgba(255,255,255,0.55)",borderRadius:14,border:"1px solid #f1f5f9",marginBottom:8,overflow:"hidden",boxShadow:"0 1px 4px rgba(0,0,0,0.04)"}}>
                  <div style={{display:"flex",alignItems:"center",gap:10,padding:"12px 14px 8px"}}>
                    <div style={{width:36,height:36,borderRadius:10,background:isCtrl?"#ecfdf5":"#eff6ff",display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0,fontSize:16}}>
                      {isCtrl?"💧":"🔧"}
                    </div>
                    <div style={{flex:1,minWidth:0}}>
                      <div style={{fontSize:13,fontWeight:800,color:"#0f172a"}}>{p.type||"Entretien"}</div>
                      <div style={{fontSize:11,color:"#64748b",marginTop:1}}>
                        {new Date(p.date).toLocaleDateString("fr",{weekday:"short",day:"2-digit",month:"short",year:"numeric"})}
                        {p.tech&&<span style={{marginLeft:6,color:"#94a3b8"}}>· {p.tech}</span>}
                      </div>
                    </div>
                    <div style={{display:"flex",gap:5,flexShrink:0}}>
                      {p.ph&&<div style={{background:phOk?"#dcfce7":"#fef2f2",borderRadius:6,padding:"3px 7px",textAlign:"center"}}>
                        <div style={{fontSize:8,color:phOk?"#166534":"#b91c1c",fontWeight:700}}>pH</div>
                        <div style={{fontSize:13,fontWeight:900,color:phOk?"#166534":"#b91c1c",lineHeight:1}}>{p.ph}</div>
                      </div>}
                      {p.chlore&&<div style={{background:clOk?"#dcfce7":"#fef2f2",borderRadius:6,padding:"3px 7px",textAlign:"center"}}>
                        <div style={{fontSize:8,color:clOk?"#166534":"#b91c1c",fontWeight:700}}>Cl</div>
                        <div style={{fontSize:13,fontWeight:900,color:clOk?"#166534":"#b91c1c",lineHeight:1}}>{p.chlore}</div>
                      </div>}
                    </div>
                  </div>

                  {(p.photoArrivee||p.photoDepart)&&(
                    <div style={{display:"flex",gap:4,padding:"0 14px 8px"}}>
                      {p.photoArrivee&&<div style={{flex:1,position:"relative"}}><PhotoImg src={p.photoArrivee} alt="" style={{width:"100%",height:52,objectFit:"cover",borderRadius:8}}/><span style={{position:"absolute",bottom:2,left:4,fontSize:8,fontWeight:700,color:"#fff",background:"rgba(0,0,0,0.5)",borderRadius:3,padding:"1px 4px"}}>Arrivée</span></div>}
                      {p.photoDepart&&<div style={{flex:1,position:"relative"}}><PhotoImg src={p.photoDepart} alt="" style={{width:"100%",height:52,objectFit:"cover",borderRadius:8}}/><span style={{position:"absolute",bottom:2,left:4,fontSize:8,fontWeight:700,color:"#fff",background:"rgba(0,0,0,0.5)",borderRadius:3,padding:"1px 4px"}}>Départ</span></div>}
                    </div>
                  )}

                  <div style={{padding:"0 14px 8px"}} onClick={e=>e.stopPropagation()}>
                    <RapportStatusPicker compact value={rapportStatus} onChange={(next)=>onUpdatePassageStatus?.({...p,rapportStatut:next,rapportEnvoyeAt:next==="envoye"?(p.rapportEnvoyeAt||new Date().toISOString()):null})}/>
                  </div>

                  <div style={{display:"flex",borderTop:"1px solid #f8fafc"}}>
                    {[
                      {label:"Aperçu",  ico:Ico.search(12,DS.mid),  bg:"#f8fafc", color:DS.dark,   onClick:()=>setDetailPassageFiche(p)},
                      {label:"Modifier",ico:Ico.edit(12,DS.mid),    bg:"#f8fafc", color:DS.mid,    onClick:()=>onEditPassage&&onEditPassage(p)},
                      {label:"Rapport", ico:Ico.pdf(12,DS.blue),    bg:"#eff6ff", color:DS.blue,   onClick:()=>ouvrirRapport(p,client)},
                      ...(client.email?[{label:"Email",ico:Ico.send(12,DS.green),bg:"#f0fdf4",color:DS.green,onClick:()=>showConfirm(`Envoyer le rapport par email à ${client.email} ?`,()=>envoyerEmail(p,client,onUpdatePassageStatus))}]:[]),
                      ...(onDeletePassage?[{label:"",ico:Ico.trash(12,DS.red),bg:"#fef2f2",color:DS.red,onClick:()=>showConfirm("Supprimer ce passage ?",()=>onDeletePassage(p.id))}]:[]),
                    ].map((btn,i,arr)=>(
                      <button key={i} onClick={e=>{e.stopPropagation();btn.onClick();}}
                        style={{flex:btn.label?"1":null,width:btn.label?null:40,padding:"9px 4px",background:btn.bg,border:"none",borderRight:i<arr.length-1?"1px solid #f1f5f9":"none",cursor:"pointer",display:"flex",alignItems:"center",justifyContent:"center",gap:4,fontSize:11,fontWeight:700,color:btn.color,fontFamily:"inherit",WebkitTapHighlightColor:"transparent",transition:"opacity .1s",minHeight:38}}>
                        {btn.ico}{btn.label}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })
          }
        </div>
      )}

      {/* -- PLANNING (SAISONS) -- */}
      {tab==="saisons" && <div className="fade-in">
        {(()=>{
          const mpmRaw = client.moisParMois || client.saisons || {};
          const mpmPlan = getPlanningMois(mpmRaw);
          const manuelMap = client.passagesManuel || {};
          const label = contractStart && contractEnd
            ? `${new Date(contractStart).toLocaleDateString("fr",{day:"2-digit",month:"short",year:"numeric"})} → ${new Date(contractEnd).toLocaleDateString("fr",{day:"2-digit",month:"short",year:"numeric"})}`
            : "Année en cours";
          return <>
          <div style={{fontSize:11,fontWeight:700,color:DS.mid,textTransform:"uppercase",letterSpacing:.8,marginBottom:10}}>📅 {label}</div>
          <div style={{border:"1px solid "+DS.border,borderRadius:12,overflow:"hidden"}}>
          {[1,2,3,4,5,6,7,8,9,10,11,12].map((m,i)=>{
            const planE=mpmPlan[m].e, planC=mpmPlan[m].c, planT=planE+planC;
            const passM=passC.filter(p=>{
              const d=new Date(p.date), dMois=d.getMonth()+1;
              if(dMois!==m) return false;
              if(contractStart&&contractEnd){ const ds=String(p.date).slice(0,10); return ds>=contractStart&&ds<=contractEnd; }
              return d.getFullYear()===YEAR_NOW;
            });
            const mKey=`${contractStart?contractStart.slice(0,4):YEAR_NOW}-${String(m).padStart(2,"0")}`;
            const doneManuel=manuelMap[mKey]||0;
            // Rapports réels ventilés par type
            const doneE=passM.filter(p=>isEntretienType(p.type)).length;
            const doneC=passM.filter(p=>isControleType(p.type)).length;
            const doneRapports=passM.length;
            const doneT=doneRapports+doneManuel;
            const rest2=Math.max(0,planT-doneT);
            const surplus=Math.max(0,doneT-planT);
            const sc=SAISONS_META[getSaison(m)]||SAISONS_META.ete;
            const cur=m===MOIS_NOW;
            const isPasse=m<MOIS_NOW;
            const isSelMois=selectedMois===m;
            const ok=planT>0&&rest2===0;
            const enRetard=isPasse&&planT>0&&rest2>0;
            return <div key={m}>
              <div onClick={()=>passM.length>0?setSelectedMois(isSelMois?null:m):null}
                style={{display:"flex",alignItems:"center",padding:"9px 12px",borderBottom:(!isSelMois&&i<11)?"1px solid "+DS.border:"none",background:enRetard?"#fff7ed":cur?sc.bg+"88":isSelMois?sc.bg:i%2===0?"#fff":"#fafafa",cursor:passM.length>0?"pointer":"default"}}>

                {/* Indicateur couleur côté gauche */}
                <div style={{width:3,height:22,borderRadius:2,background:enRetard?DS.orange:ok?"#22c55e":cur?sc.color:"#e2e8f0",marginRight:8,flexShrink:0}}/>

                {/* Nom du mois */}
                <div style={{width:32,fontWeight:cur?800:600,fontSize:13,color:enRetard?DS.orange:cur?sc.color:DS.mid}}>{MOIS[m]}</div>

                {/* Compteurs rapports + manuel */}
                <div style={{flex:1,display:"flex",gap:5,alignItems:"center",flexWrap:"wrap"}}>
                  {planT===0
                    ? <span style={{fontSize:12,color:"#d1d5db"}}>—</span>
                    : <>
                        {/* Entretiens */}
                        {planE>0&&<span style={{fontSize:11,fontWeight:700,
                          color:doneE>=planE?"#059669":"#0891b2",
                          background:doneE>=planE?"#f0fdf4":"#eff6ff",
                          padding:"1px 6px",borderRadius:5,whiteSpace:"nowrap"}}>
                          🔧 {doneE}/{planE}
                        </span>}
                        {/* Contrôles */}
                        {planC>0&&<span style={{fontSize:11,fontWeight:700,
                          color:doneC>=planC?"#059669":"#0e7490",
                          background:doneC>=planC?"#f0fdf4":"#ecfdf5",
                          padding:"1px 6px",borderRadius:5,whiteSpace:"nowrap"}}>
                          💧 {doneC}/{planC}
                        </span>}
                        {/* Badge manuel */}
                        {doneManuel>0&&<span style={{fontSize:9,fontWeight:700,color:"#7c3aed",background:"#f5f3ff",padding:"1px 5px",borderRadius:4,border:"1px solid #ddd6fe"}}>+{doneManuel} déduit</span>}
                        {/* Surplus */}
                        {surplus>0&&<span style={{fontSize:9,fontWeight:700,color:DS.blue,background:DS.blueSoft,padding:"1px 5px",borderRadius:4}}>+{surplus} sup.</span>}
                      </>
                  }
                </div>

                {/* Badge statut + boutons +/- */}
                <div style={{display:"flex",alignItems:"center",gap:5,flexShrink:0}}>
                  {planT>0&&(
                    <div style={{fontSize:11,fontWeight:700,
                      color:ok?"#059669":enRetard?DS.orange:rest2>0?DS.blue:"#94a3b8",
                      background:ok?"#f0fdf4":enRetard?DS.orangeSoft:rest2>0?"#eff6ff":"#f8fafc",
                      padding:"2px 8px",borderRadius:6,minWidth:50,textAlign:"center",
                      border:`1px solid ${ok?"#bbf7d0":enRetard?"#fed7aa":rest2>0?"#bae6fd":"#e2e8f0"}`}}>
                      {ok?"✓ Fait":rest2+" rest."}
                    </div>
                  )}
                  {planT>0&&onUpdateClient&&(
                    <div style={{display:"flex",alignItems:"center",gap:2}}>
                      {doneManuel>0&&<button onClick={e=>{e.stopPropagation();const nm={...manuelMap};if(doneManuel<=1)delete nm[mKey];else nm[mKey]=doneManuel-1;onUpdateClient({...client,passagesManuel:nm});}} style={{width:22,height:22,borderRadius:5,border:"1.5px solid #c4b5fd",background:"#f5f3ff",cursor:"pointer",display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0}}>
                        <svg width={9} height={9} viewBox="0 0 24 24" fill="none" stroke="#7c3aed" strokeWidth="3" strokeLinecap="round"><line x1="5" y1="12" x2="19" y2="12"/></svg>
                      </button>}
                      <button onClick={e=>{e.stopPropagation();onUpdateClient({...client,passagesManuel:{...manuelMap,[mKey]:(doneManuel||0)+1}});}} title="Déduire un passage manuellement"
                        style={{width:22,height:22,borderRadius:5,border:"1.5px solid "+(doneManuel>0?"#c4b5fd":DS.border),background:doneManuel>0?"#f5f3ff":"#fff",cursor:"pointer",display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0}}>
                        <svg width={9} height={9} viewBox="0 0 24 24" fill="none" stroke={doneManuel>0?"#7c3aed":DS.mid} strokeWidth="3" strokeLinecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {/* Détail passages du mois */}
              {isSelMois&&passM.length>0&&(
                <div style={{background:"rgba(255,255,255,0.45)",padding:"8px 12px",borderBottom:i<11?"1px solid "+DS.border:"none",display:"flex",flexDirection:"column",gap:6}}>
                  {passM.sort((a,b)=>new Date(b.date)-new Date(a.date)).map(p=>{
                    const phOk=p.ph>=7&&p.ph<=7.6;const clOk=p.chlore>=0.5&&p.chlore<=3;
                    const isCtrlP=isControleType(p.type);
                    return (
                      <div key={p.id} style={{background:"rgba(255,255,255,0.55)",borderRadius:10,padding:"9px 11px",border:"1px solid #f1f5f9"}}>
                        <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:6}}>
                          <div style={{display:"flex",alignItems:"center",gap:6}}>
                            <span style={{fontSize:13}}>{isCtrlP?"💧":"🔧"}</span>
                            <div style={{fontSize:12,fontWeight:700,color:DS.dark}}>{new Date(p.date).toLocaleDateString("fr",{day:"2-digit",month:"long"})} {p.tech&&<span style={{color:DS.mid,fontWeight:500}}>· {p.tech}</span>}</div>
                          </div>
                          <div style={{display:"flex",gap:4}}>
                            {getPH(p)&&<span style={{fontSize:10,fontWeight:700,color:phOk?DS.green:DS.red,background:phOk?DS.greenSoft:DS.redSoft,padding:"1px 5px",borderRadius:4}}>pH {getPH(p)}</span>}
                            {getCL(p)&&<span style={{fontSize:10,fontWeight:700,color:clOk?DS.green:DS.red,background:clOk?DS.greenSoft:DS.redSoft,padding:"1px 5px",borderRadius:4}}>Cl {getCL(p)}</span>}
                          </div>
                        </div>
                        <div style={{display:"flex",gap:4}}>
                          <button onClick={e=>{e.stopPropagation();setDetailPassageFiche(p);}} style={{flex:1,padding:"5px",borderRadius:7,background:"rgba(255,255,255,0.4)",border:"none",cursor:"pointer",fontSize:11,fontWeight:700,color:DS.mid,fontFamily:"inherit",display:"flex",alignItems:"center",justifyContent:"center",gap:3}}>{Ico.search(10,DS.mid)} Aperçu</button>
                          <button onClick={e=>{e.stopPropagation();onEditPassage&&onEditPassage(p);}} style={{flex:1,padding:"5px",borderRadius:7,background:"rgba(255,255,255,0.4)",border:"none",cursor:"pointer",fontSize:11,fontWeight:700,color:DS.mid,fontFamily:"inherit",display:"flex",alignItems:"center",justifyContent:"center",gap:3}}>{Ico.edit(10,DS.mid)} Modifier</button>
                          <button onClick={e=>{e.stopPropagation();ouvrirRapport(p,client);}} style={{flex:1,padding:"5px",borderRadius:7,background:DS.blueSoft,border:"none",cursor:"pointer",fontSize:11,fontWeight:700,color:DS.blue,fontFamily:"inherit",display:"flex",alignItems:"center",justifyContent:"center",gap:3}}>{Ico.pdf(10,DS.blue)} Rapport</button>
                          {onDeletePassage&&<button onClick={e=>{e.stopPropagation();showConfirm("Supprimer ?",()=>onDeletePassage(p.id));}} style={{padding:"5px 7px",borderRadius:7,background:DS.redSoft,border:"none",cursor:"pointer",display:"flex",alignItems:"center",justifyContent:"center"}}>{Ico.trash(10,DS.red)}</button>}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>;
          })}
          </div>

          {/* Synthèse globale */}
          <div style={{marginTop:8,borderRadius:10,overflow:"hidden",border:"1px solid rgba(8,145,178,0.2)"}}>
            <div style={{padding:"10px 14px",background:"linear-gradient(135deg,#0891b2,#0e7490)",display:"flex",justifyContent:"space-between",alignItems:"center"}}>
              <span style={{color:"rgba(255,255,255,0.8)",fontSize:11,fontWeight:600}}>Bilan contrat</span>
              <div style={{display:"flex",gap:10,alignItems:"center"}}>
                <span style={{color:"#fff",fontSize:12,fontWeight:800}}>🔧 {effE+effManuel}/{totalE}</span>
                {totalC>0&&<span style={{color:"rgba(255,255,255,0.9)",fontSize:12,fontWeight:800}}>💧 {effC}/{totalC}</span>}
                <span style={{color:eff>=total?"#4ade80":"#fbbf24",fontSize:13,fontWeight:900}}>{eff}/{total}</span>
              </div>
            </div>
            {effManuel>0&&(
              <div style={{padding:"7px 14px",background:"#f5f3ff",display:"flex",alignItems:"center",gap:6}}>
                <svg width={10} height={10} viewBox="0 0 24 24" fill="none" stroke="#7c3aed" strokeWidth="2.5" strokeLinecap="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
                <span style={{fontSize:11,color:"#4c1d95",fontWeight:600}}>{effRapports} rapport{effRapports>1?"s":""} + {effManuel} déduit{effManuel>1?"s":""} manuellement</span>
              </div>
            )}
          </div>
          </>;
        })()}
      </div>}

      {/* -- INFOS -- */}
      {tab==="infos" && (
        <div className="fade-in">
          {(client.tel||client.email)&&(
            <div style={{display:"flex",gap:8,marginBottom:16}}>
              {client.tel&&<a href={"tel:"+client.tel} style={{flex:1,height:44,borderRadius:12,background:"rgba(219,234,254,0.5)",border:"none",display:"flex",alignItems:"center",justifyContent:"center",gap:6,fontSize:13,fontWeight:700,color:DS.blue,textDecoration:"none",WebkitTapHighlightColor:"transparent"}}>
                {Ico.phone(14,DS.blue)} Appeler
              </a>}
              {client.email&&<a href={"mailto:"+client.email} style={{flex:1,height:44,borderRadius:12,background:"#f0fdf4",border:"none",display:"flex",alignItems:"center",justifyContent:"center",gap:6,fontSize:13,fontWeight:700,color:DS.green,textDecoration:"none",WebkitTapHighlightColor:"transparent"}}>
                {Ico.mail(14,DS.green)} Email
              </a>}
            </div>
          )}
          <div style={{background:"rgba(255,255,255,0.55)",borderRadius:14,border:"1px solid #f1f5f9",overflow:"hidden",marginBottom:16}}>
          {[
            {ico:Ico.phone(15,DS.blue),l:"Téléphone",v:client.tel,href:client.tel?"tel:"+client.tel:null},
            {ico:Ico.mail(15,DS.blue),l:"Email",v:client.email,href:client.email?"mailto:"+client.email:null},
            {ico:Ico.pin(15,DS.blue),l:"Adresse",v:client.adresse},
            {ico:Ico.pool(15,DS.blue),l:"Bassin",v:[client.bassin,client.volume?client.volume+" m³":null].filter(Boolean).join(" — ")},
          ].filter(r=>r.v).map((r,i,arr)=>(
            <div key={r.l} style={{display:"flex",gap:12,padding:"13px 16px",alignItems:"center",borderBottom:i<arr.length-1?"1px solid #f8fafc":"none"}}>
              <div style={{width:34,height:34,borderRadius:9,background:"rgba(224,242,254,0.5)",display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0}}>{r.ico}</div>
              <div style={{flex:1,minWidth:0}}>
                <div style={{fontSize:10,color:"#94a3b8",fontWeight:700,textTransform:"uppercase",letterSpacing:.5,marginBottom:2}}>{r.l}</div>
                {r.href?<a href={r.href} style={{fontSize:13,color:DS.blue,fontWeight:700,textDecoration:"none"}}>{r.v}</a>:<div style={{fontSize:13,color:"#0f172a",fontWeight:600}}>{r.v}</div>}
              </div>
            </div>
          ))}
          </div>

          <div style={{display:"grid",gridTemplateColumns:"1fr auto",gap:8}}>
            <button onClick={onEdit}
              style={{height:44,borderRadius:12,background:"rgba(255,255,255,0.4)",border:"1px solid #e2e8f0",cursor:"pointer",fontWeight:700,fontSize:13,color:DS.dark,fontFamily:"inherit",display:"flex",alignItems:"center",justifyContent:"center",gap:6,WebkitTapHighlightColor:"transparent"}}>
              {Ico.edit(14,DS.dark)} Modifier les infos
            </button>
            <button onClick={onDelete}
              style={{width:44,height:44,borderRadius:12,background:DS.redSoft,border:"none",cursor:"pointer",display:"flex",alignItems:"center",justifyContent:"center",WebkitTapHighlightColor:"transparent"}}>
              {Ico.trash(14,DS.red)}
            </button>
          </div>
        </div>
      )}

      {/* ══ CONTRAT ══ */}
      {tab==="contrat" && (()=>{
        const ct = contratClient;
        const STATUTS = {
          signe_complet:   {label:"✅ Contrat signé par les deux parties", color:"#059669", bg:"#f0fdf4", border:"#86efac"},
          signe_client:    {label:"✍️ Client signé — votre signature requise", color:"#4f46e5", bg:"#eef2ff", border:"#a5b4fc"},
          demande_envoyee: {label:"📧 Contrat envoyé au client", color:"#0891b2", bg:"#e0f2fe", border:"#7dd3fc"},
          cree:            {label:"📄 Contrat créé", color:"#0891b2", bg:"#f0f9ff", border:"#bae6fd"},
          reset:           {label:"🔄 Contrat réinitialisé", color:"#94a3b8", bg:"#f8fafc", border:"#e2e8f0"},
        };
        const statutCfg = STATUTS[ct?.statut] || {label:"📋 Aucun contrat signé", color:"#94a3b8", bg:"#f8fafc", border:"#e2e8f0"};

        // Mensualités — durée réelle du contrat (12, 6, 3 mois ou autre), pas
        // toujours 12 : sinon le montant affiché ici diverge de celui du
        // carnet client / page Gestion / contrat PDF pour tout contrat dont
        // la durée n'est pas un multiple exact de mois pleins.
        const {m1: mensualite1, m11: mensualiteBase} = calcMensualites(client.prix||0, getNMoisContrat(client));
        const fmtEur = (v) => v%1===0?`${v}€`:`${v.toFixed(2).replace(".",",")}€`;
        const today = new Date();
        const debut = client.dateDebut ? new Date(client.dateDebut) : null;
        const fin = client.dateFin ? new Date(client.dateFin) : null;
        const debutY = debut?.getFullYear(), debutM = debut ? debut.getMonth()+1 : null;
        const getMontantMois = (year, month) => (year===debutY && month===debutM) ? mensualite1 : mensualiteBase;

        const mensualites = [];
        if (debut && fin && client.prix) {
          let cur = new Date(debut.getFullYear(), debut.getMonth(), 1);
          const finMois = new Date(fin.getFullYear(), fin.getMonth(), 1);
          const curMois = new Date(today.getFullYear(), today.getMonth(), 1);
          while (cur <= finMois && cur <= curMois) {
            const y = cur.getFullYear(), m = cur.getMonth()+1;
            const key = `${client.id}_${y}_${String(m).padStart(2,"0")}`;
            const isPaid = versements?.[key]===true;
            const isCurrentMonth = y===today.getFullYear()&&m===today.getMonth()+1;
            const isOverdue = !isCurrentMonth && !isPaid;
            const montant = getMontantMois(y, m);
            mensualites.push({key, y, m, isPaid, isCurrentMonth, isOverdue, montant});
            cur = new Date(cur.getFullYear(), cur.getMonth()+1, 1);
          }
        }
        const totalDu = mensualites.filter(m=>!m.isPaid).reduce((s,m)=>s+m.montant,0);
        const overdueCount = mensualites.filter(m=>m.isOverdue).length;
        const MOIS_COURT = ["","Jan","Fév","Mar","Avr","Mai","Jun","Jul","Aoû","Sep","Oct","Nov","Déc"];

        const MOIS_NOM = ["","Jan","Fév","Mar","Avr","Mai","Jun","Jul","Aoû","Sep","Oct","Nov","Déc"];
        const inputStyle = {width:"100%",padding:"9px 12px",borderRadius:10,border:"1.5px solid #e2e8f0",fontSize:13,outline:"none",boxSizing:"border-box",fontFamily:"inherit",color:"#0f172a",background:"#fff",transition:"border .15s"};
        const labelStyle = {fontSize:10,fontWeight:700,color:"#64748b",textTransform:"uppercase",letterSpacing:.5,display:"block",marginBottom:5};

        return (
          <div className="fade-in" style={{display:"flex",flexDirection:"column",gap:14}}>

            {/* Statut + bouton Modifier */}
            <div style={{padding:"14px 16px",borderRadius:14,background:statutCfg.bg,border:"1.5px solid "+statutCfg.border,display:"flex",alignItems:"center",gap:10}}>
              <div style={{flex:1}}>
                <div style={{fontSize:14,fontWeight:800,color:statutCfg.color}}>{statutCfg.label}</div>
                {ct?.signedAt&&<div style={{fontSize:11,color:"#64748b",marginTop:3}}>Signé le {new Date(ct.signedAt).toLocaleDateString("fr",{day:"2-digit",month:"long",year:"numeric"})}</div>}
              </div>
              {onUpdateClient&&!editContrat&&(
                <button onClick={openEditContrat}
                  style={{height:34,padding:"0 14px",borderRadius:10,background:"rgba(255,255,255,0.8)",border:"1.5px solid rgba(0,0,0,0.1)",cursor:"pointer",fontWeight:700,fontSize:12,color:"#374151",fontFamily:"inherit",display:"flex",alignItems:"center",gap:5,flexShrink:0,WebkitTapHighlightColor:"transparent"}}>
                  <svg width={13} height={13} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
                  Modifier
                </button>
              )}
            </div>

            {/* ── FORMULAIRE D'ÉDITION INLINE ── */}
            {editContrat && editContratData && (
              <div style={{background:"#fff",borderRadius:16,border:"2px solid #7c3aed33",overflow:"hidden",boxShadow:"0 4px 20px rgba(124,58,237,0.12)"}}>
                <div style={{padding:"12px 16px",background:"linear-gradient(135deg,#7c3aed,#a78bfa)",display:"flex",alignItems:"center",justifyContent:"space-between"}}>
                  <span style={{fontSize:13,fontWeight:800,color:"#fff",display:"flex",alignItems:"center",gap:7}}>
                    <svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round"><path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
                    Modifier le contrat
                  </span>
                  <button onClick={()=>setEditContrat(false)}
                    style={{background:"rgba(255,255,255,0.2)",border:"none",borderRadius:8,width:28,height:28,cursor:"pointer",display:"flex",alignItems:"center",justifyContent:"center",color:"#fff",WebkitTapHighlightColor:"transparent"}}>
                    <svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                  </button>
                </div>

                <div style={{padding:"16px",display:"flex",flexDirection:"column",gap:14}}>

                  {/* Formule + Durée + Dates */}
                  <div>
                    <div style={{fontSize:11,fontWeight:800,color:"#7c3aed",textTransform:"uppercase",letterSpacing:.6,marginBottom:10}}>📋 Contrat</div>
                    <div style={{display:"grid",gridTemplateColumns:"1fr",gap:10}}>

                      {/* Formule */}
                      <div>
                        <label style={labelStyle}>Formule</label>
                        <select value={editContratData.formule} onChange={e=>setECD("formule",e.target.value)} style={inputStyle}>
                          {["VAC","VAC+","Confort","Confort+","PREMIUM","SAV","Autre"].map(o=><option key={o}>{o}</option>)}
                        </select>
                      </div>

                      {/* ── Durée : menu déroulant ── */}
                      <div>
                        <label style={labelStyle}>Durée du contrat</label>
                        <div style={{display:"flex",gap:8,alignItems:"center"}}>
                          <select
                            value={["12","6","3"].includes(editContratData.dureePreset) ? editContratData.dureePreset : "custom"}
                            onChange={e => applyDureePreset(e.target.value)}
                            style={{...inputStyle, flex:1}}>
                            <option value="12">Annuel — 12 mois</option>
                            <option value="6">Semestriel — 6 mois</option>
                            <option value="3">Trimestriel — 3 mois</option>
                            <option value="custom">Autre…</option>
                          </select>

                          {/* Champ libre affiché uniquement si "Autre" */}
                          {!["12","6","3"].includes(editContratData.dureePreset) && (
                            <div style={{display:"flex",alignItems:"center",gap:6,flexShrink:0}}>
                              <input
                                type="number" min="1" max="60"
                                placeholder="N"
                                value={editContratData.dureeCustom || ""}
                                onChange={e => {
                                  const n = parseInt(e.target.value, 10);
                                  setEditContratData(prev => ({
                                    ...prev,
                                    dureeCustom: e.target.value,
                                    dureePreset: "custom",
                                    dateFin: (n > 0 && prev.dateDebut) ? computeDateFin(prev.dateDebut, n) : prev.dateFin,
                                  }));
                                }}
                                style={{
                                  width:60, padding:"9px 6px",
                                  borderRadius:10, border:"1.5px solid #c4b5fd",
                                  fontSize:14, fontWeight:800, textAlign:"center",
                                  outline:"none", color:"#7c3aed",
                                  background:"#f5f3ff", fontFamily:"inherit",
                                }}
                              />
                              <span style={{fontSize:12,fontWeight:600,color:"#64748b",flexShrink:0}}>mois</span>
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Dates début / fin */}
                      <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:10}}>
                        <div>
                          <label style={labelStyle}>Début</label>
                          <input type="date" value={editContratData.dateDebut}
                            onChange={e => changeDebut(e.target.value)}
                            style={inputStyle}/>
                        </div>
                        <div>
                          <label style={{...labelStyle,display:"flex",alignItems:"center",gap:5}}>
                            Fin
                            {editContratData.dureePreset !== "custom" && editContratData.dateFin && (
                              <span style={{fontSize:9,fontWeight:700,color:"#7c3aed",
                                background:"#ede9fe",borderRadius:20,padding:"1px 6px",
                                border:"1px solid #c4b5fd"}}>auto</span>
                            )}
                          </label>
                          <input type="date" value={editContratData.dateFin}
                            onChange={e => setEditContratData(p => ({
                              ...p, dateFin:e.target.value, dureePreset:"custom", dureeCustom:""
                            }))}
                            style={{
                              ...inputStyle,
                              background: editContratData.dureePreset !== "custom" ? "#f5f3ff" : "#fff",
                              borderColor: editContratData.dureePreset !== "custom" ? "#c4b5fd" : "#e2e8f0",
                            }}/>
                        </div>
                      </div>

                      {/* Récap période + mensualité */}
                      {editContratData.dateDebut && editContratData.dateFin && (() => {
                        const d = new Date(editContratData.dateDebut);
                        const f = new Date(editContratData.dateFin);
                        const nxt = new Date(f.getFullYear(), f.getMonth(), f.getDate()+1);
                        const n = (nxt.getFullYear()-d.getFullYear())*12 + (nxt.getMonth()-d.getMonth());
                        if (n <= 0) return null;
                        const fmt = dt => dt.toLocaleDateString("fr",{day:"2-digit",month:"short",year:"numeric"});
                        const tE = Object.values(editContratData.moisParMois||{}).reduce((s,v)=>s+(v.entretien||0),0);
                        const tC = Object.values(editContratData.moisParMois||{}).reduce((s,v)=>s+(v.controle||0),0);
                        const prix = tE*(editContratData.prixPassageE||0)+tC*(editContratData.prixPassageC||0) || 0;
                        const men = prix > 0 ? (prix / n).toFixed(2).replace(".", ",") : null;
                        return (
                          <div style={{padding:"9px 12px",borderRadius:10,
                            background:"#f5f3ff",border:"1px solid #e9d5ff",
                            fontSize:11,color:"#7c3aed",fontWeight:600}}>
                            <div style={{display:"flex",alignItems:"center",gap:7,marginBottom:men?4:0}}>
                              <svg width={12} height={12} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
                                <rect x="3" y="4" width="18" height="18" rx="2"/>
                                <line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/>
                                <line x1="3" y1="10" x2="21" y2="10"/>
                              </svg>
                              {n} mois · {fmt(d)} → {fmt(f)}
                            </div>
                            {men && (
                              <div style={{fontSize:11,color:"#059669",fontWeight:700,paddingLeft:19}}>
                                📅 Échéancier : {n} × {men}€/mois
                              </div>
                            )}
                          </div>
                        );
                      })()}
                    </div>
                  </div>

                  {/* Tarifs */}
                  <div>
                    <div style={{fontSize:11,fontWeight:800,color:"#7c3aed",textTransform:"uppercase",letterSpacing:.6,marginBottom:10}}>💰 Tarifs</div>
                    <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:10}}>
                      <div>
                        <label style={labelStyle}>Prix entretien (€)</label>
                        <input type="number" value={editContratData.prixPassageE} onChange={e=>setECD("prixPassageE",+e.target.value)} min="0" style={inputStyle}/>
                      </div>
                      <div>
                        <label style={labelStyle}>Prix contrôle (€)</label>
                        <input type="number" value={editContratData.prixPassageC} onChange={e=>setECD("prixPassageC",+e.target.value)} min="0" style={inputStyle}/>
                      </div>
                    </div>
                    {(editContratData.prixPassageE>0||editContratData.prixPassageC>0)&&(()=>{
                      const tE=Object.values(editContratData.moisParMois||{}).reduce((s,v)=>s+(v.entretien||0),0);
                      const tC=Object.values(editContratData.moisParMois||{}).reduce((s,v)=>s+(v.controle||0),0);
                      const p=tE*editContratData.prixPassageE+tC*editContratData.prixPassageC;
                      return p>0?<div style={{marginTop:8,padding:"8px 12px",borderRadius:9,background:"#f0fdf4",border:"1px solid #86efac",fontSize:12,fontWeight:700,color:"#059669"}}>
                        Total annuel calculé : {p}€ ({tE} entretiens × {editContratData.prixPassageE}€ + {tC} contrôles × {editContratData.prixPassageC}€)
                      </div>:null;
                    })()}
                    <div style={{marginTop:10}}>
                      <label style={labelStyle}>Notes tarifaires</label>
                      <textarea value={editContratData.notesTarifaires} onChange={e=>setECD("notesTarifaires",e.target.value)}
                        placeholder="Conditions particulières, remises…"
                        style={{...inputStyle,minHeight:60,resize:"vertical",lineHeight:1.5}}/>
                    </div>
                  </div>

                  {/* Planning mensuel */}
                  <div>
                    <div style={{fontSize:11,fontWeight:800,color:"#7c3aed",textTransform:"uppercase",letterSpacing:.6,marginBottom:10}}>📅 Planning mensuel</div>
                    <div style={{display:"grid",gridTemplateColumns:"repeat(3,1fr)",gap:6}}>
                      {[1,2,3,4,5,6,7,8,9,10,11,12].map(m=>{
                        const mv = editContratData.moisParMois?.[m] || {entretien:0,controle:0};
                        return (
                          <div key={m} style={{background:"#f8fafc",borderRadius:10,padding:"8px",border:"1px solid #e2e8f0"}}>
                            <div style={{fontSize:10,fontWeight:800,color:"#64748b",textTransform:"uppercase",letterSpacing:.4,marginBottom:6,textAlign:"center"}}>{MOIS_NOM[m]}</div>
                            <div style={{display:"flex",flexDirection:"column",gap:4}}>
                              <div style={{display:"flex",alignItems:"center",gap:4}}>
                                <span style={{fontSize:9,color:"#0891b2",fontWeight:700,width:14}}>🔧</span>
                                <input type="number" value={mv.entretien} onChange={e=>setECDMois(m,"entretien",e.target.value)} min="0" max="9"
                                  style={{flex:1,padding:"3px 6px",borderRadius:6,border:"1px solid #e2e8f0",fontSize:12,fontWeight:700,textAlign:"center",outline:"none",color:mv.entretien>0?"#0891b2":"#94a3b8",background:mv.entretien>0?"#e0f2fe":"#fff"}}/>
                              </div>
                              <div style={{display:"flex",alignItems:"center",gap:4}}>
                                <span style={{fontSize:9,color:"#0891b2",fontWeight:700,width:14}}>💧</span>
                                <input type="number" value={mv.controle} onChange={e=>setECDMois(m,"controle",e.target.value)} min="0" max="9"
                                  style={{flex:1,padding:"3px 6px",borderRadius:6,border:"1px solid #e2e8f0",fontSize:12,fontWeight:700,textAlign:"center",outline:"none",color:mv.controle>0?"#059669":"#94a3b8",background:mv.controle>0?"#f0fdf4":"#fff"}}/>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                    <div style={{marginTop:8,padding:"8px 12px",borderRadius:9,background:"#f0f9ff",border:"1px solid #bae6fd",fontSize:11,color:"#0369a1",fontWeight:600}}>
                      Total : {Object.values(editContratData.moisParMois||{}).reduce((s,v)=>s+(v.entretien||0),0)} entretiens 🔧 + {Object.values(editContratData.moisParMois||{}).reduce((s,v)=>s+(v.controle||0),0)} contrôles 💧
                    </div>
                  </div>

                  {/* Boutons */}
                  <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:10,paddingTop:4,borderTop:"1px solid #f1f5f9"}}>
                    <button onClick={()=>setEditContrat(false)}
                      style={{height:44,borderRadius:12,background:"#f1f5f9",border:"1px solid #e2e8f0",cursor:"pointer",fontWeight:700,fontSize:13,color:"#64748b",fontFamily:"inherit",WebkitTapHighlightColor:"transparent"}}>
                      Annuler
                    </button>
                    <button onClick={saveEditContrat}
                      style={{height:44,borderRadius:12,background:"linear-gradient(135deg,#7c3aed,#a78bfa)",border:"none",cursor:"pointer",fontWeight:800,fontSize:13,color:"#fff",fontFamily:"inherit",boxShadow:"0 4px 14px rgba(124,58,237,0.4)",WebkitTapHighlightColor:"transparent"}}>
                      ✓ Enregistrer
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Infos financières */}
            {client.prix > 0 && (
              <div style={{background:"rgba(255,255,255,0.6)",borderRadius:14,border:"1px solid #e0f2fe",overflow:"hidden"}}>
                <div style={{padding:"10px 14px",background:"linear-gradient(135deg,#f0f9ff,#e0f2fe)",borderBottom:"1px solid #bae6fd55"}}>
                  <span style={{fontSize:11,fontWeight:800,color:"#0369a1",textTransform:"uppercase",letterSpacing:.7}}>💰 Informations financières</span>
                </div>
                <div style={{padding:"12px 14px"}}>
                  <div style={{display:"grid",gridTemplateColumns:"repeat(3,1fr)",gap:8,marginBottom:10}}>
                    {[
                      {label:"Prix annuel", val:client.prix+"€"},
                      {label:"Mensualité",  val:mensualiteBase?fmtEur(mensualiteBase):null},
                      {label:"Fin contrat", val:fin?fin.toLocaleDateString("fr",{day:"2-digit",month:"short",year:"2-digit"}):null, alert:jours!==null&&jours<=30},
                    ].filter(x=>x.val).map(({label,val,alert})=>(
                      <div key={label} style={{background:alert?"#fff7ed":"#f8fafc",borderRadius:10,padding:"8px",textAlign:"center",border:`1px solid ${alert?"#fcd34d":"#e2e8f0"}`}}>
                        <div style={{fontSize:9,color:alert?"#b45309":"#94a3b8",fontWeight:700,textTransform:"uppercase",letterSpacing:.4,marginBottom:3}}>{label}</div>
                        <div style={{fontSize:14,fontWeight:800,color:alert?"#d97706":"#0f172a",lineHeight:1}}>{val}</div>
                      </div>
                    ))}
                  </div>
                  {jours!==null&&(
                    <div style={{padding:"8px 12px",borderRadius:9,background:jours<=30?"#fff7ed":"#f0f9ff",border:`1px solid ${jours<=30?"#fcd34d":"#bae6fd"}`,fontSize:12,fontWeight:700,color:jours<=30?"#b45309":"#0369a1",display:"flex",alignItems:"center",gap:6}}>
                      <svg width={13} height={13} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
                      {jours>=0?`${jours} jours restants sur le contrat`:"Contrat expiré"}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Actions contrat */}
            <div style={{display:"flex",flexDirection:"column",gap:8}}>
              <div style={{fontSize:10,fontWeight:800,color:DS.mid,textTransform:"uppercase",letterSpacing:.8}}>Actions</div>
              <button onClick={()=>{ouvrirContrat(client,ct?.signaturePrestataire||"",ct?.signatureClient||"",ct||{});if(!ct?.statut&&onUpdateContrat)onUpdateContrat("CT-"+client.id,{clientId:client.id,statut:"cree"});}}
                style={{height:44,borderRadius:12,background:"linear-gradient(135deg,#0284c7,#0ea5e9)",border:"none",cursor:"pointer",fontWeight:700,fontSize:13,color:"#fff",fontFamily:"inherit",display:"flex",alignItems:"center",justifyContent:"center",gap:7,boxShadow:"0 2px 10px rgba(2,132,199,0.3)",WebkitTapHighlightColor:"transparent"}}>
                {Ico.contract(14,"#fff")} Ouvrir le contrat PDF
              </button>
              {ct?.statut!=="signe_complet"&&(
                <button onClick={()=>envoyerContratSignature(client)}
                  style={{height:44,borderRadius:12,background:"linear-gradient(135deg,#059669,#34d399)",border:"none",cursor:"pointer",fontWeight:700,fontSize:13,color:"#fff",fontFamily:"inherit",display:"flex",alignItems:"center",justifyContent:"center",gap:7,boxShadow:"0 2px 10px rgba(5,150,105,0.3)",WebkitTapHighlightColor:"transparent"}}>
                  {Ico.sign(14,"#fff")} {ct?.statut==="signe_client"?"Renvoyer le contrat":"Envoyer pour signature"}
                </button>
              )}
              {ct?.statut!=="signe_complet"&&(
                <button onClick={()=>{
                    const sigLink = `${window.location.origin}/sign.html?clientId=${client.id}&contractId=CT-${client.id}`;
                    try { navigator.clipboard.writeText(sigLink); toastSuccess("Lien de signature copié ! Utile si l'email n'arrive pas au client."); } catch { /* noop */ }
                  }}
                  style={{height:40,borderRadius:12,background:"#f8fafc",border:"1.5px solid #e2e8f0",cursor:"pointer",fontWeight:700,fontSize:12,color:"#475569",fontFamily:"inherit",display:"flex",alignItems:"center",justifyContent:"center",gap:7,WebkitTapHighlightColor:"transparent"}}>
                  <svg width={13} height={13} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1"/></svg>
                  Copier le lien de signature (si l'email échoue)
                </button>
              )}
              {ct?.statut==="signe_client"&&(
                <a href={`/sign-prestataire.html?clientId=${client.id}&contractId=CT-${client.id}`} target="_blank" rel="noopener"
                  style={{height:44,borderRadius:12,background:"linear-gradient(135deg,#4f46e5,#6366f1)",border:"none",cursor:"pointer",fontWeight:700,fontSize:13,color:"#fff",fontFamily:"inherit",display:"flex",alignItems:"center",justifyContent:"center",gap:7,textDecoration:"none",boxShadow:"0 2px 10px rgba(79,70,229,0.3)"}}>
                  ✍️ Co-signer maintenant
                </a>
              )}
            </div>

            {/* Signatures */}
            {ct&&(ct.signatureClient||ct.signaturePrestataire)&&(
              <div style={{background:"rgba(255,255,255,0.6)",borderRadius:14,border:"1px solid #f1f5f9",overflow:"hidden"}}>
                <div style={{padding:"10px 14px",background:"linear-gradient(135deg,#f8fafc,#f1f5f9)",borderBottom:"1px solid #f1f5f9"}}>
                  <span style={{fontSize:11,fontWeight:800,color:"#475569",textTransform:"uppercase",letterSpacing:.7}}>✍️ Signatures</span>
                </div>
                <div style={{padding:"12px 14px",display:"grid",gridTemplateColumns:ct.signatureClient&&ct.signaturePrestataire?"1fr 1fr":"1fr",gap:10}}>
                  {ct.signatureClient&&(
                    <div style={{background:"#f8fafc",borderRadius:10,border:"1px solid #e2e8f0",padding:"10px",textAlign:"center"}}>
                      <div style={{fontSize:9,fontWeight:700,color:"#64748b",textTransform:"uppercase",letterSpacing:.5,marginBottom:6}}>Signature client</div>
                      <img src={ct.signatureClient} style={{width:"100%",maxHeight:70,objectFit:"contain",borderRadius:6}} alt="signature client"/>
                      <div style={{fontSize:9,color:"#94a3b8",marginTop:4}}>✓ Signé</div>
                    </div>
                  )}
                  {ct.signaturePrestataire&&(
                    <div style={{background:"#f8fafc",borderRadius:10,border:"1px solid #e2e8f0",padding:"10px",textAlign:"center"}}>
                      <div style={{fontSize:9,fontWeight:700,color:"#64748b",textTransform:"uppercase",letterSpacing:.5,marginBottom:6}}>Signature Dorian</div>
                      <img src={ct.signaturePrestataire} style={{width:"100%",maxHeight:70,objectFit:"contain",borderRadius:6}} alt="signature prestataire"/>
                      <div style={{fontSize:9,color:"#94a3b8",marginTop:4}}>✓ Co-signé</div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Mensualités / Paiements */}
            {mensualites.length > 0 && (
              <div style={{background:"rgba(255,255,255,0.6)",borderRadius:14,border:"1px solid #e0f2fe",overflow:"hidden"}}>
                <div style={{padding:"10px 14px",background:"linear-gradient(135deg,#f0f9ff,#e0f2fe)",borderBottom:"1px solid #bae6fd55",display:"flex",alignItems:"center",justifyContent:"space-between"}}>
                  <span style={{fontSize:11,fontWeight:800,color:"#0369a1",textTransform:"uppercase",letterSpacing:.7}}>💳 Suivi des paiements</span>
                  {totalDu>0
                    ?<span style={{fontSize:12,fontWeight:800,color:overdueCount>0?"#dc2626":"#0369a1"}}>{fmtEur(totalDu)} dû</span>
                    :<span style={{fontSize:11,fontWeight:700,color:"#16a34a"}}>✓ À jour</span>
                  }
                </div>
                <div style={{padding:"10px 12px",display:"flex",flexDirection:"column",gap:4}}>
                  {mensualites.map((m)=>(
                    <div key={m.key} style={{
                      display:"flex",alignItems:"center",justifyContent:"space-between",
                      padding:"7px 10px",borderRadius:8,
                      background:m.isPaid?"#f0fdf4":m.isOverdue?"#fef2f2":m.isCurrentMonth?"#fefce8":"#f8fafc",
                      border:`1px solid ${m.isPaid?"#bbf7d0":m.isOverdue?"#fecaca":m.isCurrentMonth?"#fde047":"#e2e8f0"}`
                    }}>
                      <div style={{display:"flex",alignItems:"center",gap:8}}>
                        <span style={{fontSize:11,fontWeight:700,color:"#475569",minWidth:28}}>{MOIS_COURT[m.m]}</span>
                        <span style={{fontSize:10,color:"#94a3b8"}}>{m.y}</span>
                        <span style={{fontSize:10,fontWeight:600,color:m.isPaid?"#15803d":m.isOverdue?"#dc2626":m.isCurrentMonth?"#a16207":"#94a3b8"}}>
                          {m.isPaid?"Payé":m.isOverdue?"Retard":m.isCurrentMonth?"En cours":"À venir"}
                        </span>
                      </div>
                      <div style={{display:"flex",alignItems:"center",gap:8}}>
                        <span style={{fontSize:12,fontWeight:700,color:m.isPaid?"#15803d":m.isOverdue?"#dc2626":"#0f172a"}}>{fmtEur(m.montant)}</span>
                        {onToggleVersement&&(
                          <button onClick={()=>onToggleVersement(m.key,!m.isPaid)}
                            style={{width:24,height:24,borderRadius:6,border:`1.5px solid ${m.isPaid?"#16a34a":"#cbd5e1"}`,cursor:"pointer",background:m.isPaid?"#16a34a":"transparent",display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0,transition:"all .15s"}}>
                            {m.isPaid
                              ?<svg width={11} height={11} viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="3" strokeLinecap="round"><polyline points="20 6 9 17 4 12"/></svg>
                              :<div style={{width:7,height:7,borderRadius:4,border:"2px solid #cbd5e1"}}/>
                            }
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* ── Créer un contrat (si aucun) ── */}
            {!ct && onUpdateContrat && (
              <div style={{background:"linear-gradient(135deg,#f0fdf4,#dcfce7)",borderRadius:14,border:"1.5px dashed #86efac",padding:"20px 18px",textAlign:"center"}}>
                <div style={{fontSize:32,marginBottom:8}}>📋</div>
                <div style={{fontSize:14,fontWeight:800,color:"#15803d",marginBottom:4}}>Aucun contrat</div>
                <div style={{fontSize:12,color:"#64748b",marginBottom:14}}>Créez un contrat et envoyez-le au client pour signature</div>
                <button onClick={()=>{ if(onUpdateContrat) onUpdateContrat("CT-"+client.id,{clientId:client.id,statut:"cree"}); }}
                  style={{height:42,padding:"0 20px",borderRadius:12,background:"linear-gradient(135deg,#059669,#34d399)",border:"none",cursor:"pointer",fontWeight:700,fontSize:13,color:"#fff",fontFamily:"inherit",display:"inline-flex",alignItems:"center",gap:7,boxShadow:"0 3px 12px rgba(5,150,105,0.35)",WebkitTapHighlightColor:"transparent",marginBottom:8}}>
                  <svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.5" strokeLinecap="round"><path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="12" y1="18" x2="12" y2="12"/><line x1="9" y1="15" x2="15" y2="15"/></svg>
                  Créer le contrat
                </button>
                {client.email&&(
                  <div>
                    <button onClick={()=>{ if(onUpdateContrat) onUpdateContrat("CT-"+client.id,{clientId:client.id,statut:"cree"}); envoyerContratSignature(client); }}
                      style={{height:42,padding:"0 20px",borderRadius:12,background:"linear-gradient(135deg,#0891b2,#06b6d4)",border:"none",cursor:"pointer",fontWeight:700,fontSize:13,color:"#fff",fontFamily:"inherit",display:"inline-flex",alignItems:"center",gap:7,boxShadow:"0 3px 12px rgba(8,145,178,0.35)",WebkitTapHighlightColor:"transparent"}}>
                      <svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.5" strokeLinecap="round"><line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg>
                      Créer et envoyer pour signature
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* ── Supprimer le contrat / réinitialiser les signatures ── */}
            {ct && (onDeleteContrat || onResetContratSignatures) && (
              <div style={{borderTop:"1px solid #f1f5f9",paddingTop:14,display:"flex",flexDirection:"column",gap:8}}>
                {onResetContratSignatures && (ct.signatureClient || ct.signaturePrestataire) && (
                  <button onClick={onResetContratSignatures}
                    style={{width:"100%",height:40,borderRadius:11,background:"#fff7ed",border:"1.5px solid #fed7aa",cursor:"pointer",fontWeight:700,fontSize:12,color:"#c2410c",fontFamily:"inherit",display:"flex",alignItems:"center",justifyContent:"center",gap:7,WebkitTapHighlightColor:"transparent"}}>
                    {Ico.refresh ? Ico.refresh(13,"#c2410c") : Ico.trash(13,"#c2410c")} Réinitialiser les signatures uniquement
                  </button>
                )}
                {onDeleteContrat && (
                  <button onClick={onDeleteContrat}
                    style={{width:"100%",height:40,borderRadius:11,background:"#fef2f2",border:"1.5px solid #fecaca",cursor:"pointer",fontWeight:700,fontSize:12,color:"#dc2626",fontFamily:"inherit",display:"flex",alignItems:"center",justifyContent:"center",gap:7,WebkitTapHighlightColor:"transparent"}}>
                    {Ico.trash(13,"#dc2626")} Supprimer le contrat entièrement
                  </button>
                )}
              </div>
            )}

          </div>
        );
      })()}

      {/* -- RDV -- */}
      {tab==="rdvs" && (
        <div className="fade-in">
          <button onClick={onAddRdv} style={{width:"100%",height:44,marginBottom:12,borderRadius:12,background:"linear-gradient(135deg,#6d28d9,#7c3aed)",border:"none",cursor:"pointer",fontWeight:700,fontSize:13,color:"#fff",display:"flex",alignItems:"center",justifyContent:"center",gap:6,fontFamily:"inherit",boxShadow:"0 2px 8px rgba(109,40,217,0.3)",WebkitTapHighlightColor:"transparent"}}>
            {Ico.plus(13,"#fff")} Nouveau RDV
          </button>
          {rdvClient.length===0
            ? <div style={{textAlign:"center",color:DS.mid,padding:32,fontSize:14}}>Aucun rendez-vous</div>
            : rdvClient.map(r=>{
              const d=new Date(r.date);
              const isToday=r.date===TODAY;
              const isPast=r.date<TODAY;
              return (
                <div key={r.id} style={{background:isPast?"#fafafa":"#fff",borderRadius:12,border:"1.5px solid "+(isToday?"#7c3aed":"#f1f5f9"),padding:"12px 14px",marginBottom:8,opacity:isPast?0.65:1,boxShadow:isToday?"0 0 0 3px #ede9fe":undefined}}>
                  <div style={{display:"flex",gap:10,alignItems:"flex-start"}}>
                    <div style={{width:42,textAlign:"center",flexShrink:0,background:isToday?DS.purpleSoft:"#f8fafc",borderRadius:9,padding:"5px 3px"}}>
                      <div style={{fontSize:8,fontWeight:700,color:isToday?DS.purple:DS.mid,textTransform:"uppercase"}}>{d.toLocaleDateString("fr",{weekday:"short"})}</div>
                      <div style={{fontSize:18,fontWeight:900,color:isToday?DS.purple:DS.dark,lineHeight:1}}>{d.getDate()}</div>
                      <div style={{fontSize:8,color:DS.mid}}>{MOIS[d.getMonth()+1]}</div>
                    </div>
                    <div style={{flex:1,minWidth:0}}>
                      <div style={{fontWeight:800,fontSize:13,color:DS.dark}}>{r.type}</div>
                      <div style={{fontSize:12,color:DS.mid,marginTop:2,display:"flex",gap:6}}>
                        {r.heure&&<span style={{fontWeight:600,color:DS.purple}}>{r.heure}</span>}
                        {r.duree&&<span>{r.duree} min</span>}
                      </div>
                      {r.description&&<div style={{fontSize:11,color:DS.mid,marginTop:3}}>{r.description}</div>}
                    </div>
                    {isToday&&<span style={{fontSize:9,fontWeight:800,color:DS.purple,background:DS.purpleSoft,padding:"2px 7px",borderRadius:8}}>Aujourd'hui</span>}
                  </div>
                  <div style={{display:"flex",gap:6,marginTop:10,paddingTop:8,borderTop:"1px solid #f8fafc"}}>
                    <button onClick={()=>onEditRdv&&onEditRdv(r)} style={{flex:1,padding:"7px",borderRadius:8,background:"rgba(255,255,255,0.45)",border:"none",cursor:"pointer",display:"flex",alignItems:"center",justifyContent:"center",gap:4,fontSize:11,fontWeight:700,color:DS.mid,fontFamily:"inherit",WebkitTapHighlightColor:"transparent"}}>{Ico.edit(11,DS.mid)} Modifier</button>
                    <button onClick={()=>exportRdvToICS(r,client)} style={{flex:1,padding:"7px",borderRadius:8,background:DS.purpleSoft,border:"none",cursor:"pointer",display:"flex",alignItems:"center",justifyContent:"center",gap:4,fontSize:11,fontWeight:700,color:DS.purple,fontFamily:"inherit",WebkitTapHighlightColor:"transparent"}}>{Ico.download(11,DS.purple)} Calendrier</button>
                    <button onClick={()=>showConfirm("Supprimer ce RDV ?",()=>onDeleteRdv&&onDeleteRdv(r.id))} style={{width:34,borderRadius:8,background:DS.redSoft,border:"none",cursor:"pointer",display:"flex",alignItems:"center",justifyContent:"center",WebkitTapHighlightColor:"transparent"}}>{Ico.trash(11,DS.red)}</button>
                  </div>
                </div>
              );
            })
          }
        </div>
      )}

      {/* -- GESTION (vue condensée mensualités + livraisons dues, même composants que la page Gestion) -- */}
      {tab==="paiements" && (()=>{
        const hasMensualites = !!(client.prix && client.dateDebut);
        const hasLivraisons = livraisons.length > 0;
        const cardStyle = {background:"#fff",borderRadius:18,border:"1px solid #eef1f5",padding:"13px 15px",boxShadow:"0 1px 2px rgba(15,23,42,0.03), 0 4px 14px rgba(15,23,42,0.05)"};
        return (
          <div className="fade-in" style={{display:"flex",flexDirection:"column",gap:14}}>
            {!hasMensualites && !hasLivraisons && (
              <div style={{textAlign:"center",color:DS.mid,padding:24,fontSize:14}}>Rien à gérer pour l'instant — pas de contrat tarifé ni de livraison.</div>
            )}
            {hasMensualites && (
              <div style={cardStyle}>
                <VersementsClient client={client} versements={versements} onToggleVersement={onToggleVersement}
                  retardVisible={!!retardsCarnet[client.id]} onToggleRetardCarnet={onToggleRetardCarnet}/>
              </div>
            )}
            {hasLivraisons && (
              <div style={cardStyle}>
                <LivraisonsClient client={client} livraisons={livraisons} onUpdateStatut={onUpdateStatutLivraison}
                  retardVisible={!!retardsCarnet[`liv_${client.id}`]} onToggleRetardCarnet={onToggleRetardCarnet} onEditLivraison={onEditLivraison}/>
              </div>
            )}
          </div>
        );
      })()}

      {tab==="livraisons" && (
        <div className="fade-in">
          <div style={{display:"grid",gridTemplateColumns:"repeat(3,1fr)",gap:6,marginBottom:12}}>
            {Object.entries(STATUT_LIV).map(([k,s])=>{
              const n=livraisons.filter(l=>l.statut===k).length;
              return (<div key={k} style={{background:s.bg,borderRadius:10,padding:"8px 6px",textAlign:"center",border:"1px solid "+s.color+"33"}}>
                <div style={{fontSize:18,fontWeight:900,color:s.color}}>{n}</div>
                <div style={{fontSize:10,color:s.color,fontWeight:700,marginTop:1}}>{s.label}</div>
              </div>);
            })}
          </div>
          <button onClick={()=>{setEditLiv(null);setShowFormLiv(true);}} style={{width:"100%",height:44,marginBottom:12,borderRadius:12,background:"linear-gradient(135deg,#0284c7,#0891b2)",border:"none",cursor:"pointer",fontWeight:700,fontSize:13,color:"#fff",display:"flex",alignItems:"center",justifyContent:"center",gap:6,fontFamily:"inherit",boxShadow:"0 2px 8px rgba(8,145,178,0.3)",WebkitTapHighlightColor:"transparent"}}>
            {Ico.plus(13,"#fff")} Nouvelle livraison
          </button>
          {livraisons.length===0
            ? <div style={{textAlign:"center",color:DS.mid,padding:24,fontSize:14}}>Aucune livraison</div>
            : livraisons.sort((a,b)=>new Date(b.date)-new Date(a.date)).map(l=>{
              const s=STATUT_LIV[l.statut]||STATUT_LIV.aFacturer;
              return (
                <div key={l.id} style={{background:"rgba(255,255,255,0.55)",borderRadius:12,border:"1px solid #f1f5f9",marginBottom:8,overflow:"hidden",boxShadow:"0 1px 4px rgba(0,0,0,0.04)"}}>
                  <div style={{padding:"12px 14px 8px",display:"flex",justifyContent:"space-between",alignItems:"flex-start"}}>
                    <div style={{flex:1,minWidth:0}}>
                      <div style={{fontWeight:700,fontSize:13,color:DS.dark}}>{new Date(l.date).toLocaleDateString("fr",{day:"2-digit",month:"long",year:"numeric"})}</div>
                      {l.produits&&l.produits.length>0&&<div style={{fontSize:11,color:DS.mid,marginTop:2}}>{l.produits.join(", ")}</div>}
                      {l.description&&<div style={{fontSize:11,color:DS.mid,marginTop:1}}>{l.description}</div>}
                      {l.montant&&<div style={{fontSize:15,fontWeight:900,color:DS.dark,marginTop:4}}>{Number(l.montant).toLocaleString("fr")} €</div>}
                    </div>
                    <span style={{fontSize:10,fontWeight:700,color:s.color,background:s.bg,padding:"2px 8px",borderRadius:8,flexShrink:0,border:"1px solid "+s.color+"44"}}>{s.label}</span>
                  </div>
                  <div style={{display:"flex",gap:4,padding:"0 14px 8px"}}>
                    {Object.entries(STATUT_LIV).map(([k,sv])=>(
                      <button key={k} onClick={()=>onUpdateStatutLivraison(l.id,k)} style={{flex:1,padding:"5px 2px",borderRadius:7,border:"1.5px solid "+(l.statut===k?sv.color:DS.border),background:l.statut===k?sv.bg:"#fff",cursor:"pointer",fontSize:10,fontWeight:700,color:l.statut===k?sv.color:DS.mid,fontFamily:"inherit"}}>{sv.label}</button>
                    ))}
                  </div>
                  <div style={{display:"flex",borderTop:"1px solid #f8fafc"}}>
                    <button onClick={()=>{setEditLiv(l);setShowFormLiv(true);}} style={{flex:1,padding:"8px",background:"rgba(255,255,255,0.45)",border:"none",cursor:"pointer",display:"flex",alignItems:"center",justifyContent:"center",gap:4,fontSize:11,fontWeight:700,color:DS.mid,fontFamily:"inherit",WebkitTapHighlightColor:"transparent"}}>{Ico.edit(11,DS.mid)} Modifier</button>
                    {client.email
                      ?<button onClick={()=>showConfirm(`Envoyer le bon de livraison par email à ${client.email} ?`,()=>envoyerEmailLivraison(l,client))} style={{flex:1,padding:"8px",background:"#f0fdf4",border:"none",borderLeft:"1px solid #f8fafc",cursor:"pointer",display:"flex",alignItems:"center",justifyContent:"center",gap:4,fontSize:11,fontWeight:700,color:DS.green,fontFamily:"inherit",WebkitTapHighlightColor:"transparent"}}>{Ico.send(11,DS.green)} Email</button>
                      :<div style={{flex:1}}/>
                    }
                    <button onClick={()=>showConfirm("Supprimer ?",()=>onDeleteLivraison(l.id))} style={{width:38,padding:"8px",background:"#fef2f2",border:"none",borderLeft:"1px solid #f8fafc",cursor:"pointer",display:"flex",alignItems:"center",justifyContent:"center",WebkitTapHighlightColor:"transparent"}}>{Ico.trash(11,DS.red)}</button>
                  </div>
                </div>
              );
            })
          }
        </div>
      )}

      {showFormLiv && (
        <FormLivraison initial={editLiv} clientId={client.id} clients={[client]} produitsStock={produitsStock} stockMeta={stockMeta} onSave={l=>{onSaveLivraison(l);setShowFormLiv(false);setEditLiv(null);}} onClose={()=>{setShowFormLiv(false);setEditLiv(null);}}/>
      )}
      {detailPassageFiche && <PassageDetailModal passage={detailPassageFiche} client={client} onClose={()=>setDetailPassageFiche(null)}/>}

      {/* -- CARNET -- */}
      {tab==="carnet" && (()=>{
        const code=generateCarnetCode(client.id);
        const carnetUrl=window.location.origin+window.location.pathname+"?carnet="+code;
        const qrUrl=`https://api.qrserver.com/v1/create-qr-code/?size=200x200&margin=10&data=${encodeURIComponent(carnetUrl)}`;
        const lastPass = passC.find(p=>p.ok);
        return (
          <div className="fade-in" style={{display:"flex",flexDirection:"column",gap:14}}>

            <button onClick={()=>window.open(carnetUrl,"_blank")}
              style={{width:"100%",height:52,borderRadius:16,background:"linear-gradient(135deg,#0891b2,#0e7490)",border:"none",cursor:"pointer",fontWeight:800,fontSize:14,color:"#fff",fontFamily:"inherit",display:"flex",alignItems:"center",justifyContent:"center",gap:10,boxShadow:"0 4px 16px rgba(8,145,178,0.35)",WebkitTapHighlightColor:"transparent"}}>
              <svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M18 13v6a2 2 0 01-2 2H5a2 2 0 01-2-2V8a2 2 0 012-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>
              Ouvrir le carnet client
            </button>

            <div style={{background:"linear-gradient(145deg,#0c1f3f,#0e3460,#0a5a8a)",borderRadius:20,padding:"24px 20px",position:"relative",overflow:"hidden",boxShadow:"0 8px 32px rgba(8,145,178,0.25)"}}>
              <div style={{position:"absolute",right:-30,top:-30,width:140,height:140,borderRadius:"50%",background:"rgba(8,145,178,0.12)",pointerEvents:"none"}}/>
              <div style={{position:"absolute",left:-20,bottom:-20,width:100,height:100,borderRadius:"50%",background:"rgba(255,255,255,0.03)",pointerEvents:"none"}}/>

              <div style={{display:"flex",alignItems:"center",gap:6,marginBottom:18,position:"relative"}}>
                <svg width={16} height={12} viewBox="0 0 32 24" fill="none" stroke="rgba(255,255,255,0.5)" strokeWidth="2.5" strokeLinecap="round">
                  <path d="M2 8c2.5 3 5 3 7.5 0S14 5 16.5 8s5 3 7.5 0"/>
                  <path d="M2 16c2.5 3 5 3 7.5 0S14 13 16.5 16s5 3 7.5 0"/>
                </svg>
                <span style={{fontSize:10,fontWeight:800,color:"rgba(255,255,255,0.5)",letterSpacing:1,textTransform:"uppercase"}}>Carnet numérique</span>
              </div>

              <div style={{display:"flex",gap:18,alignItems:"center",position:"relative"}}>
                <div style={{width:96,height:96,borderRadius:14,overflow:"hidden",flexShrink:0,background:"rgba(255,255,255,0.55)",padding:4,boxShadow:"0 4px 16px rgba(0,0,0,0.3)"}}>
                  <img src={qrUrl} alt="QR" width={88} height={88} style={{display:"block",borderRadius:8}} onError={e=>{e.target.style.display="none";}}/>
                </div>
                <div style={{flex:1,minWidth:0}}>
                  <div style={{fontSize:16,fontWeight:900,color:"#fff",marginBottom:4,lineHeight:1.2}}>{client.nom}</div>
                  <div style={{fontSize:10,color:"rgba(255,255,255,0.45)",fontWeight:700,textTransform:"uppercase",letterSpacing:.8,marginBottom:8}}>Code d'accès</div>
                  <div style={{fontSize:26,fontWeight:900,color:"#7dd3fc",letterSpacing:4,fontFamily:"'Courier New',monospace",background:"rgba(125,211,252,0.08)",borderRadius:8,padding:"4px 10px",display:"inline-block"}}>{code}</div>
                </div>
              </div>

              <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:8,marginTop:18,position:"relative"}}>
                <button onClick={()=>{try{navigator.clipboard.writeText(carnetUrl);toastSuccess("Lien copié !");}catch{}}}
                  style={{padding:"10px 8px",background:"rgba(255,255,255,0.08)",border:"1px solid rgba(255,255,255,0.14)",borderRadius:10,fontSize:12,fontWeight:700,color:"#e2e8f0",cursor:"pointer",fontFamily:"inherit",display:"flex",alignItems:"center",justifyContent:"center",gap:6,WebkitTapHighlightColor:"transparent"}}>
                  <svg width={13} height={13} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1"/></svg>
                  Copier le lien
                </button>
                <button onClick={()=>{const w=window.open("","_blank");w.document.write(`<html><body style="display:flex;flex-direction:column;align-items:center;justify-content:center;min-height:100vh;font-family:sans-serif;background:#f8fafc;gap:16px;padding:32px"><div style="font-size:22px;font-weight:900;color:#1e3a5f">Carnet BRIBLUE</div><div style="font-size:14px;color:#64748b">${client.nom}</div><img src="${qrUrl}" width="200" height="200"/><div style="font-size:32px;font-weight:900;letter-spacing:6px;color:#0891b2">${code}</div><div style="font-size:11px;color:#94a3b8;text-align:center">Scannez le QR code ou rendez-vous sur<br/>${carnetUrl}</div><script>window.print();</` + `</script></body></html>`);w.document.close();}}
                  style={{padding:"10px 8px",background:"rgba(8,145,178,0.2)",border:"1px solid rgba(8,145,178,0.35)",borderRadius:10,fontSize:12,fontWeight:700,color:"#7dd3fc",cursor:"pointer",fontFamily:"inherit",display:"flex",alignItems:"center",justifyContent:"center",gap:6,WebkitTapHighlightColor:"transparent"}}>
                  <svg width={13} height={13} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 01-2-2v-5a2 2 0 012-2h16a2 2 0 012 2v5a2 2 0 01-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>
                  Imprimer QR
                </button>
              </div>
            </div>

            {lastPass && (
              <div style={{background:"rgba(255,255,255,0.55)",borderRadius:16,border:"1px solid #f1f5f9",padding:"14px 16px",boxShadow:"0 1px 6px rgba(0,0,0,0.04)"}}>
                <div style={{fontSize:10,fontWeight:800,color:"#94a3b8",textTransform:"uppercase",letterSpacing:.8,marginBottom:10}}>Dernière intervention</div>
                <div style={{display:"flex",alignItems:"center",gap:12}}>
                  <div style={{width:42,height:42,borderRadius:12,background:"linear-gradient(135deg,#0891b2,#0e7490)",display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0,fontSize:18}}>
                    {isControleType(lastPass.type)?"💧":"🔧"}
                  </div>
                  <div style={{flex:1,minWidth:0}}>
                    <div style={{fontSize:14,fontWeight:800,color:"#0f172a"}}>{lastPass.type||"Entretien"}</div>
                    <div style={{fontSize:12,color:"#64748b",marginTop:2}}>
                      {new Date(lastPass.date).toLocaleDateString("fr",{weekday:"long",day:"2-digit",month:"long",year:"numeric"})}
                      {lastPass.tech&&<span style={{color:"#94a3b8"}}> · {lastPass.tech}</span>}
                    </div>
                  </div>
                  {(lastPass.ph||lastPass.chlore)&&(
                    <div style={{display:"flex",gap:5,flexShrink:0}}>
                      {lastPass.ph&&<div style={{background:lastPass.ph>=7&&lastPass.ph<=7.6?"#dcfce7":"#fef2f2",borderRadius:8,padding:"4px 8px",textAlign:"center"}}>
                        <div style={{fontSize:8,color:lastPass.ph>=7&&lastPass.ph<=7.6?"#166534":"#b91c1c",fontWeight:700}}>pH</div>
                        <div style={{fontSize:14,fontWeight:900,color:lastPass.ph>=7&&lastPass.ph<=7.6?"#166534":"#b91c1c",lineHeight:1}}>{lastPass.ph}</div>
                      </div>}
                      {lastPass.chlore&&<div style={{background:lastPass.chlore>=0.5&&lastPass.chlore<=3?"#dcfce7":"#fef2f2",borderRadius:8,padding:"4px 8px",textAlign:"center"}}>
                        <div style={{fontSize:8,color:lastPass.chlore>=0.5&&lastPass.chlore<=3?"#166534":"#b91c1c",fontWeight:700}}>Cl</div>
                        <div style={{fontSize:14,fontWeight:900,color:lastPass.chlore>=0.5&&lastPass.chlore<=3?"#166534":"#b91c1c",lineHeight:1}}>{lastPass.chlore}</div>
                      </div>}
                    </div>
                  )}
                </div>
              </div>
            )}

            <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:10}}>
              <div style={{background:"#f0fdf4",borderRadius:14,padding:"12px 14px",border:"1px solid #bbf7d0"}}>
                <div style={{fontSize:11,fontWeight:800,color:"#166534",marginBottom:8,display:"flex",alignItems:"center",gap:5}}>
                  <svg width={12} height={12} viewBox="0 0 24 24" fill="none" stroke="#059669" strokeWidth="2.5" strokeLinecap="round"><polyline points="20 6 9 17 4 12"/></svg>
                  Visible client
                </div>
                {["Interventions réalisées","pH · chlore · température","Date et type d'entretien","Nom du technicien"].map(t=>(
                  <div key={t} style={{fontSize:11,color:"#166534",marginBottom:4,display:"flex",gap:5,alignItems:"flex-start"}}>
                    <span style={{color:"#22c55e",flexShrink:0,marginTop:1}}>•</span>{t}
                  </div>
                ))}
              </div>
              <div style={{background:"#fff7ed",borderRadius:14,padding:"12px 14px",border:"1px solid #fed7aa"}}>
                <div style={{fontSize:11,fontWeight:800,color:"#9a3412",marginBottom:8,display:"flex",alignItems:"center",gap:5}}>
                  <svg width={12} height={12} viewBox="0 0 24 24" fill="none" stroke="#ea580c" strokeWidth="2.5" strokeLinecap="round"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0110 0v4"/></svg>
                  Caché
                </div>
                {["Prix et tarifs","Notes privées","Autres clients","Données contrat"].map(t=>(
                  <div key={t} style={{fontSize:11,color:"#9a3412",marginBottom:4,display:"flex",gap:5,alignItems:"flex-start"}}>
                    <span style={{color:"#f97316",flexShrink:0,marginTop:1}}>•</span>{t}
                  </div>
                ))}
              </div>
            </div>

            <div style={{background:"rgba(255,255,255,0.45)",borderRadius:12,padding:"10px 14px",border:"1px solid #e2e8f0"}}>
              <div style={{fontSize:9,fontWeight:700,color:"#94a3b8",textTransform:"uppercase",letterSpacing:.8,marginBottom:4}}>Lien du carnet</div>
              <div style={{fontSize:11,color:"#0891b2",fontWeight:600,wordBreak:"break-all",lineHeight:1.5}}>{carnetUrl}</div>
            </div>
          </div>
        );
      })()}

      </div>
    </Modal>

    </>
  );
}
