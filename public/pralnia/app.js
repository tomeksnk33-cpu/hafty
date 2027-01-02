"use strict";
// ---------- local state (per phone) ----------
// The client/assortment catalog lives in the shared database (same as the embroidery app); the route
// in progress and unsent routes stay on the phone so nothing is lost without signal.
// The worker is identified by their login session, the same account as in the embroidery app.
const KEY = "pralnia-trasa-v3";
const local = (() => {
  // route/routeId: wyprane pranie wpisywane na magazyn; drv: trasa kierowcy (wybrana trasa i to, co zabiera z magazynu)
  const d = { worker: "", repeat: true, catalog: { clients: [], items: [], lines: [] }, route: [], routeId: null, pending: [], drv: { line: "", route: [], routeId: null } };
  try { return Object.assign(d, JSON.parse(localStorage.getItem(KEY)) || {}); } catch (e) { return d; }
})();
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(local)); } catch (e) {} };
const cat = () => local.catalog;
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

// ---------- server ----------
let loggedOut = false; // session expired or account disabled: the route waits on the phone until the worker logs in again
let noAccess = false;  // logged in, but the account has no access to the laundry app
async function api(path, opts = {}) {
  const r = await fetch("/api/pralnia/" + path, {
    ...opts,
    credentials: "same-origin",
    headers: { "Content-Type": "application/json", ...(opts.headers || {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined
  });
  let data = {};
  try { data = await r.json(); } catch (e) {}
  // the login gate answers an expired session with a redirect to the login page
  const authFailed = r.status === 401 || (r.redirected && new URL(r.url).pathname === "/login");
  if (authFailed !== loggedOut) { loggedOut = authFailed; renderBanner(); }
  if (authFailed) { const err = new Error("Zaloguj się ponownie."); err.status = 401; throw err; }
  if (r.status === 403 && !noAccess) { noAccess = true; renderBanner(); }
  if (!r.ok) { const err = new Error(data.error || "Błąd serwera " + r.status); err.status = r.status; err.data = data; throw err; }
  return data;
}
async function loadCatalog() {
  try {
    const d = await api("katalog");
    local.catalog = { clients: d.clients, items: d.items, lines: d.lines || [] };
    local.settings = d.settings || {}; applySettings();
    if (d.user && d.user.prefs) applyPrefs(d.user.prefs, "z konta");
    if (d.user) { local.worker = d.user.name; local.isAdmin = !!d.user.isAdmin; local.canManage = !!(d.user.canManage ?? d.user.isAdmin); local.canDrive = !!(d.user.canDrive ?? d.user.isAdmin); local.canStock = d.user.canStock !== false; showAdmin(true); }
    save(); ui(); renderDrive(); renderLines();
    $("#cSync").textContent = "Baza wspólna dla wszystkich pracowników. Zsynchronizowano " + new Date().toLocaleTimeString("pl-PL", { hour: "2-digit", minute: "2-digit" }) + ".";
    return true;
  } catch (e) {
    $("#cSync").textContent = e.status === 401 ? "Sesja wygasła. Zaloguj się ponownie." : "Brak połączenia. Używam ostatnio pobranej bazy.";
    return false;
  } finally { renderList("c"); renderList("a"); }
}
// one change to the shared catalog (add / edit / delete a single row), then refresh the lists
async function changeCatalog(opts) {
  try { await api("katalog" + (opts.query || ""), opts); }
  catch (e) { bigAlert((e.status === 404 ? "" : "Nie zapisano: ") + e.message); }
  await loadCatalog();
}

// ---------- text matching ----------
const norm = s => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/ł/g, "l")
  .replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
function lev(a, b) {
  const m = a.length, n = b.length; if (!m) return n; if (!n) return m;
  let p = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) { const c = [i]; for (let j = 1; j <= n; j++) c[j] = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); p = c; }
  return p[n];
}
const sim = (a, b) => 1 - lev(a, b) / Math.max(a.length, b.length, 1);
const namesOf = x => [x.name, ...(x.aliases || [])].map(norm).filter(Boolean);

// best client for a whole phrase
function findClient(text) { const r = clientScore(text); return r.score >= 0.72 ? r.c : null; }
function clientScore(text) {
  const t = norm(text); if (!t) return { c: null, score: 0 };
  let best = null, score = 0;
  for (const c of cat().clients) for (const n of namesOf(c)) {
    let s = sim(t, n);
    if (t.includes(n) || n.includes(t)) s = Math.max(s, 0.9 * Math.min(t.length, n.length) / Math.max(t.length, n.length) + 0.1);
    if (s > score) { score = s; best = c; }
  }
  return { c: best, score };
}
// "Hotel Pod Lipami 8 kilo 20 sztuk" / "Hotel Pod Lipami ręczniki 20 sztuk 8 kilo":
// klient na początku zdania, a po nim asortyment i ilości. Zwraca { c, rest } albo null.
function splitClient(text) {
  const marked = String(text).replace(/(\d)\s*[,.]\s*(\d)/g, "$1 przecinek $2");
  const toks = wordsToDigits(norm(marked)).split(" ").filter(Boolean);
  const firstNum = toks.findIndex(w => /^\d/.test(w));
  const maxLen = firstNum === -1 ? toks.length : firstNum;
  let best = null;
  for (let i = maxLen; i >= 1; i--) {
    const prefix = toks.slice(0, i).join(" ");
    const { c, score } = clientScore(prefix);
    if (score < 0.72) continue;
    if (i < toks.length && findItem(prefix) && score < 0.95) continue; // to raczej asortyment niż klient
    if (!best || score > best.score + 0.02) best = { c, score, rest: toks.slice(i).join(" ") };
  }
  return best;
}
// asortyment klienta (już u niego wpisywany albo z cennika)
const clientOwnItems = c => (c && c.items || []).map(id => cat().items.find(i => i.id === id)).filter(Boolean);
// match one word/phrase to an assortment item (handles Polish endings via shared stem)
function findItem(words) {
  const t = norm(words); if (!t) return null;
  let best = null, score = 0;
  for (const it of cat().items) for (const n of namesOf(it)) {
    let s = sim(t, n);
    const k = Math.min(5, n.length, t.length);
    if (k >= 4 && t.slice(0, k) === n.slice(0, k)) s = Math.max(s, 0.8);
    if (s > score) { score = s; best = it; }
  }
  return score >= 0.72 ? best : null;
}

// Polish number words -> value
const NUM = { zero: 0, jeden: 1, jedna: 1, jedno: 1, raz: 1, dwa: 2, dwie: 2, trzy: 3, cztery: 4, piec: 5, szesc: 6, siedem: 7, osiem: 8, dziewiec: 9, dziesiec: 10,
  jedenascie: 11, dwanascie: 12, trzynascie: 13, czternascie: 14, pietnascie: 15, szesnascie: 16, siedemnascie: 17, osiemnascie: 18, dziewietnascie: 19,
  dwadziescia: 20, trzydziesci: 30, czterdziesci: 40, piecdziesiat: 50, szescdziesiat: 60, siedemdziesiat: 70, osiemdziesiat: 80, dziewiecdziesiat: 90,
  sto: 100, dwiescie: 200, trzysta: 300, czterysta: 400, piecset: 500, szescset: 600, siedemset: 700, osiemset: 800, dziewiecset: 900, tysiac: 1000 };
// turn "dwadziescia piec" into "25" so the parser only sees digits
function wordsToDigits(t) {
  const out = []; let acc = null;
  for (const w of t.split(" ")) {
    if (w in NUM) { const v = NUM[w]; acc = acc === null ? v : (v === 1000 ? (acc || 1) * 1000 : acc + v); }
    else { if (acc !== null) { out.push(String(acc)); acc = null; } out.push(w); }
  }
  if (acc !== null) out.push(String(acc));
  return out.join(" ");
}
// "przescieradla 20 reczniki 15" / "20 przescieradel i 15 recznikow" /
// "reczniki 20 sztuk 12,5 kilo" -> [{ item, qtys: [{ n, unit }] }], plus unknown pieces.
// unit przy liczbie: "kg", "szt" albo null, gdy pracownik nie powiedział jednostki.
function parseItems(text) {
  // "12,5" / "12.5" -> "12 przecinek 5", żeby przecinek przetrwał norm()
  const marked = String(text).replace(/(\d)\s*[,.]\s*(\d)/g, "$1 przecinek $2");
  const cv = currentClient && currentClient.splitCovers ? takeSizes(wordsToDigits(norm(marked))) : null;
  const t = (cv ? cv.text : wordsToDigits(norm(marked)))
    .replace(/\b(\d+) przecinek (\d+)\b/g, "$1.$2")
    .replace(/\b(\d+(?:\.\d+)?) i pol\b/g, (m, a) => String(+a + 0.5))
    .replace(/\bpoltora\b/g, "1.5").replace(/\bpol\b/g, "0.5")
    .replace(/\b(kilogramow|kilogramy|kilogram|kilogramach|kilograma|kilo|kg|kile)\b/g, " #kg ")
    .replace(/\b(sztuk|sztuki|sztuka|szt)\b/g, " #szt ")
    .replace(/\b(i|oraz|razy|po|a|na|wagi|waga)\b/g, " ");
  const toks = t.split(" ").filter(Boolean);
  const res = [], unknown = [];
  let cur = null, pending = [];
  const isNum = x => /^\d+(\.\d+)?$/.test(x);
  // druga liczba przy tej samej pozycji tylko wtedy, gdy jednostki są różne
  const canTake = (c, q) => c.qtys.length === 0 || (c.qtys.length === 1 && (q.unit || c.qtys[0].unit) && q.unit !== c.qtys[0].unit);
  const finish = () => {
    if (!cur) return;
    const phrase = cur.words.join(" ");
    let it = findItem(phrase);
    if (!it && cur.words.length > 1) { for (const w of cur.words) { it = findItem(w); if (it) break; } }
    if (it) res.push({ item: it, qtys: cur.qtys }); else unknown.push(phrase);
    cur = null;
  };
  for (let i = 0; i < toks.length; i++) {
    const tok = toks[i];
    if (tok === "#kg" || tok === "#szt") continue; // jednostka bez liczby
    if (isNum(tok)) {
      const next = toks[i + 1];
      const unit = next === "#kg" ? "kg" : next === "#szt" ? "szt" : null;
      if (unit) i++;
      const q = { n: +tok, unit };
      if (cur && cur.style === "word" && canTake(cur, q)) cur.qtys.push(q);          // "reczniki 15 (sztuk 12 kg)"
      else if (cur && cur.style === "num" && unit && !pending.length && canTake(cur, q)) cur.qtys.push(q); // "20 recznikow 12 kilo"
      else { finish(); pending.push(q); }                                              // "15 recznikow"
      continue;
    }
    if (cur && cur.style === "word" && !cur.qtys.length) { cur.words.push(tok); continue; } // nazwa z kilku słów
    finish();
    cur = { words: [tok], qtys: pending, style: pending.length ? "num" : "word" };
    pending = [];
  }
  finish();
  return { res, unknown, sizes: cv && Object.keys(cv.sizes).length ? cv.sizes : null };
}

// ---------- speech ----------
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let rec = null, running = false, speaking = false;
// trzymaj i mów (pedał): stan opisany niżej, przy obsłudze pedału
let pttRec = null, pttHeld = false, pttLive = false, pttBusy = false, pttParts = [], pttInterim = null, pttAssigning = false;
let mode = "client"; // client | items
let currentClient = null;

function plVoice() { return "speechSynthesis" in window ? speechSynthesis.getVoices().find(v => /^pl/i.test(v.lang)) : null; }
function say(text, { thenListen = true } = {}) {
  return new Promise(res => {
    if (!("speechSynthesis" in window) || pttHeld) { res(); return; } // pedał wciśnięty: nie zagłuszamy mówiącego
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text); u.lang = "pl-PL"; const v = plVoice(); if (v) u.voice = v; u.rate = 1.05;
    speaking = true; try { rec && rec.abort(); } catch (e) {}
    let finished = false;
    const done = () => { if (finished) return; finished = true; speaking = false; res(); if (thenListen) listen(); };
    u.onend = done; u.onerror = done; speechSynthesis.speak(u);
    setTimeout(done, 6000);
  });
}
function listen() {
  if (!running || speaking || !rec) return;
  try { rec.start(); } catch (e) {}
}
function setupRec() {
  if (!SR) return null;
  const r = new SR(); r.lang = "pl-PL"; r.interimResults = true; r.continuous = false; r.maxAlternatives = 3;
  r.onresult = e => {
    const res = e.results[e.results.length - 1];
    $("#heard").textContent = "„" + res[0].transcript + "”";
    if (res.isFinal) handle([...res].map(a => a.transcript));
  };
  r.onend = () => { if (running && !speaking) setTimeout(listen, 250); };
  r.onerror = e => { if (e.error === "not-allowed" || e.error === "service-not-allowed") { stop(); log("Brak dostępu do mikrofonu. Zezwól w ustawieniach przeglądarki.", "bad"); } };
  return r;
}

// ---------- dialogue ----------
function log(msg, cls = "") { const d = document.createElement("div"); d.className = cls; d.textContent = new Date().toLocaleTimeString("pl-PL", { hour: "2-digit", minute: "2-digit" }) + "  " + msg; $("#log").prepend(d); }
function ui() {
  if (local.ptt) {
    $("#mic").textContent = pttHeld ? (pttLive ? "🟢 Słucham… mów, puść, gdy skończysz" : "⏳ Włączam mikrofon…") : "🎤 Trzymaj i mów" + (local.pttKey ? " (albo pedał)" : "");
    $("#mic").classList.toggle("wait", pttHeld && !pttLive);
    $("#mic").classList.toggle("live", pttHeld && pttLive); // zielony: mikrofon słucha, można mówić
    $("#mic").classList.toggle("pulse", pttHeld && pttLive);
    $("#pttBadge").hidden = !pttHeld;
    $("#pttBadge").textContent = pttLive ? "🟢 Mikrofon słucha – mów" : "⏳ Włączam mikrofon…";
    $("#pttBadge").classList.toggle("live", pttLive);
  } else {
  $("#mic").classList.remove("live", "wait");
  $("#mic").textContent = running ? "⏹ Zatrzymaj słuchanie" : "🎤 Wpisuj głosem";
  $("#mic").classList.toggle("stop", running);
  $("#mic").classList.toggle("pulse", running);
  $("#pttBadge").hidden = true;
  }
  $("#state").innerHTML = sizeAsk ? esc(sizeAsk.item.name) + " " + esc(fmtNum(sizeAsk.kg)) + " kg dla <b>" + esc(sizeAsk.client.name) + "</b>: "
      + sizeAsk.group.parts.map((pt, i) => sizeAsk.vals[i] != null ? esc(pt[1]) + " " + sizeAsk.vals[i] + ", " : "").join("") + "<b>" + esc(sizeQuestion(sizeAsk)) + "</b> (albo „" + esc(sizeExample(sizeAsk.group)) + "”)"
    : commitPending ? "Zapisuję za chwilę: <b>" + esc(commitPending.entries.map(e => e.client + " – " + e.item + " " + fmtEntry(e)).join("; ")) + "</b><br>Powiedz <b>„nie”</b>, <b>„wróć”</b> albo <b>„popraw”</b>, żeby nie zapisywać."
    : mode === "client" ? "Czekam na <b>nazwę klienta</b>" : "Klient: podaj <b>asortyment i ilość</b>";
  $("#commitCancel").hidden = !commitPending;
  $("#current").textContent = currentClient ? currentClient.name : "";
  renderClientGeo(); renderTouch();
  $("#who").textContent = local.worker || "";
  $("#sWorker").textContent = local.worker || "…";
  renderSummary(); renderBanner();
}
async function handle(alts) {
  if (typeof alts === "string") alts = [alts];
  const text = alts[0]; const t = norm(text);
  if (!t) return;
  $("#heard").textContent = "„" + text + "”";
  if (sizeAsk) { await answerSizes(t); return; }
  if (commitPending) {
    if (/^(nie|wroc|popraw|cofnij|anuluj|zle|stop|poprawka)\b/.test(t)) { cancelCommit(); await say("Nie zapisano. Powtórz"); return; }
    await commitNow(); // nowe dane: poprzedni wpis zapisuje się od razu
  }
  // etykiety wszystkich paczek naraz nie drukujemy (Tomek) — etykieta drukuje się przy zapisie wpisu
  if (/etykiet|naklejk/.test(t) && /drukuj|wydrukuj|etykiety/.test(t) && !/\d/.test(t)) { log("Etykieta drukuje się przy zapisie wpisu", "warn"); await say("Etykieta drukuje się przy zapisie"); return; }
  if (/drukuj|wydrukuj|raport/.test(t) && !/\d/.test(t)) { log("Drukuj raport", "ok"); await printReport(true); return; }
  if (/koniec trasy|koniec tras|zakoncz trase|^zapisz|zapisz na magazyn|koniec wpisu/.test(t)) { log("Zapis na magazyn", "ok"); await finishRoute(true); return; }
  if (/^(cofnij|usun ostatni)/.test(t)) {
    const last = local.route.pop(); save(); ui();
    if (last) { log("Cofnięto: " + last.client + " – " + last.item + " " + fmtEntry(last), "warn"); await say("Cofnięto"); } else await say("Nie ma czego cofnąć");
    return;
  }
  if (/nastepny klient|kolejny klient|zmiana klienta|koniec klienta|inny klient/.test(t)) {
    mode = "client"; currentClient = null; ui(); log("Następny klient"); await say("Podaj klienta"); return;
  }
  // klient i ilości w jednym zdaniu: „Hotel Pod Lipami 8 kilo 20 sztuk”
  for (const a of alts) {
    const sp = splitClient(a);
    if (!sp || !sp.rest || !/\d/.test(sp.rest)) continue;
    currentClient = sp.c; mode = "items"; ui(); log("Klient: " + sp.c.name, "ok");
    let parsed = parseItems(sp.rest);
    if (!parsed.res.length) {
      // nie padła nazwa asortymentu: jeśli klient (albo cała pralnia) ma tylko jedną pozycję, to ona
      const own = clientOwnItems(sp.c), only = own.length === 1 ? own[0] : cat().items.length === 1 ? cat().items[0] : null;
      if (only) parsed = parseItems(only.name + " " + sp.rest);
      else { log(sp.c.name + ": nie podano asortymentu („" + sp.rest + "”)", "warn"); await say(sp.c.name + ". Podaj asortyment i ilość"); return; }
    }
    await addParsed(parsed, sp.c.name);
    return;
  }
  if (mode === "client") {
    let c = null; for (const a of alts) { c = findClient(a); if (c) break; }
    if (c) { currentClient = c; mode = "items"; ui(); log("Klient: " + c.name, "ok"); await say("OK"); }
    else { log("Brak klienta: „" + text + "”", "bad"); await say("Brak klienta"); }
    return;
  }
  // items mode
  let parsed = null;
  for (const a of alts) { const p = parseItems(a); if (p.res.length && (!parsed || p.res.length > parsed.res.length)) parsed = p; }
  if (!parsed) parsed = parseItems(text);
  if (!parsed.res.length && /\d/.test(wordsToDigits(t))) {
    // same ilości bez nazwy asortymentu: jeśli klient ma tylko jedną pozycję, to ona
    const own = clientOwnItems(currentClient), only = own.length === 1 ? own[0] : cat().items.length === 1 ? cat().items[0] : null;
    if (only) parsed = parseItems(only.name + " " + text);
  }
  if (!parsed.res.length) {
    // maybe the worker just said another client's name
    const c = findClient(text);
    if (c && !findItem(text)) { currentClient = c; ui(); log("Klient: " + c.name, "ok"); await say("OK"); return; }
    log("Nie rozpoznano asortymentu: „" + text + "”", "bad"); await say("Brak asortymentu"); return;
  }
  await addParsed(parsed);
}
async function addParsed(parsed, prefix) {
  const said = [], fresh = [];
  if (!local.routeId && !autoSave()) local.routeId = newId();
  for (const { item, qtys } of parsed.res) {
    if (splitFor(currentClient, item)) {
      // pościel / prześcieradła / ręczniki u klienta z podziałem: kilogramy + liczby w rozmiarach (sztuki = suma)
      const kg = (qtys.find(q => q.unit === "kg") || qtys.find(q => !q.unit) || {}).n;
      if (!kg) { log(item.name + ": podaj kilogramy", "warn"); said.push(item.name + ", podaj kilogramy"); continue; }
      const g = sizeGroup(item.name), sz = parsed.sizes;
      // rozmiar niewymieniony w zdaniu, w którym padły inne rozmiary = 0
      const vals = g.parts.map(pt => sz ? sz[pt[0]] ?? 0 : null);
      if (sz) { const entry = sizeEntry(currentClient, item, kg, vals); if (entry) { (autoSave() ? fresh : local.route).push(entry); log(currentClient.name + ": " + item.name + " × " + fmtEntry(entry), "ok"); said.push(item.name + " " + sayEntry(entry)); } continue; }
      sizeAsk = { client: currentClient, item, kg: r2(kg), group: g, vals };
      log(currentClient.name + ": " + item.name + " " + fmtNum(r2(kg)) + " kg – " + sizeQuestion(sizeAsk), "warn");
      said.push(item.name + " " + fmtNum(r2(kg)) + " kilogramów. " + cap(sizeQuestion(sizeAsk)));
      continue;
    }
    if (item.billM2) {
      // firanki, zasłony: wymiary wpisuje się na ekranie (okno z klawiaturą, sztuki z wypowiedzi)
      const n = (qtys.find(x => x.unit !== "kg") || {}).n;
      openQty(currentClient, item, { fill: n ? { qty: Math.round(n) } : {} });
      log(item.name + ": wpisz długość i szerokość na ekranie", "warn"); said.push(item.name + ", wpisz wymiary na ekranie");
      continue;
    }
    const e = resolveQty(item, qtys);
    if (e.missing) { log(item.name + ": " + e.missing, "warn"); said.push(item.name + ", " + e.missing); continue; }
    const entry = { client: currentClient.name, item: item.name, ...e, t: Date.now() };
    if (autoSave()) fresh.push(entry); else local.route.push(entry);
    log(currentClient.name + ": " + item.name + " × " + fmtEntry(entry), "ok"); said.push(item.name + " " + sayEntry(entry));
  }
  for (const u of parsed.unknown) log("Nieznany asortyment: „" + u + "”", "bad");
  save(); ui();
  let speech = local.repeat || sizeAsk ? said.join(", ") : "OK";
  if (prefix && (local.repeat || sizeAsk)) speech = prefix + ", " + speech;
  if (parsed.unknown.length) speech += ". Brak asortymentu: " + parsed.unknown.join(", ");
  if (fresh.length) { commitPending = { entries: fresh, timer: null }; ui(); }
  await say(speech);
  armCommit();
}

// ---------- podział na rozmiary: pościel, prześcieradła, ręczniki ----------
// Klient zaznaczony w Klientach („rozmiary”): przy tych pozycjach podaje się kilogramy, a aplikacja dopytuje
// o liczby w rozmiarach. Sztuki = suma; na etykiecie rozmiary w kolumnie. Kolejność = kolejność w bazie (parts).
// [słowo w mowie, nazwa na etykiecie, pytanie]; przy pościeli „s…” = prześcieradła (po słowie „prześcieradła”)
const SIZE_GROUPS = [
  { re: /^posciel/, bedding: true, ex: "poszwy duże 10 małe 5 prześcieradła małe 4 duże 2 frotte 1",
    parts: [["duz", "poszwa duża", "ile poszew dużych?"], ["mal", "poszwa mała", "ile poszew małych?"],
      ["smal", "prześcieradło małe", "ile prześcieradeł małych?"], ["sduz", "prześcieradło duże", "ile prześcieradeł dużych?"], ["sfrot", "prześcieradło frotte", "ile prześcieradeł frotte?"]] },
  { re: /^przescierad/, ex: "małe 10 duże 5 frotte 2", parts: [["mal", "prześcieradło małe", "ile małych?"], ["duz", "prześcieradło duże", "ile dużych?"], ["frot", "prześcieradło frotte", "ile frotte?"]] },
  { re: /^recznik/, ex: "małe 10 duże 5 stopki 2", parts: [["mal", "ręcznik mały", "ile małych?"], ["duz", "ręcznik duży", "ile dużych?"], ["stop", "ręcznik stopka", "ile stopek?"]] },
];
const sizeGroup = name => SIZE_GROUPS.find(g => g.re.test(norm(name || ""))) || null;
const splitFor = (c, it) => !!(c && c.splitCovers && it && unitOfItem(it) === "szt_kg" && sizeGroup(it.name));
const hasParts = v => Array.isArray(v.parts) && v.parts.length >= 2;
const partNames = (name, n) => { const g = sizeGroup(name); return Array.from({ length: n }, (_, i) => g && g.parts[i] ? g.parts[i][1] : "rozmiar " + (i + 1)); };
const cap = t => t.charAt(0).toUpperCase() + t.slice(1);
let sizeAsk = null; // { client, item, kg, group, vals }
const sizeQuestion = a => a.group.parts[a.vals.findIndex(v => v == null)]?.[2] || "";
const sizeExample = g => g.ex;
function sizeEntry(c, item, kg, vals) {
  const parts = vals.map(v => Math.max(0, Math.round(v || 0)));
  const qty = parts.reduce((x, y) => x + y, 0);
  if (qty <= 0) return null;
  return { client: c.name, item: item.name, unit: "szt_kg", qty, kg: r2(kg), parts, t: Date.now() };
}
// „duże 10 małe 5”, „10 dużych”, „frotte 3”, „stopki 4”, „poszwy duże 10” -> { text bez tych słów, sizes: { duz: 10, mal: 5 } }
// Pościel (bedding): po „prześcieradła” rozmiary idą do prześcieradeł (smal, sduz, sfrot), po „poszwy” znów do poszew.
function takeSizes(t, bedding = /\bposciel/.test(t)) {
  const sizes = {}, out = [], toks = t.split(" ").filter(Boolean);
  const isNum = x => /^\d+$/.test(x || "");
  let sheet = false;
  for (let i = 0; i < toks.length; i++) {
    const w = toks[i];
    if (/^poszw/.test(w)) { sheet = false; continue; }
    if (bedding && /^przescierad/.test(w)) { sheet = true; continue; }
    const m = w.match(/^(duz|mal|frot|stop)/);
    if (!m) { out.push(w); continue; }
    let n = null;
    if (isNum(toks[i + 1])) { n = +toks[i + 1]; i++; }
    else if (isNum(out[out.length - 1])) n = +out.pop();
    if (n === null) { out.push(w); continue; }
    const key = (bedding && (sheet || m[1] === "frot") ? "s" : "") + m[1];
    sizes[key] ??= n;
  }
  return { text: out.join(" "), sizes };
}
async function answerSizes(t) {
  const a = sizeAsk;
  if (/^(nie|wroc|popraw|cofnij|anuluj|stop$)\b/.test(t)) { sizeAsk = null; ui(); log("Anulowano: " + a.item.name, "warn"); await say("Anulowano. Powtórz"); return; }
  const cv = takeSizes(wordsToDigits(t), !!a.group.bedding);
  let named = false;
  a.group.parts.forEach((pt, i) => { if (cv.sizes[pt[0]] != null) { a.vals[i] = cv.sizes[pt[0]]; named = true; } });
  const nums = (cv.text.match(/\b\d+\b/g) || []).map(Number);
  for (let i = 0; i < a.vals.length && nums.length; i++) if (a.vals[i] == null) a.vals[i] = nums.shift();
  if (named) a.vals = a.vals.map(v => v ?? 0); // „małe 10 duże 5” bez frotte = 0 frotte
  if (a.vals.some(v => v == null)) { ui(); await say(cap(sizeQuestion(a))); return; }
  sizeAsk = null;
  const entry = sizeEntry(a.client, a.item, a.kg, a.vals);
  if (!entry) { ui(); await say("Nie ma sztuk. Powtórz"); return; }
  if (commitPending) await commitNow();
  if (autoSave()) commitPending = { entries: [entry], timer: null };
  else { if (!local.routeId) local.routeId = newId(); local.route.push(entry); }
  save(); ui();
  log(entry.client + ": " + entry.item + " × " + fmtEntry(entry), "ok");
  await say(local.repeat ? entry.item + " " + sayEntry(entry) : "OK");
  armCommit();
}

// ---------- zapis od razu, bez listy do zatwierdzenia ----------
// Po powtórzeniu głosowym aplikacja czeka chwilę na „nie” / „wróć” / „popraw”.
// Jeśli nic takiego nie padnie, wpis idzie od razu do bazy (magazyn) i drukuje się etykieta.
// Bez internetu wpis czeka na urządzeniu i wyśle się sam (jak dotąd).
let commitPending = null; // { entries, timer }
const commitMs = () => Math.min(60, Math.max(1, Number(local.commitSec) || 4)) * 1000;
const autoSave = () => local.autoSave !== false;
const autoLabel = () => local.autoLabel !== false;
function armCommit() {
  if (!commitPending) return;
  clearTimeout(commitPending.timer);
  commitPending.timer = setTimeout(() => commitNow(), commitMs());
}
function holdCommit() { if (commitPending) clearTimeout(commitPending.timer); } // pedał wciśnięty: czekamy, co powie
function cancelCommit() {
  if (!commitPending) return;
  clearTimeout(commitPending.timer);
  log("Nie zapisano: " + commitPending.entries.map(e => e.client + " – " + e.item + " " + fmtEntry(e)).join("; "), "warn");
  commitPending = null; ui();
}
async function commitNow() {
  const p = commitPending; if (!p) return;
  clearTimeout(p.timer); commitPending = null; ui();
  await saveEntries(p.entries);
}
// zapis wpisów od razu na magazyn + etykieta; true, gdy poszło do bazy
async function saveEntries(entries) {
  const id = newId();
  local.pending.push({ kind: "magazyn", id, date: new Date().toISOString(), route: plain(entries) });
  save();
  const ok = await flushPending(false);
  // etykieta po zapisie, bo numer paczki nadaje serwer (bez internetu: etykieta bez numeru)
  if (autoLabel()) { const nos = packNos.get(id) || []; printEntryLabels(entries.map((e, i) => ({ ...e, ...(nos[i] || {}) }))); }
  log((ok ? "✓ Zapisano: " : "Zapisze się po powrocie internetu: ") + entries.map(e => e.client + " – " + e.item + " " + fmtEntry(e)).join("; "), ok ? "ok" : "warn");
  return ok;
}

// ---------- jednostki ----------
// "szt" (sztuki), "kg" (kilogramy) albo "szt_kg" (sztuki i kilogramy naraz).
// Wpis trasy: { unit, qty, kg } — qty to sztuki albo (dla "kg") kilogramy, kg tylko przy "szt_kg".
const unitOfItem = it => (it && (it.unit === "kg" || it.unit === "szt_kg")) ? it.unit : "szt";
const fmtNum = q => Number(q).toLocaleString("pl-PL", { maximumFractionDigits: 2 });
const fmtQty = (q, unit) => fmtNum(q) + (unit === "kg" ? " kg" : " szt.");
const partsTxt = (v, sep) => partNames(v.item ?? v.label, v.parts.length).map((n, i) => n + " " + fmtNum(v.parts[i])).join(sep);
const fmtEntry = v => hasParts(v) ? fmtQty(v.kg, "kg") + " · " + partsTxt(v, ", ") + " (" + fmtQty(v.qty, "szt") + ")"
  : v.m2 ? fmtQty(v.qty, "szt") + " · " + fmtNum(v.m2) + " m²" + (v.kg ? " · " + fmtQty(v.kg, "kg") : "")
  : v.unit === "szt_kg" ? fmtQty(v.qty, "szt") + " · " + fmtQty(v.kg, "kg") : fmtQty(v.qty, v.unit);
const sayEntry = v => v.m2 ? fmtNum(v.qty) + " sztuk, " + fmtNum(v.m2) + " metrów kwadratowych" : hasParts(v) ? fmtNum(v.kg) + " kilogramów, " + partsTxt(v, ", ")
  : v.unit === "szt_kg" ? fmtNum(v.qty) + " sztuk, " + fmtNum(v.kg) + " kilogramów" : fmtNum(v.qty) + (v.unit === "kg" ? " kilogramów" : "");
const r2 = x => Math.round(x * 100) / 100;
// liczby z wypowiedzi -> wpis; sztuki w całości, kilogramy z dokładnością do 0,01
function resolveQty(item, qtys) {
  const unit = unitOfItem(item);
  if (!qtys.length) return { missing: unit === "szt_kg" ? "podaj sztuki i kilogramy" : "podaj ilość" };
  if (unit === "szt_kg") {
    let pcs = qtys.find(q => q.unit === "szt"), kg = qtys.find(q => q.unit === "kg");
    const bare = qtys.filter(q => !q.unit);
    if (!pcs && bare.length) pcs = bare.shift();
    if (!kg && bare.length) kg = bare.shift();
    if (!pcs || !kg) return { missing: !pcs ? "podaj też liczbę sztuk" : "podaj też kilogramy" };
    const p = Math.round(pcs.n), k = r2(kg.n);
    if (!p || !k) return { missing: "podaj ilość" };
    return { unit, qty: p, kg: k };
  }
  const q = qtys.find(x => x.unit === unit) || qtys[0];
  const n = unit === "kg" ? r2(q.n) : Math.round(q.n);
  if (!n) return { missing: "podaj ilość" };
  return { unit, qty: n };
}

// ---------- summary & sending ----------
// dodaje wpis do sumy { unit, qty, kg } pod kluczem asortyment+jednostka
function addTo(map, label, r) {
  const unit = r.unit || "szt", key = label + "\u0000" + unit;
  const cur = map.get(key) || { label, unit, qty: 0, kg: 0, days: new Set() };
  cur.qty = r2(cur.qty + r.qty); cur.kg = r2(cur.kg + (r.kg || 0));
  if (r.m2) cur.m2 = r2((cur.m2 || 0) + r.m2);
  if ("val" in r) { cur.val = r2((cur.val || 0) + (r.val ?? 0)); if (r.val == null) cur.miss = true; }
  if (r.date) cur.days.add(dk(r.date));
  map.set(key, cur);
}
// klient -> (asortyment+jednostka) -> { label, unit, qty, kg }
function grouped(route) {
  const m = new Map();
  for (const r of route) {
    if (!m.has(r.client)) m.set(r.client, new Map());
    addTo(m.get(r.client), r.item, r);
  }
  return m;
}
function summaryText(route) {
  let s = "";
  for (const [c, items] of grouped(route)) { s += c + "\n"; for (const v of items.values()) s += "  - " + v.label + ": " + fmtEntry(v) + "\n"; }
  return s;
}
// lista wpisów bieżącej trasy (panel po prawej): klient, a pod nim wpisy z przyciskiem usunięcia
function renderSummary() {
  if (!local.route.length) { $("#summary").innerHTML = "Brak wpisów."; return; }
  const byClient = new Map();
  local.route.forEach((r, i) => { if (!byClient.has(r.client)) byClient.set(r.client, []); byClient.get(r.client).push(i); });
  let h = "";
  for (const [c, idx] of byClient) {
    h += `<div class='rClient'>${esc(c)}</div>`;
    for (const i of idx) { const r = local.route[i]; h += `<div class='rRow'><span class='nm'>${esc(r.item)}</span><span class='q'>${fmtEntry(r)}</span><button data-del='${i}' aria-label='Usuń wpis' title='Usuń wpis'>✕</button></div>`; }
  }
  const pcs = local.route.reduce((a, r) => a + (r.unit === "kg" ? 0 : r.qty), 0);
  const kg = local.route.reduce((a, r) => a + (r.unit === "kg" ? r.qty : r.unit === "szt_kg" ? r.kg || 0 : 0), 0);
  h += `<div class='rTotal'>Klientów: <b>${byClient.size}</b> · wpisów: <b>${local.route.length}</b>${pcs ? " · " + fmtQty(r2(pcs), "szt") : ""}${kg ? " · " + fmtQty(r2(kg), "kg") : ""}</div>`;
  $("#summary").innerHTML = h;
  $("#summary").querySelectorAll("[data-del]").forEach(b => b.onclick = async () => {
    const r = local.route[+b.dataset.del]; if (!r) return;
    if (!await bigYes(`Usunąć z listy: ${r.client} – ${r.item} ${fmtEntry(r)}?`)) return;
    local.route.splice(+b.dataset.del, 1); if (!local.route.length) local.routeId = null;
    save(); log("Usunięto: " + r.client + " – " + r.item + " " + fmtEntry(r), "warn"); ui();
  });
}
function renderBanner() {
  const b = $("#banner");
  if (noAccess) {
    b.innerHTML = `<div class="banner err">Twoje konto nie ma dostępu do trasy pralni. Poproś administratora o uprawnienie albo <a href="/">wróć do wyboru aplikacji</a>.</div>`;
    return;
  }
  if (loggedOut) {
    const waiting = local.pending.length ? " Niewysłane wpisy czekają na tym urządzeniu i wyślą się po zalogowaniu." : "";
    b.innerHTML = `<div class="banner err">Sesja wygasła. <a href="/login?powrot=/pralnia">Zaloguj się ponownie</a>.${waiting}</div>`;
    return;
  }
  if (local.pending.length) {
    const n = local.pending.length;
    b.innerHTML = `<div class="banner err">${n === 1 ? "1 wpis czeka" : n + (n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? " wpisy czekają" : " wpisów czeka")} na wysłanie (brak zasięgu lub błąd poczty). <button class="btn" id="retry">Wyślij teraz</button></div>`;
    $("#retry").onclick = () => flushPending(true);
    return;
  }
  b.innerHTML = "";
}
// numery paczek nadane przez serwer (id partii -> numery w kolejności wpisów)
const packNos = new Map();
// wysyła zaległe wpisy (partie na magazyn i trasy kierowcy); true, gdy wszystko poszło
async function flushPending(verbose) {
  let ok = true;
  for (const p of [...local.pending]) {
    try {
      if (p.kind === "magazyn") { const r = await api("magazyn", { method: "POST", body: { id: p.id, entries: p.route } }); if (r && r.packages) packNos.set(p.id, r.labels || r.packages.map(no => ({ no }))); }
      else await api("trasy", { method: "POST", body: p });
      local.pending = local.pending.filter(x => x.id !== p.id); save();
      log(p.kind === "magazyn" ? "Zapisano na magazynie" : "Wysłano podsumowanie trasy", "ok");
    } catch (e) {
      ok = false;
      if (e.status === 400) { local.pending = local.pending.filter(x => x.id !== p.id); save(); }
      // paczka zabrana już inną trasą: trasa wraca do kierowcy, żeby ją poprawił
      if (e.status === 409 && p.kind !== "magazyn") {
        local.pending = local.pending.filter(x => x.id !== p.id);
        local.drv.route = [...(p.route || []), ...local.drv.route]; local.drv.routeId = local.drv.routeId || p.id;
        save(); renderDrive(); bigAlert("⚠ " + e.message);
      }
      // trasa zapisana, nie poszedł tylko mail — pranie już zeszło z magazynu na serwerze
      if (e.data?.saved && !p.saved) { p.saved = true; save(); }
      if (verbose) log("Nie wysłano: " + e.message, "bad");
    }
  }
  renderBanner(); loadHistory(); loadStock();
  return ok;
}
// model telefonu (Chrome na Androidzie podaje go tylko przez userAgentData)
async function deviceHints() {
  try {
    const d = navigator.userAgentData;
    if (!d || !d.getHighEntropyValues) return undefined;
    const v = await d.getHighEntropyValues(["model", "platformVersion"]);
    return { model: v.model || undefined, platform: v.platform || undefined, platformVersion: v.platformVersion || undefined };
  } catch (e) { return undefined; }
}
const plain = list => list.map(({ client, item, qty, unit, kg, parts, big, small, pkg, len, wid, m2 }) => {
  const p = Array.isArray(parts) && parts.length >= 2 ? parts : big != null && small != null ? [big, small] : null; // big/small: stary zapis pościeli
  return { client, item, qty, unit: unit || "szt", ...(unit === "szt_kg" ? { kg } : {}), ...(p && unit === "szt_kg" ? { parts: p } : {}), ...(pkg ? { pkg } : {}), ...(len && wid ? { len, wid } : {}), ...(m2 ? { m2 } : {}) };
});
// zapis wypranego prania na magazyn
async function finishRoute(spoken) {
  if (!local.route.length) { if (spoken) await say("Lista jest pusta"); else bigAsk("Lista jest pusta.", { no: null }); return; }
  if (!spoken && !(await bigAsk("Zapisać wyprane pranie na magazyn?", { yes: "✓ Zapisz na magazyn" }))) return;
  stop();
  local.pending.push({ kind: "magazyn", id: local.routeId || newId(), date: new Date().toISOString(), route: plain(local.route) });
  local.route = []; local.routeId = null; mode = "client"; currentClient = null; save(); ui();
  const ok = await flushPending(true);
  const msg = ok ? "Zapisano na magazynie." : "Nie udało się zapisać, spróbuję ponownie.";
  if (spoken) await say(msg, { thenListen: false });
  else { log(msg, ok ? "ok" : "bad"); bigAsk((ok ? "✓ " : "⚠ ") + msg, { no: null, autoClose: ok ? 2500 : 0 }); }
}
// duże okno na środku ekranu zamiast małego komunikatu przeglądarki.
// noLabel = null pokazuje tylko jeden przycisk; autoClose (ms) zamyka samo.
// okna idą po kolei (drugie czeka, aż zamknie się pierwsze)
let bigQueue = Promise.resolve();
function bigAsk(text, opts = {}) {
  const p = bigQueue.then(() => showBig(text, opts));
  bigQueue = p.catch(() => {});
  return p;
}
const bigAlert = text => bigAsk(text, { no: null });
const bigYes = text => bigAsk(text, { yes: "Tak", no: "Anuluj" });
function showBig(text, { yes = "OK", no = "Anuluj", autoClose = 0 } = {}) {
  return new Promise(resolve => {
    const dlg = $("#bigDlg");
    $("#bigText").textContent = text;
    $("#bigYes").textContent = yes;
    $("#bigNo").hidden = !no; $("#bigNo").textContent = no || "";
    $("#bigBtns").classList.toggle("one", !no);
    let done = false, timer = 0;
    const finish = v => { if (done) return; done = true; clearTimeout(timer); dlg.close(); resolve(v); };
    $("#bigYes").onclick = () => finish(true);
    $("#bigNo").onclick = () => finish(false);
    dlg.oncancel = () => finish(false);
    dlg.showModal(); $("#bigYes").focus();
    if (autoClose) timer = setTimeout(() => finish(true), autoClose);
  });
}
// okienko z polem tekstowym zamiast window.prompt — działa z klawiaturą ekranową
function ask(text, value = "", { password = false } = {}) {
  return new Promise(resolve => {
    const dlg = $("#askDlg"), inp = $("#askInput");
    $("#askText").textContent = text;
    inp.type = password ? "password" : "text"; inp.value = value ?? "";
    let done = false;
    const finish = v => { if (done) return; done = true; dlg.close(); resolve(v); };
    $("#askOk").onclick = () => finish(inp.value);
    $("#askCancel").onclick = () => finish(null);
    inp.onkeydown = e => { if (e.key === "Enter") { e.preventDefault(); finish(inp.value); } };
    // Esc; nie „close”, bo to zdarzenie przychodzi później i zamknęłoby następne pytanie
    dlg.oncancel = () => finish(null);
    dlg.showModal(); inp.focus(); try { inp.select(); } catch (e) {}
  });
}
// usunięcie całej trasy (np. testowej) — tylko administrator
async function deleteRoute(id, label) {
  const pass = await ask(`Usunąć całą trasę ${label}? Tego nie da się cofnąć.\nPodaj hasło usuwania:`, "", { password: true });
  if (pass === null) return false;
  try { await api("trasy?id=" + encodeURIComponent(id), { method: "DELETE", headers: { "X-Haslo-Usuniecia": pass.trim() } }); }
  catch (e) { bigAlert("Nie usunięto: " + e.message); return false; }
  loadHistory();
  if (document.querySelector("#grafik.on")) loadGrafik();
  return true;
}
async function loadHistory() {
  if (!local.canManage) return;
  const ul = $("#history");
  let list;
  try { list = await api("trasy"); } catch (e) { ul.innerHTML = `<li class='small'>Nie można pobrać: ${esc(e.message)}</li>`; return; }
  ul.innerHTML = list.length ? "" : "<li class='small'>Brak.</li>";
  for (const h of list) {
    const li = document.createElement("li");
    li.innerHTML = `<span>${new Date(h.date).toLocaleString("pl-PL", { dateStyle: "short", timeStyle: "short" })} · <b>${esc(h.worker || "—")}</b>${h.line ? " · trasa " + esc(h.line) : ""}<br><span class='small'>${h.clients} klientów${h.total ? ", " + fmtQty(h.total, "szt") : ""}${h.totalKg ? ", " + fmtQty(h.totalKg, "kg") : ""} ${h.mailedAt ? "· mail wysłany" : "· <span class='bad'>mail niewysłany</span>"}</span></span><span class='row'><button class='btn' data-r>Wyślij ponownie</button>${local.isAdmin ? "<button class='btn del' data-x>Usuń</button>" : ""}</span>`;
    if (local.isAdmin) li.querySelector("[data-x]").onclick = () => deleteRoute(h.id, new Date(h.date).toLocaleString("pl-PL", { dateStyle: "short", timeStyle: "short" }) + " · " + (h.worker || "—"));
    li.querySelector("[data-r]").onclick = async () => {
      try { await api("trasy", { method: "POST", body: { id: h.id, resend: true } }); bigAlert("Wysłano ponownie."); }
      catch (e) { bigAlert(e.message); }
      loadHistory();
    };
    ul.append(li);
  }
}

// ---------- controls ----------
function start() {
  if (!SR) { bigAlert("Ta przeglądarka nie obsługuje rozpoznawania mowy. Użyj Chrome na Androidzie lub Safari na iPhonie. Możesz też wpisywać tekst ręcznie."); return; }
  if (!rec) rec = setupRec();
  running = true; ui();
  say(mode === "client" ? "Podaj klienta" : "Podaj asortyment");
}
function stop() { running = false; try { rec && rec.abort(); } catch (e) {} ui(); }
$("#mic").onclick = () => { if (!local.ptt) running ? stop() : start(); };

// ---------- trzymaj i mów (pedał nożny / przycisk) ----------
// Program słucha tylko wtedy, gdy wciśnięty jest przypisany klawisz (np. pedał USB ustawiony na F9)
// albo przytrzymany palcem duży przycisk na ekranie. Po puszczeniu przetwarza to, co usłyszał.
// Ustawienie i klawisz są zapamiętane w tej przeglądarce (na tym komputerze).
const keyName = k => !k ? "" : k.code === "Space" ? "Spacja" : (k.key && k.key.length === 1 ? k.key.toUpperCase() : (k.key || k.code));
function setupPttRec() {
  const r = new SR(); r.lang = "pl-PL"; r.interimResults = true; r.continuous = true; r.maxAlternatives = 3;
  r.onaudiostart = () => { pttLive = true; ui(); };
  r.onresult = e => {
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const res = e.results[i];
      if (res.isFinal) { pttParts.push([...res].map(a => a.transcript)); pttInterim = null; }
      else pttInterim = [res[0].transcript];
    }
    const shown = pttParts.map(p => p[0]).concat(pttInterim || []).join(" … ");
    if (shown) $("#heard").textContent = "„" + shown + "”";
  };
  r.onerror = e => {
    if (e.error === "not-allowed" || e.error === "service-not-allowed") { pttHeld = false; log("Brak dostępu do mikrofonu. Zezwól w ustawieniach przeglądarki.", "bad"); }
  };
  r.onend = () => {
    pttBusy = false; pttLive = false;
    if (pttHeld) { try { r.start(); pttBusy = true; } catch (e) {} ui(); return; } // przeglądarka sama przerwała, a pedał wciąż wciśnięty
    ui(); pttProcess();
  };
  return r;
}
function pttDown() {
  if (pttHeld) return;
  if (!SR) { bigAlert("Ta przeglądarka nie obsługuje rozpoznawania mowy. Użyj Chrome."); return; }
  if (running) stop();
  holdCommit();
  if ("speechSynthesis" in window) speechSynthesis.cancel();
  speaking = false;
  if (!pttRec) pttRec = setupPttRec();
  pttHeld = true; pttLive = false; pttParts = []; pttInterim = null;
  $("#heard").textContent = "";
  if (!pttBusy) { try { pttRec.start(); pttBusy = true; } catch (e) {} }
  ui();
}
function pttUp() {
  if (!pttHeld) return;
  pttHeld = false; ui();
  try { pttRec.stop(); } catch (e) { pttBusy = false; pttProcess(); } // stop() oddaje jeszcze to, co zostało powiedziane do puszczenia
}
async function pttProcess() {
  const parts = pttParts.length ? pttParts : (pttInterim ? [pttInterim] : []);
  pttParts = []; pttInterim = null;
  if (!parts.length) { armCommit(); log("Nic nie usłyszałem – trzymaj przycisk, mów, a puść dopiero po ostatnim słowie.", "warn"); return; }
  // wszystko powiedziane przy jednym wciśnięciu pedału to jedno zdanie (np. „Hotel Pod Lipami, 8 kilo, 20 sztuk”)
  if (!pttHeld) await handle([parts.map(p => p[0]).join(" ")]);
}
const isPttKey = e => local.ptt && local.pttKey && (e.code ? e.code === local.pttKey.code : e.key === local.pttKey.key);
const voiceVisible = () => $("#magazyn").classList.contains("on") && !$("#voiceBox").hidden && local.canStock !== false;
document.addEventListener("keydown", e => {
  if (pttAssigning) {
    if (e.key === "Escape") { pttAssigning = false; renderPttSettings(); return; }
    e.preventDefault(); e.stopPropagation();
    local.pttKey = { code: e.code || "", key: e.key || "" }; pttAssigning = false; savePrefs(); renderPttSettings(); ui();
    return;
  }
  if (!isPttKey(e) || !voiceVisible()) return;
  e.preventDefault(); e.stopPropagation();
  if (!e.repeat) pttDown();
}, true);
document.addEventListener("keyup", e => {
  if (!isPttKey(e) || !pttHeld) return;
  e.preventDefault(); e.stopPropagation(); pttUp();
}, true);
window.addEventListener("blur", pttUp); // np. okno straciło fokus z wciśniętym pedałem
// przytrzymanie dużego przycisku na ekranie dotykowym
$("#mic").addEventListener("pointerdown", e => { if (!local.ptt) return; e.preventDefault(); try { $("#mic").setPointerCapture(e.pointerId); } catch (x) {} pttDown(); });
["pointerup", "pointercancel", "lostpointercapture"].forEach(ev => $("#mic").addEventListener(ev, () => { if (local.ptt) pttUp(); }));
$("#mic").addEventListener("contextmenu", e => { if (local.ptt) e.preventDefault(); });
function renderPttSettings() {
  $("#sPtt").checked = !!local.ptt;
  $("#pttKeyRow").hidden = !local.ptt;
  $("#pttAssign").textContent = pttAssigning ? "Wciśnij teraz pedał… (Esc – anuluj)" : local.pttKey ? "Zmień przycisk" : "Przypisz przycisk";
  $("#pttAssign").classList.toggle("pulse", pttAssigning);
  $("#pttKeyName").innerHTML = local.pttKey ? "Przypisany przycisk: <b>" + esc(keyName(local.pttKey)) + "</b>" : "Nie przypisano jeszcze pedału. Duży przycisk na ekranie działa i bez niego.";
  $("#pttClear").hidden = !local.pttKey;
  $("#pttWarn").hidden = !(local.pttKey && local.pttKey.key && local.pttKey.key.length === 1);
}
$("#sPtt").onchange = e => { local.ptt = e.target.checked; if (local.ptt && running) stop(); if (!local.ptt) pttUp(); savePrefs(); renderPttSettings(); ui(); };
$("#pttAssign").onclick = () => { pttAssigning = !pttAssigning; renderPttSettings(); };
$("#pttClear").onclick = () => { local.pttKey = null; savePrefs(); renderPttSettings(); ui(); };
renderPttSettings();
$("#typedGo").onclick = () => { const v = $("#typed").value.trim(); if (v) { $("#typed").value = ""; handle(v); } };
$("#typed").onkeydown = e => { if (e.key === "Enter") $("#typedGo").click(); };
$("#sendNow").onclick = () => finishRoute(false);
$("#histRefresh").onclick = loadHistory;

document.querySelectorAll("nav button[data-tab]").forEach(b => b.onclick = () => {
  document.querySelectorAll("nav button[data-tab]").forEach(x => x.classList.toggle("on", x === b));
  document.querySelectorAll("section").forEach(s => s.classList.toggle("on", s.id === b.dataset.tab));
  if (b.dataset.tab === "klienci" || b.dataset.tab === "asort") loadCatalog();
  if (b.dataset.tab === "grafik") loadGrafik();
  if (b.dataset.tab === "obecnosc") loadObec();
  if (b.dataset.tab === "cennik") loadCennik();
  if (b.dataset.tab === "magazyn" || b.dataset.tab === "trasa") { loadStock(); loadPickups(); }
});

// ---------- geolokalizacja klientów ----------
// Pracownik stojący u klienta zapisuje GPS telefonu jako miejsce dostawy (do planowania trasy kierowcy).
// Zapisać może każdy pracownik pralni; usunąć zapisaną lokalizację – tylko administrator.
const mapUrl = l => "https://www.google.com/maps/search/?api=1&query=" + l.lat + "," + l.lng;
const navUrl = l => "https://www.google.com/maps/dir/?api=1&destination=" + l.lat + "," + l.lng;
const geoBusy = new Set();
function locText(l) {
  const when = l.at ? new Date(l.at).toLocaleDateString("pl-PL") : "";
  return `📍 ${l.lat.toFixed(6)}, ${l.lng.toFixed(6)}${l.accuracy != null ? " · ±" + Math.round(l.accuracy) + " m" : ""}` +
    `<br>zapisano ${esc(when)}${l.by ? " · " + esc(l.by) : ""} · <a href="${mapUrl(l)}" target="_blank" rel="noopener">Mapa</a> · <a href="${navUrl(l)}" target="_blank" rel="noopener">Nawiguj</a>`;
}
function currentPosition() {
  return new Promise((resolve, reject) => {
    if (!("geolocation" in navigator)) return reject(new Error("Ten telefon albo przeglądarka nie udostępnia lokalizacji."));
    navigator.geolocation.getCurrentPosition(resolve, err => reject(new Error(
      err.code === 1 ? "Brak zgody na lokalizację. Zezwól tej stronie na dostęp do lokalizacji w ustawieniach przeglądarki i spróbuj ponownie." :
      err.code === 3 ? "Telefon nie ustalił położenia na czas. Wyjdź na zewnątrz albo włącz GPS i spróbuj ponownie." :
      "Nie udało się ustalić położenia. Sprawdź, czy lokalizacja (GPS) jest włączona.")),
      { enableHighAccuracy: true, timeout: 30000, maximumAge: 0 });
  });
}
async function captureLocation(clientId) {
  const c = cat().clients.find(x => x.id === clientId);
  if (!c || geoBusy.has(clientId)) return;
  if (c.location && !await bigYes(`„${c.name}” ma już zapisaną lokalizację. Zastąpić ją miejscem, w którym teraz jesteś?`)) return;
  geoBusy.add(clientId); renderClientGeo(); renderList("c");
  try {
    const pos = await currentPosition();
    const { latitude: lat, longitude: lng, accuracy } = pos.coords;
    if (accuracy > 150 && !await bigYes(`Telefon podaje położenie z dokładnością tylko ±${Math.round(accuracy)} m. Zapisać mimo to?\n\nLepiej wyjść na zewnątrz, włączyć GPS i spróbować ponownie.`)) return;
    const d = await api("lokalizacja", { method: "PUT", body: { clientId, lat, lng, accuracy } });
    c.location = d.location; save();
    log("Zapisano lokalizację: " + c.name + (accuracy ? " (±" + Math.round(accuracy) + " m)" : ""), "ok");
  } catch (e) {
    bigAlert("Nie zapisano lokalizacji: " + e.message);
    if (e.status === 404) await loadCatalog();
  } finally { geoBusy.delete(clientId); renderClientGeo(); renderList("c"); }
}
async function clearLocation(clientId) {
  const c = cat().clients.find(x => x.id === clientId);
  if (!c || !await bigYes(`Usunąć zapisaną lokalizację klienta „${c.name}”?`)) return;
  try { await api("lokalizacja?clientId=" + encodeURIComponent(clientId), { method: "DELETE" }); c.location = null; save(); }
  catch (e) { bigAlert("Nie usunięto: " + e.message); }
  renderClientGeo(); renderList("c");
}
const geoButton = (id, has) => `<button class='btn' data-g ${geoBusy.has(id) ? "disabled" : ""}>${geoBusy.has(id) ? "⏳ Ustalam położenie…" : has ? "📍 Pobierz ponownie" : "📍 Pobierz dane geolokalizacji"}</button>`;
// w zakładce Trasa: lokalizacja klienta, którego właśnie podano
// kierowca widzi tylko nawigację do zapisanego miejsca klienta (lokalizację zapisuje kierownik w zakładce Klienci)
function renderClientGeo() {
  const box = $("#dGeo");
  const c = drv.client && cat().clients.find(x => x.id === drv.client.id);
  box.hidden = !c || !c.location;
  box.innerHTML = c && c.location ? `<a class='btn' style='text-decoration:none' href='${navUrl(c.location)}' target='_blank' rel='noopener'>🧭 Nawiguj do klienta</a>` : "";
}

// shared catalog lists
const listKey = kind => kind === "c" ? "clients" : "items";
function renderList(kind) {
  const arr = cat()[listKey(kind)];
  const ul = $("#" + kind + "List"); ul.innerHTML = "";
  $("#" + kind + "Count").textContent = arr.length;
  [...arr].sort((a, b) => a.name.localeCompare(b.name, "pl")).forEach(x => {
    const li = document.createElement("li");
    // asortyment: tylko nazwa i sposób rozliczenia; zmieniać i usuwać go może tylko administrator
    const bill = kind === "a" ? (local.isAdmin
      ? `<label class='row small' style='gap:6px'>rozliczany w <select data-u style='width:auto'>${["szt", "kg", "m2"].map(f => `<option value='${f}' ${billOf(x) === f ? "selected" : ""}>${BILL_IN[f]}</option>`).join("")}</select></label>`
      : `<span class='small'>rozliczany w ${BILL_IN[billOf(x)]}</span>`) : "";
    const canEdit = kind === "c" || local.isAdmin;
    const covers = kind === "c" ? `<label class='row small' style='gap:6px;cursor:pointer' title='Pościel: poszwy duże i małe; prześcieradła: małe, duże, frotte; ręczniki: małe, duże, stopki'><input type='checkbox' data-cv style='width:20px;height:20px' ${x.splitCovers ? "checked" : ""}> rozmiary: pościel, prześcieradła, ręczniki</label>` : "";
    const geo = kind === "c" ? `<br><span class='small'>📞 ${x.phones?.length ? x.phones.map(fmtPhone).map(esc).join(", ") : "brak telefonu"}</span><br><span class='small'>✉️ ${x.email ? esc(x.email) : "brak e-maila"}</span><br><span class='small'>${x.location ? locText(x.location) : "📍 brak lokalizacji"}</span>` : "";
    const geoBtns = kind === "c" ? `<select data-line title='Trasa kierowcy' ${local.isAdmin ? "" : "disabled"}>${lineOptions(x.lineId)}</select>` + (local.isAdmin ? `<button class='btn' data-p>Cennik</button>` : "") + geoButton(x.id, !!x.location) + (x.location ? "<button class='btn del' data-gx>Usuń lokalizację</button>" : "") : "";
    li.innerHTML = `<span><b>${esc(x.name)}</b>${geo}</span><span class='row' style='justify-content:flex-end'>${covers}${geoBtns}${bill}${canEdit ? "<button class='btn' data-e>Edytuj</button><button class='btn del' data-d>Usuń</button>" : ""}</span>`;
    const pb = li.querySelector("[data-p]");
    if (pb) pb.onclick = () => { pc.client = x.id; document.querySelector("nav button[data-tab=cennik]").click(); };
    const gb = li.querySelector("[data-g]"); if (gb) gb.onclick = () => captureLocation(x.id);
    const gx = li.querySelector("[data-gx]"); if (gx) gx.onclick = () => clearLocation(x.id);
    const ls = li.querySelector("[data-line]");
    if (ls && local.isAdmin) ls.onchange = () => changeCatalog({ method: "PUT", body: { id: x.id, name: x.name, lineId: ls.value || null } });
    const cvb = li.querySelector("[data-cv]");
    if (cvb) cvb.onchange = () => changeCatalog({ method: "PUT", body: { id: x.id, name: x.name, splitCovers: cvb.checked } });
    const ub = li.querySelector("[data-u]");
    if (ub) ub.onchange = () => changeCatalog({ method: "PUT", body: { id: x.id, name: x.name, billKg: ub.value === "kg", billM2: ub.value === "m2" } });
    if (!canEdit) { ul.append(li); return; }
    li.querySelector("[data-d]").onclick = async () => {
      if (await bigYes("Usunąć „" + x.name + "”?")) changeCatalog({ method: "DELETE", query: "?id=" + encodeURIComponent(x.id) });
    };
    li.querySelector("[data-e]").onclick = async () => {
      const n = await ask("Nazwa:", x.name); if (n === null) return;
      const body = { id: x.id, name: n.trim() || x.name };
      if (kind === "c") {
        const ph = await ask("Telefony (po przecinku) – z nich klient wysyła SMS o odbiór prania:", (x.phones || []).map(fmtPhone).join(", ")); if (ph === null) return;
        body.phones = splitList(ph);
        const em = await ask("E-mail:", x.email || ""); if (em === null) return;
        body.email = em.trim();
      }
      changeCatalog({ method: "PUT", body });
    };
    ul.append(li);
  });
}
function addFrom(kind) {
  const n = $("#" + kind + "Name").value.trim(); if (!n) return;
  const body = { kind: listKey(kind), name: n };
  if (kind === "a") { const b = $("#aBill").value; body.billKg = b === "kg"; body.billM2 = b === "m2"; $("#aBill").value = "szt"; }
  if (kind === "c") {
    body.email = $("#cEmail").value.trim(); $("#cEmail").value = "";
    body.phones = splitList($("#cPhone").value); $("#cPhone").value = "";
    if (local.isAdmin) body.lineId = $("#cLine").value || null;
  }
  changeCatalog({ method: "POST", body });
  $("#" + kind + "Name").value = "";
}
$("#cAdd").onclick = () => addFrom("c"); $("#aAdd").onclick = () => addFrom("a");

// settings
$("#sRepeat").checked = local.repeat !== false;
$("#sRepeat").onchange = e => { local.repeat = e.target.checked; savePrefs(); };

// ---------- grafik klientów (administrator) ----------
// Zwykły pracownik tylko zapisuje trasę. Kierownik pralni dodatkowo prowadzi klientów,
// asortyment, historię i grafik (bez cen). Cennik i wartości widzi tylko administrator.
let firstShow = true;
// fresh: uprawnienia właśnie przyszły z serwera (a nie z pamięci urządzenia)
function showAdmin(fresh = false) {
  $("#navGrafik").style.display = local.canManage ? "" : "none";
  // lista obecności: pracownicy pralni i kierownik (sam kierowca nie)
  $("#navObec").style.display = local.canManage || local.canStock !== false ? "" : "none";
  document.querySelectorAll(".managerOnly").forEach(el => { el.style.display = local.canManage ? "" : "none"; });
  document.querySelectorAll(".adminOnly").forEach(el => { el.style.display = local.isAdmin ? "" : "none"; });
  document.querySelectorAll(".notAdmin").forEach(el => { el.style.display = local.isAdmin ? "none" : ""; });
  document.querySelectorAll(".driverOnly").forEach(el => { el.style.display = local.canDrive ? "" : "none"; });
  // sam kierowca nie wpisuje prania na magazyn — nie widzi tej zakładki
  document.querySelectorAll(".stockOnly").forEach(el => { el.style.display = local.canStock === false ? "none" : ""; });
  const on = document.querySelector("nav button[data-tab].on");
  if (on && on.style.display === "none") document.querySelector(`nav button[data-tab=${local.canStock === false ? "trasa" : "magazyn"}]`).click();
  // sam kierowca (bez kierowania pralnią) zaczyna od trasy
  if (!fresh || !firstShow) return;
  firstShow = false;
  if (local.canDrive && !local.canManage && on?.dataset.tab === "magazyn") document.querySelector("nav button[data-tab=trasa]").click();
}
const dk = d => { const x = new Date(d); return x.getFullYear() + "-" + String(x.getMonth() + 1).padStart(2, "0") + "-" + String(x.getDate()).padStart(2, "0"); };
const g = { year: new Date().getFullYear(), month: new Date().getMonth(), rows: [], client: "", selected: dk(new Date()) };

async function loadGrafik() {
  const from = new Date(g.year, g.month, 1), to = new Date(g.year, g.month + 1, 1);
  try { g.rows = await api(`grafik?od=${from.toISOString()}&do=${to.toISOString()}`); }
  catch (e) { $("#gNote").textContent = "Nie można pobrać grafiku: " + e.message; g.rows = []; }
  // ceny pobiera tylko administrator; kierownik pralni widzi same ilości
  if (local.isAdmin) { try { setPrices(await api("cennik")); } catch (e) { setPrices([]); } } else setPrices([]);
  for (const r of g.rows) r.val = rowValue(r);
  const names = new Set([...cat().clients.map(c => c.name), ...g.rows.map(r => r.client)]);
  const list = [...names].sort((a, b) => a.localeCompare(b, "pl"));
  // "*" = wszyscy klienci razem
  if (!g.client || (g.client !== "*" && !names.has(g.client))) g.client = list.find(n => g.rows.some(r => r.client === n)) || list[0] || "*";
  $("#gClient").innerHTML = `<option value="*">— Wszyscy klienci —</option>` + list.map(n => {
    const has = g.rows.some(r => r.client === n);
    return `<option value="${esc(n)}">${esc(n)}${has ? "" : " (brak dostaw w tym miesiącu)"}</option>`;
  }).join("");
  $("#gClient").value = g.client;
  renderGrafik();
}
// asortyment -> { label, unit, qty, kg, days }, z rozróżnieniem jednostek
function sumItems(rows) {
  const m = new Map();
  for (const r of rows) addTo(m, r.item, r);
  return [...m.values()];
}
function renderGrafik() {
  $("#gMonth").textContent = new Date(g.year, g.month, 1).toLocaleDateString("pl-PL", { month: "long", year: "numeric" });
  const rows = g.client === "*" ? g.rows : g.rows.filter(r => r.client === g.client);
  const byDay = {};
  for (const r of rows) (byDay[dk(r.date)] ||= []).push(r);
  const lead = (new Date(g.year, g.month, 1).getDay() + 6) % 7;
  const days = new Date(g.year, g.month + 1, 0).getDate();
  const today = dk(new Date());
  let html = ["pn", "wt", "śr", "cz", "pt", "sb", "nd"].map(d => `<div class="dow">${d}</div>`).join("");
  for (let i = 0; i < lead; i++) html += `<div class="day out"></div>`;
  for (let d = 1; d <= days; d++) {
    const key = dk(new Date(g.year, g.month, d));
    const items = sumItems(byDay[key] || []);
    const shown = items.slice(0, 3).map(i => `<span class="it">${esc(i.label)} ${fmtEntry(i)}</span>`).join("");
    html += `<button class="day${items.length ? " has" : ""}${key === today ? " today" : ""}${key === g.selected ? " sel" : ""}" data-day="${key}">
      <span class="d">${d}</span>${shown}${items.length > 3 ? `<span class="more">+${items.length - 3} więcej</span>` : ""}${items.length ? `<span class="dot">●</span>` : ""}</button>`;
  }
  $("#gCal").innerHTML = html;
  $("#gCal").querySelectorAll("[data-day]").forEach(b => b.onclick = () => {
    g.selected = b.dataset.day;
    $("#gCal").querySelectorAll(".day.sel").forEach(x => x.classList.remove("sel")); b.classList.add("sel");
    renderGDay(byDay); openDay();
  });
  g.byDay = byDay;
  renderGClientSum(rows); renderGAll();
}
function renderGDay(byDay) {
  const [y, m, d] = g.selected.split("-").map(Number);
  const inMonth = y === g.year && m - 1 === g.month;
  $("#gDayTitle").textContent = (g.client === "*" ? "Wszyscy klienci" : g.client) + " · " + new Date(y, m - 1, d).toLocaleDateString("pl-PL", { weekday: "long", day: "numeric", month: "long" });
  const rows = inMonth ? (byDay[g.selected] || []) : [];
  if (!rows.length) { $("#gDay").innerHTML = "<p class='small'>Tego dnia nic nie zawieziono" + (g.client === "*" ? "." : " do tego klienta.") + "</p>"; return; }
  if (g.client === "*") {
    // wszyscy klienci: według asortymentu, pod spodem klienci
    // lista tras tego dnia (do usunięcia testowych)
    const seen = new Map();
    for (const r of rows) if (!seen.has(r.routeId)) seen.set(r.routeId, r);
    let t = "<h2 style='margin-top:16px'>Trasy tego dnia</h2><table>";
    for (const r of seen.values()) {
      const when = new Date(r.date).toLocaleTimeString("pl-PL", { hour: "2-digit", minute: "2-digit" });
      t += `<tr><td class='small'>Trasa ${when} · ${esc(r.worker || "—")}</td><td class='n'><button class='btn del' data-route="${esc(r.routeId)}" data-label="${esc(dk(r.date) + " " + when + " · " + (r.worker || "—"))}">Usuń trasę</button></td></tr>`;
    }
    $("#gDay").innerHTML = itemTable(rows, "Asortyment / klient") + t + "</table>"; wireDayDelete(); return;
  }
  // kolejne trasy tego dnia osobno (godzina i pracownik), potem suma dnia
  const routes = new Map();
  for (const r of rows) { if (!routes.has(r.routeId)) routes.set(r.routeId, { id: r.routeId, date: r.date, worker: r.worker, rows: [] }); routes.get(r.routeId).rows.push(r); }
  let h = "<table><tr><th>Asortyment</th><th class='n'>Ilość</th></tr>";
  for (const rt of routes.values()) {
    const when = new Date(rt.date).toLocaleTimeString("pl-PL", { hour: "2-digit", minute: "2-digit" });
    h += `<tr><td class='small'>Trasa ${when} · ${esc(rt.worker || "—")}</td><td class='n'><button class='btn del' data-route="${esc(rt.id)}" data-label="${esc(dk(rt.date) + " " + when + " · " + (rt.worker || "—"))}" title='Usuwa całą trasę, także u innych klientów'>Usuń trasę</button></td></tr>`;
    for (const i of sumItems(rt.rows)) h += `<tr><td>${esc(i.label)}</td><td class='n'>${fmtEntry(i)}</td></tr>`;
  }
  if (routes.size > 1) {
    h += "<tr><th colspan=2>Razem w dniu</th></tr>";
    for (const i of sumItems(rows)) h += `<tr><td>${esc(i.label)}</td><td class='n'><b>${fmtEntry(i)}</b></td></tr>`;
  }
  $("#gDay").innerHTML = h + "</table>";
  wireDayDelete();
}
// przyciski „Usuń trasę” w oknie dnia
function wireDayDelete() {
  // usuwanie tras tylko dla administratora
  if (!local.isAdmin) { $("#gDay").querySelectorAll("[data-route]").forEach(b => b.remove()); return; }
  $("#gDay").querySelectorAll("[data-route]").forEach(b => b.onclick = async () => {
    if (await deleteRoute(b.dataset.route, b.dataset.label)) $("#gDialog").close?.();
  });
}
function renderGClientSum(rows) {
  $("#gClientSumTitle").textContent = "Razem w miesiącu" + (g.client === "*" ? " – wszyscy klienci" : ": " + g.client);
  const items = sumItems(rows).sort((a, b) => a.label.localeCompare(b.label, "pl"));
  if (!items.length) { $("#gClientSum").innerHTML = "<p class='small'>Brak dostaw w tym miesiącu.</p>"; return; }
  const deliveryDays = new Set(rows.map(r => dk(r.date))).size;
  const head = `<p class='small' style='margin:0 0 6px'>Dni z dostawą: <b>${deliveryDays}</b></p><table><tr><th>Asortyment</th><th class='n'>Dni</th><th class='n'>Razem</th>`;
  if (!local.isAdmin) {
    $("#gClientSum").innerHTML = head + "</tr>" +
      items.map(i => `<tr><td>${esc(i.label)}</td><td class='n'>${i.days.size}</td><td class='n'><b>${fmtEntry(i)}</b></td></tr>`).join("") + "</table>";
    return;
  }
  const total = valueSum(rows);
  $("#gClientSum").innerHTML = head + "<th class='n'>Wartość</th></tr>" +
    items.map(i => `<tr><td>${esc(i.label)}</td><td class='n'>${i.days.size}</td><td class='n'><b>${fmtEntry(i)}</b></td><td class='n'>${fmtVal(i)}</td></tr>`).join("") +
    `<tr><th colspan=3>Do zapłaty w miesiącu</th><th class='n'>${fmtVal(total)}</th></tr></table>` + missNote(total);
}
// asortyment -> razem + rozbicie na klientów (posortowane po nazwie)
function itemRows(rows) {
  const byItem = new Map();
  for (const r of rows) { if (!byItem.has(r.item)) byItem.set(r.item, []); byItem.get(r.item).push(r); }
  return [...byItem.entries()].sort((a, b) => a[0].localeCompare(b[0], "pl")).map(([item, list]) => {
    const byClient = new Map();
    for (const r of list) { if (!byClient.has(r.client)) byClient.set(r.client, []); byClient.get(r.client).push(r); }
    return {
      item, total: sumItems(list),
      clients: [...byClient.entries()].sort((a, b) => a[0].localeCompare(b[0], "pl")).map(([client, cr]) => ({ client, entries: sumItems(cr) })),
    };
  });
}
const fmtAll = list => list.map(fmtEntry).join(" + ");
const sumVal = list => ({ val: r2(list.reduce((a, i) => a + (i.val || 0), 0)), miss: list.some(i => i.miss) });
// tabela: asortyment (pogrubiona suma), pod spodem klienci
function itemTable(rows, head) {
  if (!local.isAdmin) {
    let h = `<table><tr><th>${head}</th><th class='n'>Razem</th></tr>`;
    for (const it of itemRows(rows)) {
      h += `<tr><td><b>${esc(it.item)}</b></td><td class='n'><b>${fmtAll(it.total)}</b></td></tr>`;
      for (const c of it.clients) h += `<tr><td class='small'>&nbsp;&nbsp;${esc(c.client)}</td><td class='n small'>${fmtAll(c.entries)}</td></tr>`;
    }
    return h + "</table>";
  }
  let h = `<table><tr><th>${head}</th><th class='n'>Razem</th><th class='n'>Wartość</th></tr>`;
  for (const it of itemRows(rows)) {
    h += `<tr><td><b>${esc(it.item)}</b></td><td class='n'><b>${fmtAll(it.total)}</b></td><td class='n'><b>${fmtVal(sumVal(it.total))}</b></td></tr>`;
    for (const c of it.clients) h += `<tr><td class='small'>&nbsp;&nbsp;${esc(c.client)}</td><td class='n small'>${fmtAll(c.entries)}</td><td class='n small'>${fmtVal(sumVal(c.entries))}</td></tr>`;
  }
  const total = valueSum(rows);
  return h + `<tr><th colspan=2>Razem wartość</th><th class='n'>${fmtVal(total)}</th></tr></table>` + missNote(total);
}
function renderGAll() {
  if (!g.rows.length) { $("#gAll").innerHTML = "<p class='small'>Brak tras w tym miesiącu.</p>"; return; }
  // wartość prania każdego klienta w miesiącu (do faktury)
  if (!local.isAdmin) { $("#gAll").innerHTML = itemTable(g.rows, "Asortyment / klient"); return; }
  const byClient = new Map();
  for (const r of g.rows) { if (!byClient.has(r.client)) byClient.set(r.client, []); byClient.get(r.client).push(r); }
  let h = "<h2 style='margin-top:18px'>Do zapłaty według klientów</h2><table><tr><th>Klient</th><th class='n'>Wartość</th></tr>";
  for (const [c, list] of [...byClient.entries()].sort((a, b) => a[0].localeCompare(b[0], "pl"))) {
    const v = valueSum(list);
    h += `<tr><td>${esc(c)}${v.miss ? " <span class='warn small'>(brak części cen)</span>" : ""}</td><td class='n'><b>${fmtVal(v)}</b></td></tr>`;
  }
  $("#gAll").innerHTML = itemTable(g.rows, "Asortyment / klient") + h + "</table>";
}
// raport miesięczny dostaw (administrator): jeden klient = jedna strona A4; szczegółowy = suma każdego dnia dostawy
function printMonthReport(detail) {
  const rows = g.client === "*" ? g.rows : g.rows.filter(r => r.client === g.client);
  if (!rows.length) { bigAlert("W tym miesiącu nie ma dostaw" + (g.client === "*" ? "." : " do klienta " + g.client + ".")); return; }
  const month = new Date(g.year, g.month, 1).toLocaleDateString("pl-PL", { month: "long", year: "numeric" });
  const printed = new Date().toLocaleDateString("pl-PL");
  const byClient = new Map();
  for (const r of rows) { if (!byClient.has(r.client)) byClient.set(r.client, []); byClient.get(r.client).push(r); }
  const anyM2 = rows.some(r => r.m2);
  const qtyCells = i => { const q = i.unit === "kg" ? null : i.qty, k = i.unit === "kg" ? i.qty : i.unit === "szt_kg" ? i.kg : null; return `<td class='n'>${q != null ? fmtNum(q) : ""}</td><td class='n'>${k ? fmtNum(k) : ""}</td>` + (anyM2 ? `<td class='n'>${i.m2 ? fmtNum(i.m2) : ""}</td>` : ""); };
  const m2Th = anyM2 ? "<th class='n'>m²</th>" : "";
  const valCell = i => `<td class='n'>${i.miss ? "brak ceny" : zl(i.val || 0)}</td>`;
  const byName = (a, b) => a.label.localeCompare(b.label, "pl");
  let h = "";
  for (const [client, list] of [...byClient].sort((a, b) => a[0].localeCompare(b[0], "pl"))) {
    const sums = sumItems(list).sort(byName), total = valueSum(list);
    const days = new Set(list.map(r => dk(r.date)));
    h += `<div class="rpPage"><div class="rpHead"><h1>${esc(client)}</h1><div>${esc(month)}</div></div>`;
    h += `<p class="rpMeta">Raport dostaw prania ${detail ? "szczegółowy" : "uproszczony"} · dni z dostawą: <b>${days.size}</b> · wydrukowano ${esc(printed)}</p>`;
    if (detail) {
      h += "<table class='rpT'><thead><tr><th>Dzień</th><th>Asortyment</th><th class='n'>Sztuki</th><th class='n'>Kg</th>" + m2Th + "<th class='n'>Wartość</th></tr></thead><tbody>";
      for (const day of [...days].sort()) {
        const items = sumItems(list.filter(r => dk(r.date) === day)).sort(byName);
        const label = new Date(day + "T12:00").toLocaleDateString("pl-PL", { weekday: "short", day: "numeric", month: "2-digit" });
        items.forEach((i, n) => { h += `<tr${n === 0 ? " class='rpFirst'" : ""}><td>${n === 0 ? `<b>${esc(label)}</b>` : ""}</td><td>${esc(i.label)}</td>${qtyCells(i)}${valCell(i)}</tr>`; });
      }
      h += "</tbody></table><h2>Razem w miesiącu</h2>";
    }
    h += "<table class='rpT'><thead><tr><th>Asortyment</th><th class='n'>Sztuki</th><th class='n'>Kg</th>" + m2Th + "<th class='n'>Cena</th><th class='n'>Wartość</th></tr></thead><tbody>";
    for (const i of sums) {
      const f = billOfName(i.label), p = priceOf(client, i.label)[f];
      h += `<tr><td>${esc(i.label)}</td>${qtyCells(i)}<td class='n'>${p == null ? "—" : zl(p) + " / " + BILL_UNIT[f]}</td>${valCell(i)}</tr>`;
    }
    h += `</tbody><tfoot><tr><td colspan="${anyM2 ? 5 : 4}">Razem do zapłaty (netto)</td><td class='n'>${zl(total.val || 0)}</td></tr></tfoot></table>`;
    if (total.miss) h += "<p class='rpMeta'>* Części asortymentu nie ma w cenniku, nie jest wliczona do sumy.</p>";
    h += "</div>";
  }
  doPrint(h, "A4", "rp");
}
$("#gRepSimple").onclick = () => printMonthReport(false);
$("#gRepDetail").onclick = () => printMonthReport(true);
$("#gCsv").onclick = () => {
  const q = v => '"' + String(v).replace(/"/g, '""') + '"';
  const num = v => v === "" ? "" : String(v).replace(".", ",");
  // bez cen dla kierownika pralni
  const money = local.isAdmin;
  const lines = [["Asortyment", "Klient", "Sztuki", "Kilogramy", "m²", "Dni z dostawą", ...(money ? ["Rozliczane w", "Cena zł", "Wartość zł"] : [])].map(q).join(";")];
  const row = (item, client, i) => {
    const pcs = i.unit === "kg" ? "" : i.qty, kg = i.unit === "kg" ? i.qty : i.unit === "szt_kg" ? i.kg : "";
    const p = client === "RAZEM" ? {} : priceOf(client, item);
    const cell = v => v == null ? "" : num(v);
    lines.push([item, client, num(pcs), num(kg), num(i.m2 || ""), i.days.size, ...(money ? [BILL_UNIT[billOfName(item)], cell(p[billOfName(item)]), i.miss ? "" : num(i.val ?? "")] : [])].map(q).join(";"));
  };
  for (const it of itemRows(g.rows)) {
    for (const c of it.clients) for (const i of c.entries) row(it.item, c.client, i);
    for (const i of it.total) row(it.item, "RAZEM", i);
  }
  const blob = new Blob(["\ufeff" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob); a.download = `pralnia-${g.year}-${String(g.month + 1).padStart(2, "0")}.csv`;
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
$("#gClient").onchange = e => { g.client = e.target.value; renderGrafik(); };
function openDay() {
  const dlg = $("#gDialog");
  if (dlg.showModal) { if (!dlg.open) dlg.showModal(); } else dlg.setAttribute("open", "");
}
$("#gDialogClose").onclick = () => { const dlg = $("#gDialog"); dlg.close ? dlg.close() : dlg.removeAttribute("open"); };
// kliknięcie w tło zamyka okno
$("#gDialog").addEventListener("click", e => { if (e.target === e.currentTarget) e.currentTarget.close(); });
// ---------- cennik (administrator) ----------
// cena = klient + asortyment -> { szt: zł/szt, kg: zł/kg }; liczone według aktualnych cen
let prices = new Map(), priceList = [];
const pk = (client, item) => client + "\u0000" + item;
function setPrices(list) { priceList = list || []; prices = new Map(priceList.map(p => [pk(p.client, p.item), p])); }
const priceOf = (client, item) => prices.get(pk(client, item)) || {};
// wartość jednego wiersza trasy albo null, gdy brak potrzebnej ceny
// Asortyment rozliczany jest w kg albo w sztukach (zaznaczenie w zakładce Asortyment),
// cena z cennika danego klienta w tej jednostce.
// jednostka rozliczenia asortymentu: "szt", "kg" albo "m2" (firanki, zasłony: metry kwadratowe)
const billOf = it => it?.billM2 ? "m2" : it?.billKg ? "kg" : "szt";
const itemByName = item => cat().items.find(i => i.name.toLowerCase() === String(item).toLowerCase());
const billOfName = item => billOf(itemByName(item));
const billKgOf = item => billOfName(item) === "kg";
const BILL_IN = { szt: "sztukach", kg: "kilogramach", m2: "m²" }, BILL_UNIT = { szt: "szt.", kg: "kg", m2: "m²" };
// ilość do rozliczenia: kg, sztuki albo m² z wpisu (null, gdy wpis jej nie ma, np. stary wpis tylko w kg)
const billQty = (r, f) => f === "m2" ? (r.m2 ?? null) : f === "kg" || f === true ? (r.unit === "kg" ? r.qty : r.unit === "szt_kg" ? r.kg || 0 : null) : (r.unit === "kg" ? null : r.qty);
function rowValue(r) {
  const f = billOfName(r.item), price = priceOf(r.client, r.item)[f], n = billQty(r, f);
  return price == null || n == null ? null : r2(n * price);
}
const valueSum = rows => ({ val: r2(rows.reduce((a, r) => a + (r.val ?? 0), 0)), miss: rows.some(r => r.val == null) });
const zl = v => v.toLocaleString("pl-PL", { style: "currency", currency: "PLN" });
const fmtVal = x => x.miss && !x.val ? "<span class='warn'>brak ceny</span>" : zl(x.val || 0) + (x.miss ? " <span class='warn'>*</span>" : "");
const missNote = t => t.miss ? "<p class='small warn' style='margin:6px 0 0'>* Części asortymentu nie ma w cenniku, więc nie jest wliczona. Uzupełnij ją w zakładce Cennik.</p>" : "";

const pc = { client: "" };
async function loadCennik() {
  await loadCatalog();
  try { setPrices(await api("cennik")); }
  catch (e) { $("#pNote").textContent = "Nie można pobrać cennika: " + e.message; }
  const clients = [...cat().clients].sort((a, b) => a.name.localeCompare(b.name, "pl"));
  if (!clients.some(c => c.id === pc.client)) pc.client = clients[0]?.id || "";
  const opts = clients.map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join("");
  $("#pClient").innerHTML = opts || "<option value=''>— najpierw dodaj klientów —</option>";
  $("#pClient").value = pc.client;
  $("#pCopyFrom").innerHTML = "<option value=''>Skopiuj ceny od klienta…</option>" + clients.filter(c => c.id !== pc.client).map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join("");
  renderCennik();
}
function renderCennik() {
  const items = [...cat().items].sort((a, b) => a.name.localeCompare(b.name, "pl"));
  if (!pc.client || !items.length) { $("#pList").innerHTML = "<p class='small'>Dodaj klientów i asortyment, żeby ustalić ceny.</p>"; return; }
  const byId = new Map(priceList.filter(p => p.clientId === pc.client).map(p => [p.itemId, p]));
  const inp = (it, f, v) => `<input type="text" inputmode="decimal" data-item="${esc(it.id)}" data-f="${f}" value="${v == null ? "" : String(v).replace(".", ",")}" placeholder="—" style="width:96px;text-align:right">`;
  // jedna cena na asortyment, w jednostce rozliczenia (kg, sztuki albo m²)
  let h = "<table><tr><th>Asortyment</th><th>Rozliczany w</th><th class='n'>Cena</th></tr>";
  for (const it of items) {
    const f = billOf(it), p = byId.get(it.id) || {};
    h += `<tr><td>${esc(it.name)}</td><td class='small'>${BILL_IN[f]}</td>` +
      `<td class='n' style='white-space:nowrap'>${inp(it, f, p[f])} <span class='small'>zł / ${BILL_UNIT[f]}</span></td></tr>`;
  }
  $("#pList").innerHTML = h + "</table>";
  $("#pList").querySelectorAll("input").forEach(el => el.onchange = () => savePrice(el.dataset.item));
}
const parsePrice = v => { v = v.trim().replace(/\s|zł/g, "").replace(",", "."); if (!v) return null; const n = Number(v); return Number.isFinite(n) && n >= 0 ? n : NaN; };
async function savePrice(itemId) {
  // cena w drugiej jednostce zostaje, jak była (przyda się po zmianie sposobu rozliczenia)
  const old = priceList.find(p => p.clientId === pc.client && p.itemId === itemId) || {};
  const get = f => { const el = $("#pList").querySelector(`input[data-item="${CSS.escape(itemId)}"][data-f="${f}"]`); return el ? parsePrice(el.value) : old[f] ?? null; };
  const body = { clientId: pc.client, itemId, szt: get("szt"), kg: get("kg"), m2: get("m2") };
  if (Number.isNaN(body.szt) || Number.isNaN(body.kg) || Number.isNaN(body.m2)) { $("#pNote").textContent = "Wpisz cenę jako liczbę, np. 3,50."; return; }
  try {
    await api("cennik", { method: "PUT", body });
    setPrices([...priceList.filter(p => !(p.clientId === pc.client && p.itemId === itemId)),
      ...(body.szt == null && body.kg == null && body.m2 == null ? [] : [{ ...body, client: cat().clients.find(c => c.id === pc.client)?.name, item: cat().items.find(i => i.id === itemId)?.name }])]);
    $("#pNote").textContent = "Zapisano.";
  } catch (e) { $("#pNote").textContent = "Nie zapisano: " + e.message; }
}
$("#pClient").onchange = e => { pc.client = e.target.value; loadCennik(); };
$("#pCopyFrom").onchange = async e => {
  const from = e.target.value; e.target.value = ""; if (!from) return;
  const src = priceList.filter(p => p.clientId === from);
  const fromName = cat().clients.find(c => c.id === from)?.name;
  if (!src.length) { $("#pNote").textContent = `„${fromName}” nie ma jeszcze cen.`; return; }
  if (!await bigYes(`Skopiować ${src.length} cen od „${fromName}”? Ceny tego klienta dla tych pozycji zostaną zastąpione.`)) return;
  let ok = 0;
  for (const p of src) { try { await api("cennik", { method: "PUT", body: { clientId: pc.client, itemId: p.itemId, szt: p.szt, kg: p.kg, m2: p.m2 ?? null } }); ok++; } catch (err) {} }
  $("#pNote").textContent = `Skopiowano ${ok} z ${src.length} cen.`;
  loadCennik();
};

$("#gPrev").onclick = () => { g.month--; if (g.month < 0) { g.month = 11; g.year--; } g.selected = dk(new Date(g.year, g.month, 1)); loadGrafik(); };
$("#gNext").onclick = () => { g.month++; if (g.month > 11) { g.month = 0; g.year++; } g.selected = dk(new Date(g.year, g.month, 1)); loadGrafik(); };
showAdmin();

// ---------- do odebrania (zgłoszenia odbioru prania) ----------
// SMS od klienta trafia przez bramkę SMS na serwer; zgłoszenie można też dodać ręcznie (np. po telefonie).
// Kierowca jedzie, odbiera pranie i odhacza „Odebrane”. Lista odświeża się co minutę.
const splitList = v => String(v).split(/[,;\n]/).map(s => s.trim()).filter(Boolean);
const fmtPhone = p => { const m = /^\+48(\d{3})(\d{3})(\d{3})$/.exec(p || ""); return m ? `+48 ${m[1]} ${m[2]} ${m[3]}` : (p || ""); };
const pick = { list: [], seen: null };
function whenText(iso) {
  const d = new Date(iso), now = new Date();
  const t = d.toLocaleTimeString("pl-PL", { hour: "2-digit", minute: "2-digit" });
  if (dk(d) === dk(now)) return "dziś " + t;
  if (dk(d) === dk(new Date(now - 864e5))) return "wczoraj " + t;
  return d.toLocaleDateString("pl-PL", { day: "numeric", month: "short" }) + " " + t;
}
async function loadPickups() {
  try { pick.list = await api("odbiory"); } catch (e) { return; }
  const open = new Set(pick.list.filter(p => !p.doneAt).map(p => p.id));
  const fresh = pick.seen ? [...open].filter(id => !pick.seen.has(id)) : [];
  pick.seen = open;
  renderPickups(new Set(fresh));
  if (fresh.length) log("Nowe zgłoszenie odbioru prania (" + fresh.length + ")", "warn");
}
function renderPickups(fresh = new Set()) {
  const open = pick.list.filter(p => !p.doneAt), done = pick.list.filter(p => p.doneAt).reverse();
  $("#pkCount").textContent = open.length ? "(" + open.length + ")" : "";
  const row = p => {
    const c = p.clientId && cat().clients.find(x => x.id === p.clientId);
    const phone = p.phone || c?.phones?.[0];
    const who = p.client || (p.phone ? "Nieznany numer " + fmtPhone(p.phone) : "—");
    const meta = whenText(p.createdAt) + (p.source === "sms" ? " · SMS" + (p.phone && p.client ? " z " + fmtPhone(p.phone) : "") : p.createdBy ? " · dodał(a) " + p.createdBy : "") +
      (p.doneAt ? " · odebrane " + whenText(p.doneAt) + (p.doneBy ? " (" + p.doneBy + ")" : "") : "");
    const acts = p.doneAt
      ? `<button class='btn' data-undo>Cofnij</button>`
      : (c?.location ? `<a class='btn' href='${navUrl(c.location)}' target='_blank' rel='noopener'>🧭 Nawiguj</a>` : "") +
        (phone ? `<a class='btn' href='tel:${esc(phone)}'>📞 Zadzwoń</a>` : "") +
        (c ? "" : `<select data-assign><option value=''>Przypisz do klienta…</option>${[...cat().clients].sort((a, b) => a.name.localeCompare(b.name, "pl")).map(x => `<option value='${esc(x.id)}'>${esc(x.name)}</option>`).join("")}</select>`) +
        `<button class='btn ok' data-done>✓ Odebrane</button>`;
    return `<div class='pk${p.doneAt ? " done" : ""}${fresh.has(p.id) ? " new" : ""}' data-id='${esc(p.id)}'><div class='who'><b>${esc(who)}</b><div class='small'>${esc(meta)}</div>${p.message ? `<div class='msg'>„${esc(p.message)}”</div>` : ""}</div><div class='acts'>${acts}${local.isAdmin ? "<button class='btn del' data-x title='Usuń zgłoszenie'>✕</button>" : ""}</div></div>`;
  };
  $("#pkList").innerHTML = open.length ? open.map(row).join("") : "<div class='pkEmpty'>Brak zgłoszeń do odebrania.</div>";
  $("#pkDoneBox").hidden = !done.length; $("#pkDoneCount").textContent = done.length;
  $("#pkDone").innerHTML = done.map(row).join("");
  document.querySelectorAll("#pickups .pk").forEach(el => {
    const p = pick.list.find(x => x.id === el.dataset.id); if (!p) return;
    const on = (sel, fn) => { const b = el.querySelector(sel); if (b) b.onclick = fn; };
    on("[data-done]", () => patchPickup(p, { done: true }));
    on("[data-undo]", () => patchPickup(p, { done: false }));
    on("[data-x]", async () => { if (!await bigYes("Usunąć to zgłoszenie?")) return; try { await api("odbiory?id=" + encodeURIComponent(p.id), { method: "DELETE" }); } catch (e) { bigAlert(e.message); } loadPickups(); });
    const sel = el.querySelector("[data-assign]");
    if (sel) sel.onchange = async () => {
      const c = cat().clients.find(x => x.id === sel.value); if (!c) return;
      await patchPickup(p, { done: false, clientId: c.id });
      // administrator może od razu zapamiętać numer u klienta, żeby kolejne SMS-y rozpoznawały się same
      if (local.canManage && p.phone && !(c.phones || []).includes(p.phone) && await bigYes(`Zapisać numer ${fmtPhone(p.phone)} u klienta „${c.name}”?`))
        await changeCatalog({ method: "PUT", body: { id: c.id, name: c.name, aliases: c.aliases || [], phones: [...(c.phones || []), p.phone] } });
    };
  });
}
async function patchPickup(p, body) {
  try { await api("odbiory", { method: "PATCH", body: { id: p.id, ...body } }); }
  catch (e) { bigAlert("Nie zapisano: " + e.message); }
  await loadPickups();
}
function fillPickupClients() {
  $("#pkClient").innerHTML = "<option value=''>Wybierz klienta…</option>" + [...cat().clients].sort((a, b) => a.name.localeCompare(b.name, "pl")).map(c => `<option value='${esc(c.id)}'>${esc(c.name)}</option>`).join("");
}
$("#pkAddOpen").onclick = () => { fillPickupClients(); $("#pkAdd").hidden = false; };
$("#pkAddCancel").onclick = () => { $("#pkAdd").hidden = true; };
$("#pkAddGo").onclick = async () => {
  const clientId = $("#pkClient").value; if (!clientId) { bigAlert("Wybierz klienta."); return; }
  try { await api("odbiory", { method: "POST", body: { clientId, message: $("#pkMsg").value.trim() || undefined } }); }
  catch (e) { bigAlert("Nie dodano: " + e.message); return; }
  $("#pkMsg").value = ""; $("#pkAdd").hidden = true; loadPickups();
};
setInterval(() => { if (document.visibilityState === "visible") loadPickups(); }, 60000);
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") loadPickups(); });

// ---------- wybór dotykiem ----------
// Klient (przyciski od najczęściej obsługiwanych, filtr literą) -> asortyment klienta -> ilość / kg.
// Działa razem z głosem: oba sposoby zmieniają tego samego bieżącego klienta i tę samą trasę.
const ABC = "A B C Ć D E F G H I J K L Ł M N O Ó P R S Ś T U V W Z Ź Ż".split(" ");
const touch = { letter: "", allItems: false };
const firstLetter = name => { const ch = String(name).trim().charAt(0).toLocaleUpperCase("pl"); return /\p{L}/u.test(ch) ? ch : "#"; };
const byUse = (a, b, k) => (b[k] || 0) - (a[k] || 0) || a.name.localeCompare(b.name, "pl");
function pickClient(c) {
  currentClient = c; mode = "items"; touch.allItems = false;
  log("Klient: " + c.name, "ok"); ui(); window.scrollTo({ top: 0, behavior: "smooth" });
}
function renderTouch() {
  const c = currentClient && cat().clients.find(x => x.id === currentClient.id || x.name === currentClient.name);
  $("#tClientStep").hidden = !!c; $("#tItemStep").hidden = !c;
  if (c) renderTouchItems(c); else renderTouchClients();
}
function renderTouchClients() {
  const clients = [...cat().clients].sort((a, b) => byUse(a, b, "visits"));
  const letters = new Set(clients.map(c => firstLetter(c.name)));
  if (touch.letter && !letters.has(touch.letter)) touch.letter = "";
  const keys = [...ABC, ...[...letters].filter(l => !ABC.includes(l)).sort((a, b) => a.localeCompare(b, "pl"))];
  $("#tAbc").innerHTML = `<button data-l="" class="${touch.letter ? "" : "on"}" style="padding:0 16px">Wszyscy</button>` +
    keys.map(l => `<button data-l="${esc(l)}" class="${touch.letter === l ? "on" : ""}" ${letters.has(l) ? "" : "disabled"}>${esc(l)}</button>`).join("");
  $("#tAbc").querySelectorAll("button").forEach(b => b.onclick = () => { touch.letter = b.dataset.l; renderTouchClients(); });
  const list = touch.letter ? clients.filter(c => firstLetter(c.name) === touch.letter) : clients;
  const box = $("#tClients"); box.innerHTML = "";
  if (!list.length) { box.innerHTML = `<div class='empty'>${cat().clients.length ? "Brak klientów na tę literę." : "Brak klientów. Administrator dodaje ich w zakładce Klienci."}</div>`; return; }
  const inRoute = new Set(local.route.map(r => r.client));
  // kafelek pokazuje, ile tras miał klient
  for (const c of list) {
    const b = document.createElement("button");
    b.className = "tile" + (inRoute.has(c.name) ? " done" : "");
    b.innerHTML = `<span>${esc(c.name)}</span>` + (inRoute.has(c.name) ? `<span class='got'>✓ już wpisane</span>` : c.visits ? `<span class='sub'>${c.visits} ${c.visits === 1 ? "trasa" : c.visits % 10 >= 2 && c.visits % 10 <= 4 && (c.visits % 100 < 12 || c.visits % 100 > 14) ? "trasy" : "tras"}</span>` : "");
    b.onclick = () => pickClient(c);
    box.append(b);
  }
}
function renderTouchItems(c) {
  $("#tClientName").textContent = c.name;
  const all = [...cat().items].sort((a, b) => byUse(a, b, "uses"));
  const own = clientOwnItems(c);
  const showAll = touch.allItems || !own.length;
  const list = showAll ? [...own, ...all.filter(i => !own.includes(i))] : own;
  const more = all.length - own.length;
  $("#tAllItems").hidden = !own.length || !more;
  $("#tAllItems").textContent = touch.allItems ? "Pokaż tylko asortyment tego klienta" : `Pokaż cały asortyment (+${more})`;
  // co już jest w trasie u tego klienta
  const got = new Map();
  for (const r of local.route) if (r.client === c.name) addTo(got, r.item, r);
  const box = $("#tItems"); box.innerHTML = "";
  if (!list.length) { box.innerHTML = "<div class='empty'>Brak asortymentu. Administrator dodaje go w zakładce Asortyment.</div>"; return; }
  for (const it of list) {
    const u = unitOfItem(it);
    const done = [...got.values()].find(v => v.label === it.name);
    const b = document.createElement("button");
    b.className = "tile" + (done ? " done" : "");
    b.innerHTML = `<span>${esc(it.name)}</span><span class='sub'>${it.billM2 ? "sztuki + wymiary (m²)" : u === "kg" ? "kilogramy" : u === "szt_kg" ? "sztuki + kilogramy" : "sztuki"}</span>` + (done ? `<span class='got'>✓ ${fmtEntry(done)}</span>` : "");
    b.onclick = () => openQty(c, it);
    box.append(b);
  }
}
$("#tBack").onclick = () => { mode = "client"; currentClient = null; log("Następny klient"); ui(); };
$("#tAllItems").onclick = () => { touch.allItems = !touch.allItems; renderTouch(); };

// okno ilości: duża klawiatura numeryczna; dla „szt.+kg” dwa pola
// opts: { max: {qty, kg} – najwyżej tyle (stan magazynu), fill: wartości na start, ok: napis przycisku, onAdd(entry) }
const q = { client: null, item: null, fields: [], active: "", opts: {} };
const FIELD = { szt: "Sztuki", kg: "Kilogramy", dl: "Długość (cm)", sz: "Szerokość (cm)" };
const fieldLabel = f => FIELD[f] || cap(partNames(q.item && q.item.name, 5)[+f.slice(1)]); // p0, p1, p2 = rozmiary
const numTxt = n => String(n).replace(".", ",");
function openQty(c, it, opts = {}) {
  const u = unitOfItem(it);
  // asortyment rozliczany w m² (firanki, zasłony): sztuki + wymiary jednej sztuki w cm
  const m2 = !opts.max && !!it.billM2;
  const split = !m2 && !opts.max && splitFor(c, it);
  const sizeFields = split ? sizeGroup(it.name).parts.map((_, i) => "p" + i) : [];
  Object.assign(q, { client: c, item: it, opts, split, m2, fields: m2 ? ["szt", "dl", "sz"] : split ? ["kg", ...sizeFields] : u === "szt_kg" ? ["szt", "kg"] : [u], active: !m2 && (split || u === "kg") ? "kg" : "szt" });
  $("#qOk").textContent = opts.ok || "Dodaj";
  $("#qClient").textContent = c.name;
  $("#qTitle").textContent = it.name;
  $("#qErr").textContent = "";
  const fill = f => { const v = opts.fill && (f === "dl" ? opts.fill.len : f === "sz" ? opts.fill.wid : /^p\d$/.test(f) ? opts.fill.parts?.[+f[1]] : f === "kg" && (u === "szt_kg" || split) ? opts.fill.kg : opts.fill.qty); return v ? numTxt(v) : ""; };
  const maxTxt = f => { if (!opts.max) return ""; const v = f === "kg" && u === "szt_kg" ? opts.max.kg : opts.max.qty; return ` <span class='small'>(w magazynie ${fmtNum(v)})</span>`; };
  $("#qFields").innerHTML = q.fields.map(f => `<div class='qField' data-f='${f}'><label for='q_${f}'>${esc(fieldLabel(f))}${maxTxt(f)}</label><input id='q_${f}' inputmode='none' autocomplete='off' placeholder='0' value='${fill(f)}'></div>`).join("");
  $("#qFields").querySelectorAll(".qField").forEach(el => {
    const f = el.dataset.f, inp = el.querySelector("input");
    el.onclick = () => { q.active = f; markQ(); };
    inp.onfocus = () => { q.active = f; markQ(); };
    inp.oninput = () => { inp.value = cleanNum(inp.value, f); $("#qErr").textContent = ""; showM2(); };
    inp.onkeydown = e => { if (e.key === "Enter") { e.preventDefault(); qNextOrAdd(); } };
  });
  markQ(); showM2();
  $("#qDialog").showModal();
  const first = qInput(q.active); first.focus(); first.select?.(); // inputmode=none: bez klawiatury ekranowej systemu, ale działa zwykła klawiatura
}
// sztuki tylko całe, kilogramy z przecinkiem (najwyżej 2 miejsca)
function cleanNum(v, f) {
  v = String(v).replace(/\./g, ",").replace(f === "kg" ? /[^0-9,]/g : /[^0-9]/g, "");
  const i = v.indexOf(",");
  if (i >= 0) v = v.slice(0, i + 1) + v.slice(i + 1).replace(/,/g, "").slice(0, 2);
  return v.replace(/^0+(?=\d)/, "").slice(0, 8);
}
// podgląd m²: sztuki × długość × szerokość (cm → m²)
const qM2 = () => { const v = f => Number((qInput(f)?.value || "0").replace(",", ".")); return r2(Math.round(v("szt")) * v("dl") * v("sz") / 10000); };
function showM2() {
  const el = $("#qM2"); if (!el) return;
  el.hidden = !q.m2; if (!q.m2) return;
  el.innerHTML = `Razem: <b>${fmtNum(qM2())} m²</b>`;
}
function markQ() {
  $("#qFields").querySelectorAll(".qField").forEach(el => el.classList.toggle("on", el.dataset.f === q.active));
  $("#qPad").querySelector("[data-k=',']").disabled = q.active !== "kg";
}
const qInput = f => $("#q_" + f);
$("#qPad").innerHTML = ["7", "8", "9", "4", "5", "6", "1", "2", "3", ",", "0", "⌫"].map(k => `<button type='button' data-k='${k}'>${k}</button>`).join("");
$("#qPad").querySelectorAll("button").forEach(b => b.onclick = () => {
  const inp = qInput(q.active); if (!inp) return;
  inp.value = b.dataset.k === "⌫" ? inp.value.slice(0, -1) : cleanNum(inp.value + b.dataset.k, q.active);
  $("#qErr").textContent = ""; showM2();
});
function qNextOrAdd() {
  const i = q.fields.indexOf(q.active);
  if (i < q.fields.length - 1 && !qInput(q.fields[i + 1]).value) { q.active = q.fields[i + 1]; markQ(); qInput(q.active).focus(); return; }
  addFromQty();
}
function addFromQty() {
  const val = f => { const v = qInput(f)?.value || ""; return v ? Number(v.replace(",", ".")) : 0; };
  const u = unitOfItem(q.item);
  const pcs = Math.round(val("szt")), kg = r2(val("kg"));
  let e;
  if (q.m2) {
    const len = Math.round(val("dl")), wid = Math.round(val("sz"));
    const miss = !pcs ? ["szt", "Podaj liczbę sztuk."] : !len ? ["dl", "Podaj długość w cm."] : !wid ? ["sz", "Podaj szerokość w cm."] : null;
    if (miss) { $("#qErr").textContent = miss[1]; q.active = miss[0]; markQ(); return; }
    e = { unit: "szt", qty: pcs, len, wid, m2: r2(pcs * len * wid / 10000) };
  } else if (q.split) {
    const parts = q.fields.filter(f => f !== "kg").map(f => Math.round(val(f)));
    const sum = parts.reduce((x, y) => x + y, 0);
    if (!kg) { $("#qErr").textContent = "Podaj kilogramy."; q.active = "kg"; markQ(); return; }
    if (!sum) { $("#qErr").textContent = "Podaj liczby sztuk w rozmiarach."; q.active = "p0"; markQ(); return; }
    e = { unit: "szt_kg", qty: sum, kg, parts };
  } else if (u === "szt_kg") {
    if (!pcs || !kg) { $("#qErr").textContent = !pcs ? "Podaj liczbę sztuk." : "Podaj kilogramy."; q.active = !pcs ? "szt" : "kg"; markQ(); return; }
    e = { unit: u, qty: pcs, kg };
  } else {
    const n = u === "kg" ? kg : pcs;
    if (!n) { $("#qErr").textContent = u === "kg" ? "Podaj kilogramy." : "Podaj liczbę sztuk."; return; }
    e = { unit: u, qty: n };
  }
  if (q.opts.max) {
    const over = e.qty > q.opts.max.qty + 1e-9 ? (u === "kg" ? "kilogramów" : "sztuk") : u === "szt_kg" && e.kg > q.opts.max.kg + 1e-9 ? "kilogramów" : "";
    if (over) { $("#qErr").textContent = `W magazynie nie ma tylu ${over}.`; return; }
  }
  if (q.opts.onAdd) { q.opts.onAdd(e); $("#qDialog").close(); return; }
  $("#qDialog").close();
  manualSave(q.client, q.item, e);
}
// wpis ręczny (dotyk): jedno pytanie „czy zapisać i wydrukować etykietę?”, potem od razu magazyn + etykieta.
// „Popraw” otwiera okno ilości z wpisanymi liczbami.
async function manualSave(c, it, e) {
  const entry = { client: c.name, item: it.name, ...e, t: Date.now() };
  const lbl = autoLabel();
  const yes = await bigAsk(`${entry.client}\n${entry.item} ${fmtEntry(entry)}\n\n${lbl ? "Czy zapisać i wydrukować etykietę?" : "Czy zapisać na magazyn?"}`,
    { yes: lbl ? "✓ Zapisz i drukuj" : "✓ Zapisz", no: "Popraw" });
  if (!yes) { openQty(c, it, { fill: e }); return; }
  if (commitPending) await commitNow();
  const ok = await saveEntries([entry]);
  ui();
  bigAsk(ok ? "✓ Zapisano" + (lbl ? ", drukuję etykietę." : ".") : "⚠ Brak połączenia. Wpis czeka na tym urządzeniu i zapisze się sam" + (lbl ? " (etykieta wydrukowana bez numeru paczki)." : "."),
    { no: null, autoClose: ok ? 1500 : 0 });
}
$("#qOk").onclick = addFromQty;
$("#qCancel").onclick = $("#qClose").onclick = () => $("#qDialog").close();

// ---------- magazyn czystego prania ----------
// Pracownik pralni zapisuje wyprane pranie (lista po prawej -> „Zapisz na magazyn”),
// kierowca zabiera je trasą. Stan liczy serwer; kierownik może poprawić pozycję.
const st = { stock: [], packages: [], recent: [] };
async function loadStock() {
  try { const d = await api("magazyn"); st.stock = d.stock || []; st.packages = d.packages || []; st.recent = d.recent || []; } catch (e) { return; }
  renderStock(); renderDrive();
}
const skey = (client, item, unit) => client + "\u0000" + item + "\u0000" + (unit || "szt");
const lineOfClient = name => { const c = cat().clients.find(x => x.name === name); return c && c.lineId ? lineName(c.lineId) : ""; };
const pkNo = p => p.no != null ? "nr " + pn(p) : "bez nr";
// numer paczki do pokazania: „12-31/12” (numer w miesiącu-dzień/miesiąc przyjęcia); starsze paczki: sam numer
const pn = p => p.nr ?? (p.no != null ? String(p.no) : "");
const packagesOf = (client, item, unit) => st.packages.filter(p => p.client === client && (item === undefined || (p.item === item && p.unit === unit)));
const paczek = n => n === 1 ? "1 paczka" : n + (n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? " paczki" : " paczek");
// okno „Stan magazynu”: paczki każdego klienta (podgląd) i stan pozycji (kierownik może poprawić)
function renderStock() {
  const by = new Map();
  st.stock.forEach((s, i) => { if (!by.has(s.client)) by.set(s.client, []); by.get(s.client).push(i); });
  const n = st.packages.length;
  $("#stCount").textContent = by.size ? `(${n ? paczek(n) + ", " : ""}${by.size} ${by.size === 1 ? "klient" : "klientów"})` : "(pusty)";
  if (!by.size) $("#stList").innerHTML = "<p class='small'>Magazyn jest pusty.</p>";
  else {
    let h = "<table class='stT'>";
    for (const [c, idx] of by) {
      const ln = lineOfClient(c), pk = packagesOf(c);
      h += `<tr><th colspan=4>${esc(c)}${ln ? ` <span class='small'>· trasa ${esc(ln)}</span>` : ""}${pk.length ? ` <span class='small'>· ${paczek(pk.length)}</span>` : ""}</th></tr>`;
      for (const p of pk) h += `<tr><td class='n'><b>${esc(pkNo(p))}</b></td><td>${esc(p.item)}</td><td class='n'>${fmtEntry(p)}</td><td class='small'>${esc(whenText(p.date))} · ${esc(p.worker)}${local.isAdmin && p.no != null ? ` <button class='btn' data-mv='${p.no}'>Zmień klienta</button>` : ""}</td></tr>`;
      for (const i of idx) {
        const s = st.stock[i], neg = s.qty < 0 || s.kg < 0;
        h += `<tr class='stSum'><td class='small'>razem</td><td>${esc(s.item)}</td><td class='n${neg ? " bad" : ""}'><b>${fmtEntry(s)}</b></td><td class='n'>${local.canManage ? `<button class='btn' data-fix='${i}'>Popraw</button>` : ""}</td></tr>`;
      }
    }
    $("#stList").innerHTML = h + "</table>";
    $("#stList").querySelectorAll("[data-fix]").forEach(b => b.onclick = () => fixStock(st.stock[+b.dataset.fix]));
    $("#stList").querySelectorAll("[data-mv]").forEach(b => b.onclick = () => movePackage(st.packages.find(p => p.no === +b.dataset.mv)));
  }
  $("#stRecent").innerHTML = st.recent.length ? "<table>" + st.recent.map((m, i) => `<tr><td class='small'>${esc(whenText(m.date))} · ${esc(m.worker)}${m.kind === "korekta" ? " · korekta" : m.no != null ? ` · <b>nr ${esc(pn(m))}</b> <button class='btn' data-rl='${i}' title='Drukuj etykietę paczki nr ${esc(pn(m))}'>🏷 Etykieta</button>` : ""}</td><td>${esc(m.client)}</td><td>${esc(m.item)}</td><td class='n' style='white-space:nowrap'>${esc(hasParts(m) ? labelItems(m).slice(m.item.length + 1) : fmtEntry(m)).replace(/\n/g, "<br>")}</td>${local.isAdmin ? `<td class='n' style='white-space:nowrap'>${m.no != null ? `<button class='btn' data-mv='${i}'>Zmień klienta</button> ` : ""}<button class='btn del' data-rx='${i}'>Usuń</button></td>` : ""}</tr>`).join("") + "</table>" : "<p class='small'>Brak.</p>";
  $("#stRecent").querySelectorAll("[data-mv]").forEach(b => b.onclick = () => movePackage(st.recent[+b.dataset.mv]));
  $("#stRecent").querySelectorAll("[data-rx]").forEach(b => b.onclick = () => deleteStockEntry(st.recent[+b.dataset.rx]));
  $("#stRecent").querySelectorAll("[data-rl]").forEach(b => b.onclick = () => printPackageLabel(st.recent[+b.dataset.rl]));
}
// usunięcie pomyłkowego wpisu na magazyn — tylko administrator, z hasłem jak przy trasach
async function deleteStockEntry(m) {
  const pass = await ask(`Usunąć wpis z magazynu?\n${m.client} – ${m.item} ${fmtEntry(m)}\n${whenText(m.date)} · ${m.worker}\nStan magazynu zmniejszy się o ten wpis.\nPodaj hasło usuwania:`, "", { password: true });
  if (pass === null) return;
  try { await api("magazyn?id=" + encodeURIComponent(m.id), { method: "DELETE", headers: { "X-Haslo-Usuniecia": pass.trim() } }); }
  catch (e) { bigAlert("Nie usunięto: " + e.message); }
  loadStock();
}
// pomyłka przy przyjęciu: administrator przenosi paczkę do innego klienta (numer zostaje)
async function movePackage(m) {
  if (!m || m.no == null) return;
  const a = await ask(`Paczka nr ${pn(m)}: ${m.client} – ${m.item} ${fmtEntry(m)}\nDo którego klienta przenieść?`, "");
  if (a === null || !a.trim()) return;
  const cl = cat().clients;
  const c = cl.find(x => norm(x.name) === norm(a.trim())) || findClient(a);
  if (!c) { bigAlert(`Nie znam klienta „${a.trim()}”. Sprawdź nazwę w zakładce Klienci.`); return; }
  if (c.name === m.client) { bigAlert(`Paczka nr ${pn(m)} już jest klienta ${c.name}.`); return; }
  if (!await bigYes(`Przenieść paczkę nr ${pn(m)} z „${m.client}” do „${c.name}”?`)) return;
  try { await api("magazyn", { method: "PUT", body: { no: m.no, client: c.name } }); }
  catch (e) { bigAlert("Nie przeniesiono: " + e.message); return; }
  await loadStock();
  if (await bigYes(`✓ Paczka nr ${pn(m)} jest teraz klienta ${c.name}. Wydrukować nową etykietę?`)) printPackageLabel({ ...m, client: c.name });
}
// korekta: kierownik podaje, ile faktycznie jest
async function fixStock(s) {
  const pcs = s.unit === "kg" ? "kilogramów" : "sztuk";
  const a = await ask(`${s.client} – ${s.item}\nIle ${pcs} jest naprawdę w magazynie? (teraz ${fmtNum(s.qty)})`, String(Math.max(0, s.qty)).replace(".", ","));
  if (a === null) return;
  const body = { client: s.client, item: s.item, unit: s.unit, qty: Number(a.replace(",", ".")) };
  if (s.unit === "szt_kg") {
    const k = await ask(`Ile kilogramów? (teraz ${fmtNum(s.kg)})`, String(Math.max(0, s.kg)).replace(".", ","));
    if (k === null) return;
    body.kg = Number(k.replace(",", "."));
  }
  if (!(body.qty >= 0) || (body.kg !== undefined && !(body.kg >= 0))) { bigAlert("Podaj liczbę 0 lub większą."); return; }
  try { await api("magazyn", { method: "PATCH", body }); } catch (e) { bigAlert("Nie zapisano: " + e.message); }
  loadStock();
}
$("#stRefresh").onclick = loadStock;
$("#stOpen").onclick = async () => { renderStock(); $("#stDialog").showModal(); await loadStock(); };
$("#stClose").onclick = () => $("#stDialog").close();
// „Ostatnio przyjęte” w oknie: przy numerze paczki 🏷 drukuje jej etykietę ponownie
$("#stRecentOpen").onclick = async () => { renderStock(); $("#stRecentDlg").showModal(); await loadStock(); };
$("#stRecentRefresh").onclick = () => loadStock();
$("#stRecentClose").onclick = () => $("#stRecentDlg").close();
function printPackageLabel(m) {
  if (!m) return;
  log("Etykieta paczki nr " + pn(m), "ok");
  printLabelData([{ ...labelHead(m, m.date), line: lineOfClient(m.client) || "bez trasy", client: m.client, items: labelItems(m) }]);
}

// ---------- raport do druku: osobna strona dla każdej trasy ----------
// Stan magazynu (pranie do wydania) pogrupowany po trasach kierowców + zgłoszenia „do odebrania”.
// Komenda głosowa „drukuj raport” albo przycisk 🖨 przy stanie magazynu.
// numery paczek w raporcie: „12, 15, 18 (3)”
// w raporcie sam numer paczki z miesiąca (bez daty); stare paczki bez numeru miesięcznego — numer globalny
const pkCell = list => list.map(p => p.mno != null ? p.mno : p.no != null ? p.no : "?").join(", ");
async function printReport(spoken) {
  if (local.route.length) {
    const msg = "Najpierw zapisz wyprane pranie na magazyn, potem drukuj raport.";
    if (spoken) await say("Najpierw powiedz zapisz"); else bigAlert(msg);
    log(msg, "warn"); return;
  }
  await Promise.all([loadStock(), loadPickups()]);
  const now = new Date();
  const when = now.toLocaleDateString("pl-PL", { weekday: "long", day: "numeric", month: "long", year: "numeric" }) + ", " + now.toLocaleTimeString("pl-PL", { hour: "2-digit", minute: "2-digit" });
  const clientByName = new Map(cat().clients.map(c => [c.name, c]));
  const lineIdOf = name => { const c = clientByName.get(name); return c && c.lineId && (cat().lines || []).some(l => l.id === c.lineId) ? c.lineId : NONE; };
  const groups = new Map(); // lineId -> { stock: Map(client -> rows), pickups: [] }
  const g = id => { if (!groups.has(id)) groups.set(id, { stock: new Map(), pickups: [] }); return groups.get(id); };
  for (const x of st.stock) { if (x.qty <= 0 && x.kg <= 0) continue; const m = g(lineIdOf(x.client)).stock; if (!m.has(x.client)) m.set(x.client, []); m.get(x.client).push(x); }
  for (const p of pick.list) if (!p.doneAt) g(p.client ? lineIdOf(p.client) : NONE).pickups.push(p);
  const order = [...(cat().lines || []).map(l => l.id), NONE].filter(id => groups.has(id));
  if (!order.length) { const m = "Magazyn jest pusty i nie ma zgłoszeń do odebrania. Nie ma czego drukować."; if (spoken) await say("Magazyn jest pusty"); else bigAlert(m); return; }
  let h = "";
  for (const id of order) {
    const { stock, pickups } = groups.get(id);
    let pcs = 0, kg = 0, npk = 0;
    for (const c of stock.keys()) npk += packagesOf(c).length;
    h += `<div class="rpPage"><div class="rpHead"><h1>Trasa: ${esc(lineName(id))}</h1><div>${esc(when)}</div></div>`;
    h += `<p class="rpMeta">Klientów z praniem: <b>${stock.size}</b> · paczek: <b>${npk}</b>${pickups.length ? ` · do odebrania: <b>${pickups.length}</b>` : ""} · wydrukował(a): ${esc(local.worker || "")}</p>`;
    if (stock.size) {
      h += "<table class='rpT'><thead><tr><th>Klient</th><th>Asortyment</th><th class='n'>Paczek</th><th class='n'>Sztuki</th><th class='n'>Kg</th><th>Numery paczek</th><th class='chk'>✓</th></tr></thead><tbody>";
      for (const [client, rows] of [...stock].sort((a, b) => a[0].localeCompare(b[0], "pl"))) {
        rows.forEach((r, i) => {
          const q = r.unit === "kg" ? null : r.qty, k = r.unit === "kg" ? r.qty : r.unit === "szt_kg" ? r.kg : null;
          if (q) pcs += q; if (k) kg += k;
          const pks = packagesOf(client, r.item, r.unit);
          h += `<tr${i === 0 ? " class='rpFirst'" : ""}><td>${i === 0 ? `<b>${esc(client)}</b>` : ""}</td><td>${esc(r.item)}</td><td class='n'>${pks.length ? `(${pks.length})` : ""}</td><td class='n'>${q != null ? fmtNum(q) : ""}</td><td class='n'>${k != null ? fmtNum(k) : ""}</td><td class='pk'>${pkCell(pks)}</td><td class='chk'>☐</td></tr>`;
        });
      }
      h += `</tbody><tfoot><tr><td colspan="2">Razem</td><td class='n'>(${npk})</td><td class='n'>${fmtNum(pcs)}</td><td class='n'>${fmtNum(r2(kg))}</td><td></td><td></td></tr></tfoot></table>`;
    } else h += "<p>Brak prania w magazynie dla tej trasy.</p>";
    if (pickups.length) {
      h += "<h2>Do odebrania</h2><table class='rpT'><tbody>";
      for (const p of pickups) h += `<tr><td><b>${esc(p.client || ("Nieznany numer " + fmtPhone(p.phone || "")))}</b></td><td>${esc(p.message || "")}</td><td class='n'>${esc(whenText(p.createdAt))}</td><td class='chk'>☐</td></tr>`;
      h += "</tbody></table>";
    }
    h += `<div class="rpSign"><span>Wydał(a): ……………………</span><span>Kierowca: ……………………</span></div></div>`;
  }
  log("Raport: " + order.length + (order.length === 1 ? " trasa" : " tras"), "ok");
  if (spoken) await say("Drukuję raport", { thenListen: false });
  doPrint(h, "A4", "rp");
}
$("#stPrint").onclick = () => printReport(false);
// druk: treść do #printArea, rozmiar strony ustawiany na czas drukowania (A4 albo etykieta)
function doPrint(html, pageSize, kind) {
  $("#printArea").innerHTML = html;
  $("#printArea").className = kind;
  let ps = document.getElementById("printPage");
  if (!ps) { ps = document.createElement("style"); ps.id = "printPage"; document.head.append(ps); }
  ps.textContent = `@page{size:${pageSize};margin:${kind === "lb" ? "0" : "14mm"}}`;
  document.body.classList.add("printing");
  setTimeout(() => { window.print(); document.body.classList.remove("printing"); }, 50);
}

// ---------- etykiety 57×32 mm (drukarka AIMO 650) ----------
// Jedna etykieta na klienta z praniem w magazynie: trasa, klient (duże litery), asortyment, data.
// Etykieta drukuje się przy zapisie wpisu na magazyn; etykieta testowa w Ustawieniach.
const LABEL_SIZE = "57mm 32mm";
const fitPt = (text, maxPt, widthChars) => Math.max(7, Math.min(maxPt, Math.floor(maxPt * widthChars / Math.max(text.length, 1))));
// treść etykiety; rozmiary (pościel, prześcieradła, ręczniki) w kolumnie, każdy w osobnym wierszu
function labelItems(e) {
  if (!hasParts(e)) return e.item + " " + fmtEntry(e);
  const names = partNames(e.item, e.parts.length);
  return e.item + " " + fmtQty(e.kg, "kg") + " · " + fmtQty(e.qty, "szt") + "\n" + names.map((n, i) => e.parts[i] ? n + " " + fmtNum(e.parts[i]) : "").filter(Boolean).join("\n");
}
// kod QR na etykiecie (opcja administratora): adres pralni z numerem paczki — kierowca skanuje go telefonem
const qrText = no => location.origin + "/pralnia?p=" + no;
function qrRows(text) {
  if (typeof qrcode !== "function") return null;
  const q = qrcode(0, "M"); q.addData(text); q.make();
  const n = q.getModuleCount(), rows = [];
  for (let r = 0; r < n; r++) { let row = ""; for (let c = 0; c < n; c++) row += q.isDark(r, c) ? "1" : "0"; rows.push(row); }
  return rows;
}
function qrSvg(rows) {
  const n = rows.length, q = 2; // 2 moduły marginesu
  let d = "";
  rows.forEach((row, y) => { for (let x = 0; x < n; x++) if (row[x] === "1") d += `M${x + q} ${y + q}h1v1h-1z`; });
  return `<svg class="lbQr" viewBox="0 0 ${n + 2 * q} ${n + 2 * q}" shape-rendering="crispEdges"><path d="${d}" fill="#000"/></svg>`;
}
function labelHtml({ no, line, client, items, date, qr }) {
  const lines = items.split("\n").length, col = lines > 1, many = lines > 4;
  return `<div class="lbl${qr ? " qr" : ""}">${qr ? qrSvg(qr) : ""}<div class="lbTop"><span class="lbHead">${no != null ? `<span class="lbNo">${esc(String(no))}</span>` : ""}${esc(date)}</span><span class="lbLine">${esc(line || "")}</span></div>` +
    `<div class="lbClient" style="font-size:${fitPt(client, many ? 10 : col ? 12 : 15, Math.round((many ? 20 : col ? 17 : 14) * (qr ? 0.63 : 1)))}pt${col ? ";max-height:" + (many ? 5 : 7) + "mm" : ""}">${esc(client)}</div>` +
    `<div class="lbItems" style="font-size:${many ? 5.8 : col ? 7 : items.length > 60 ? 6.5 : 8}pt${col ? ";max-height:" + (many ? 15 : 13) + "mm" : ""}">${esc(items)}</div></div>`;
}
// nagłówek etykiety: duży numer w miesiącu, po dwóch spacjach „-31/12 - 18:30” (dzień/miesiąc - godzina przyjęcia); pk = numer paczki w kodzie QR
function labelHead(e, when) {
  const d = new Date(when || e.at || e.date || Date.now());
  const dm = String(d.getDate()).padStart(2, "0") + "/" + String(d.getMonth() + 1).padStart(2, "0");
  const big = e.mno ?? e.no;
  return { no: big ?? undefined, pk: e.no ?? undefined, date: (big != null ? "\u00a0\u00a0-" : "") + dm + " - " + d.toLocaleTimeString("pl-PL", { hour: "2-digit", minute: "2-digit" }) };
}
// Etykiety idą na drukarkę wybraną w Ustawieniach przez program pomocniczy na tym komputerze
// (bez okna drukowania). Bez programu albo bez wybranej drukarki: zwykłe okno drukowania Chrome.
const HELPER = "http://127.0.0.1:47800";
const asciiJson = o => JSON.stringify(o).replace(/[\u007f-\uffff]/g, c => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"));
async function printLabelData(list) {
  if ((local.settings || {}).labelQr) list = list.map(l => (l.pk ?? l.no) != null ? { ...l, qr: qrRows(qrText(l.pk ?? l.no)) } : l);
  if (local.labelPrinter) {
    try {
      const ctrl = new AbortController(); const tm = setTimeout(() => ctrl.abort(), 15000);
      const r = await fetch(HELPER + "/etykiety", { method: "POST", mode: "cors", headers: { "Content-Type": "application/json" }, body: asciiJson({ printer: local.labelPrinter, w: 57, h: 32, labels: list }), signal: ctrl.signal });
      clearTimeout(tm);
      if (!r.ok) throw new Error(await r.text());
      return;
    } catch (e) { log("Drukarka etykiet bez okna nie zadziałała (" + (e.message || "brak programu") + "). Otwieram okno drukowania.", "warn"); }
  }
  doPrint(list.map(labelHtml).join(""), LABEL_SIZE, "lb");
}
function printEntryLabels(entries) {
  const now = Date.now();
  printLabelData(entries.map(e => ({ ...labelHead(e, e.at || now), line: lineOfClient(e.client) || "bez trasy", client: e.client, items: labelItems(e) })));
}
function printTestLabel() {
  const c = cat().clients[0];
  printLabelData([{ ...labelHead({ mno: 12, no: 123 }), line: c ? lineOfClient(c.name) || "Trasa" : "Trasa", client: c ? c.name : "Hotel Pod Lipami",
    items: "pościel 20 szt. · 8 kg · ręczniki 35 szt. · 12,5 kg" }]);
}
// wybór drukarki etykiet (lista z programu pomocniczego), zapamiętany na tym komputerze
async function loadPrinters() {
  const sel = $("#lbPrinter"), info = $("#lbInfo");
  info.textContent = "Pobieram listę drukarek…";
  try {
    const r = await fetch(HELPER + "/drukarki", { mode: "cors" });
    if (!r.ok) throw new Error();
    const d = await r.json();
    const names = [].concat(d.printers || []);
    if (local.labelPrinter && !names.includes(local.labelPrinter)) names.push(local.labelPrinter);
    sel.innerHTML = "<option value=''>— okno drukowania Chrome —</option>" + names.map(n => `<option ${n === local.labelPrinter ? "selected" : ""}>${esc(n)}</option>`).join("");
    info.textContent = "Drukarka domyślna Windows: " + (d.default || "?") + ". Raport A4 idzie na domyślną drukarkę.";
  } catch (e) {
    sel.innerHTML = "<option value=''>— okno drukowania Chrome —</option>" + (local.labelPrinter ? `<option selected>${esc(local.labelPrinter)}</option>` : "");
    info.innerHTML = "Program pomocniczy nie odpowiada. Zainstaluj nową wersję ze strony <a href='/kiosk'>/kiosk</a>.";
  }
}
$("#lbPrinter").onchange = e => { local.labelPrinter = e.target.value || ""; savePrefs(); };
$("#lbRefresh").onclick = loadPrinters;
if (local.labelPrinter) $("#lbPrinter").innerHTML = `<option value=''>— okno drukowania Chrome —</option><option selected>${esc(local.labelPrinter)}</option>`;
$("#lbTest").onclick = printTestLabel;
$("#commitCancel").onclick = () => { cancelCommit(); };
$("#sAutoSave").checked = autoSave();
function renderCommitSec() { $("#sCommitSec").value = commitMs() / 1000; $("#sCommitSecTxt").textContent = commitMs() / 1000; }
$("#sCommitSec").onchange = e => { local.commitSec = Math.min(60, Math.max(1, Math.round(Number(e.target.value) || 4))); renderCommitSec(); savePrefs(); };
renderCommitSec();
$("#sAutoSave").onchange = e => { local.autoSave = e.target.checked; savePrefs(); };
$("#sAutoLabel").checked = autoLabel();
$("#sAutoLabel").onchange = e => { local.autoLabel = e.target.checked; savePrefs(); };
// zgłoszenia „Do odebrania” w Magazynie: domyślnie ukryte, włącza się w Ustawieniach
function renderPickupsShown() { $("#sShowPickups").checked = !!local.showPickups; $("#pickups").style.display = local.showPickups ? "" : "none"; $("#pickups").hidden = false; }
$("#sShowPickups").onchange = e => { local.showPickups = e.target.checked; renderPickupsShown(); savePrefs(); };
renderPickupsShown();

// ---------- ustawienia stanowiska: przeglądarka + konto (baza) + program pomocniczy ----------
// Chrome na stanowisku może czyścić dane strony przy zamknięciu. Dlatego ustawienia pedału
// i drukarki zapisujemy w trzech miejscach, a przy starcie bierzemy najnowsze (pole `at`).
const PREF_KEYS = ["ptt", "pttKey", "autoSave", "autoLabel", "repeat", "labelPrinter", "commitSec", "showPickups"];
const isDesktop = !/Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent); // telefony nie pytają programu na 127.0.0.1
function prefsOf() { const p = { at: local.prefsAt || 0 }; for (const k of PREF_KEYS) if (local[k] !== undefined) p[k] = local[k]; return p; }
function savePrefs() {
  local.prefsAt = Date.now(); save();
  const p = prefsOf();
  api("preferencje", { method: "PUT", body: p }).catch(() => {});
  if (isDesktop) fetch(HELPER + "/ustawienia", { method: "POST", mode: "cors", headers: { "Content-Type": "application/json" }, body: asciiJson(p) }).catch(() => {});
}
function applyPrefs(p, from) {
  if (!p || typeof p !== "object" || !(p.at > (local.prefsAt || 0))) return false;
  for (const k of PREF_KEYS) if (k in p) local[k] = p[k];
  local.prefsAt = p.at; save();
  $("#sRepeat").checked = local.repeat !== false;
  $("#sAutoSave").checked = autoSave(); $("#sAutoLabel").checked = autoLabel(); renderCommitSec(); renderPickupsShown();
  if (local.labelPrinter) $("#lbPrinter").innerHTML = `<option value=''>— okno drukowania Chrome —</option><option selected>${esc(local.labelPrinter)}</option>`;
  renderPttSettings(); ui();
  log("Przywrócono ustawienia pedału i drukarki (" + from + ")", "ok");
  return true;
}
async function loadHelperPrefs() {
  if (!isDesktop) return;
  try {
    const ctrl = new AbortController(); const tm = setTimeout(() => ctrl.abort(), 3000);
    const r = await fetch(HELPER + "/ustawienia", { mode: "cors", signal: ctrl.signal });
    clearTimeout(tm);
    if (!r.ok) return;
    const p = await r.json();
    // program działa, więc to stanowisko: przywróć też przycisk ⏻ (jeśli Chrome wyczyścił dane)
    try { if (localStorage.getItem("gtm-kiosk") !== "1") { localStorage.setItem("gtm-kiosk", "1"); const sc = document.createElement("script"); sc.src = "/kiosk/wylacz.js"; document.body.append(sc); } } catch (e) {}
    if (!applyPrefs(p, "z tego komputera") && (local.prefsAt || 0) > (p.at || 0)) {
      fetch(HELPER + "/ustawienia", { method: "POST", mode: "cors", headers: { "Content-Type": "application/json" }, body: asciiJson(prefsOf()) }).catch(() => {});
    }
  } catch (e) {}
}

// ---------- trasa kierowcy ----------
// 1. trasa (np. „Sanok”) -> 2. klienci tej trasy: pranie w magazynie i zgłoszenia „do odebrania”
// -> 3. pranie klienta z magazynu (ilość podpowiada stan) -> koniec trasy: mail i zdjęcie z magazynu.
const ALL = "*", NONE = "-";
const drv = { client: null };
const inLine = (c, line) => !line || line === ALL || (line === NONE ? !c.lineId : c.lineId === line);
const lineName = id => id === ALL ? "Wszyscy klienci" : id === NONE ? "Klienci bez trasy" : ((cat().lines || []).find(l => l.id === id)?.name || "");
// do zabrania: stan magazynu minus to, co już jest w bieżącej trasie i w niewysłanych trasach
function available() {
  const m = new Map();
  for (const s of st.stock) m.set(skey(s.client, s.item, s.unit), { ...s });
  const take = r => { const cur = m.get(skey(r.client, r.item, r.unit)); if (cur) { cur.qty = r2(cur.qty - r.qty); cur.kg = r2(cur.kg - (r.kg || 0)); if (hasParts(cur) && hasParts(r)) cur.parts = cur.parts.map((v, i) => v - (r.parts[i] || 0)); } };
  local.drv.route.forEach(take);
  local.pending.filter(p => p.kind !== "magazyn" && !p.saved).forEach(p => (p.route || []).forEach(take));
  return [...m.values()].filter(s => s.qty > 0 || s.kg > 0);
}
function renderDrive() {
  if (!$("#dLines")) return;
  const line = local.drv.line;
  // trasa usunięta przez kierownika w międzyczasie
  if (line && line !== ALL && line !== NONE && !(cat().lines || []).some(l => l.id === line)) local.drv.line = "";
  const on = !!local.drv.line;
  $("#dLineStep").hidden = on; $("#dRun").hidden = !on;
  $("#dSideLine").textContent = on ? "· " + lineName(local.drv.line) : "";
  renderDriveSummary();
  if (!on) { renderDriveLines(); return; }
  $("#dLineName").textContent = "Trasa: " + lineName(local.drv.line);
  const c = drv.client && cat().clients.find(x => x.id === drv.client.id);
  if (!c) drv.client = null;
  $("#dClientStep").hidden = !!c; $("#dItemStep").hidden = !c;
  renderClientGeo();
  if (c) renderDriveItems(c); else renderDriveClients();
}
function renderDriveLines() {
  const av = available();
  const ids = (cat().lines || []).map(l => l.id);
  if (cat().clients.some(c => !c.lineId)) ids.push(NONE);
  ids.push(ALL);
  const box = $("#dLines"); box.innerHTML = "";
  if (!(cat().lines || []).length) box.innerHTML = "<div class='empty'>Nie ma jeszcze tras. Kierownik dodaje je w zakładce Klienci.</div>";
  for (const id of ids) {
    const cl = cat().clients.filter(c => inLine(c, id));
    const names = new Set(cl.map(c => c.name));
    const withStock = new Set(av.filter(s => names.has(s.client)).map(s => s.client)).size;
    const b = document.createElement("button");
    b.className = "tile";
    b.innerHTML = `<span>${esc(lineName(id))}</span>${withStock ? `<span class='got'>📦 ${withStock} ${withStock === 1 ? "klient" : "klientów"} z praniem do zawiezienia</span>` : "<span class='sub'>nic do zawiezienia</span>"}`;
    b.onclick = () => { local.drv.line = id; drv.client = null; save(); renderDrive(); window.scrollTo({ top: 0, behavior: "smooth" }); };
    box.append(b);
  }
}
function renderDriveClients() {
  // tylko klienci, dla których jest coś do zawiezienia (albo już coś w trasie)
  const av = available();
  const inRoute = new Set(local.drv.route.map(r => r.client));
  const list = cat().clients.filter(c => inLine(c, local.drv.line))
    .map(c => ({ c, n: av.some(s => s.client === c.name) ? drvOpenCount(c.name) : 0 }))
    .filter(x => x.n > 0 || inRoute.has(x.c.name))
    .sort((a, b) => byUse(a.c, b.c, "visits"));
  const box = $("#dClients"); box.innerHTML = "";
  if (!list.length) { box.innerHTML = "<div class='empty'>Na tej trasie nie ma nic do zawiezienia.</div>"; return; }
  for (const { c, n } of list) {
    const b = document.createElement("button");
    b.className = "tile" + (inRoute.has(c.name) ? " done" : "");
    b.innerHTML = `<span>${esc(c.name)}</span>` +
      `<span class='sub'>${n ? `📦 ${n} ${n === 1 ? "paczka" : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? "paczki" : "paczek"} do zabrania` : "wszystko już w trasie"}</span>` +
      (inRoute.has(c.name) ? `<span class='got'>✓ w trasie</span>` : "");
    b.onclick = () => drvPick(c);
    box.append(b);
  }
}
function drvPick(c) {
  if (!local.drv.line) local.drv.line = c.lineId || ALL;
  drv.client = c; save(); renderDrive(); window.scrollTo({ top: 0, behavior: "smooth" });
}
function drvAdd(c, item, e) {
  if (!local.drv.routeId) local.drv.routeId = newId();
  local.drv.route.push({ client: c.name, item, ...e, t: Date.now() });
  save(); renderDrive();
}
// paczki do zabrania: z serwera, bez tych w niewysłanych trasach (te w bieżącej trasie są zaznaczone)
function drvPackages(client) {
  const sent = new Set(local.pending.filter(p => p.kind !== "magazyn" && !p.saved).flatMap(p => (p.route || []).map(r => r.pkg).filter(Boolean)));
  return st.packages.filter(p => p.client === client && p.no != null && !sent.has(p.no)).sort((x, y) => x.no - y.no);
}
const pkgEntry = p => ({ ...(p.unit === "szt_kg" ? { unit: p.unit, qty: p.qty, kg: p.kg, ...(hasParts(p) ? { parts: [...p.parts] } : {}) } : { unit: p.unit, qty: p.qty }), ...(p.m2 ? { m2: p.m2 } : {}), pkg: p.no, pn: pn(p) });
// pranie bez numeru paczki (korekty, stare przyjęcia): stan minus paczki jeszcze niezaznaczone
function drvLeftovers(client) {
  const chosen = new Set(local.drv.route.filter(r => r.client === client && r.pkg).map(r => r.pkg));
  const open = drvPackages(client).filter(p => !chosen.has(p.no));
  return available().filter(s => s.client === client).map(s => {
    const mine = open.filter(p => p.item === s.item && p.unit === s.unit);
    const qty = r2(s.qty - mine.reduce((a, p) => a + p.qty, 0)), kg = r2(s.kg - mine.reduce((a, p) => a + (p.kg || 0), 0));
    return { ...s, qty, kg, parts: undefined };
  }).filter(s => s.qty > 0.001);
}
function drvOpenCount(client) {
  const chosen = new Set(local.drv.route.filter(r => r.pkg).map(r => r.pkg));
  return drvPackages(client).filter(p => !chosen.has(p.no)).length + drvLeftovers(client).length;
}
function renderDriveItems(c) {
  $("#dClientName").textContent = c.name;
  const pk = drvPackages(c.name);
  const inRoute = new Map(local.drv.route.map((r, i) => [r.client === c.name && r.pkg ? r.pkg : null, i]));
  const box = $("#dItems"); box.innerHTML = "";
  // paczki z numerami (jak na wydrukowanym raporcie): dotknięcie zaznacza / odznacza
  for (const p of pk) {
    const on = inRoute.has(p.no);
    const b = document.createElement("button");
    b.className = "tile pkg" + (on ? " done" : "");
    b.innerHTML = `<span>${on ? "☑" : "☐"} Paczka nr ${esc(pn(p))}</span><span class='sub'>${esc(p.item)} · ${fmtEntry(p)}</span>` + (on ? "<span class='got'>✓ w trasie</span>" : "");
    b.onclick = () => {
      if (on) { local.drv.route.splice(inRoute.get(p.no), 1); if (!local.drv.route.length) local.drv.routeId = null; save(); renderDrive(); }
      else drvAdd(c, p.item, pkgEntry(p));
    };
    box.append(b);
  }
  // reszta bez numeru paczki (np. po korekcie stanu): zabiera się całość
  for (const s of drvLeftovers(c.name)) {
    const b = document.createElement("button");
    b.className = "tile";
    b.innerHTML = `<span>☐ ${esc(s.item)} – bez numeru</span><span class='sub'>${fmtEntry(s)}</span><span class='sub'>dotknij – zabierz całość</span>`;
    b.onclick = () => drvAdd(c, s.item, s.unit === "szt_kg" ? { unit: s.unit, qty: s.qty, kg: s.kg } : { unit: s.unit, qty: s.qty });
    box.append(b);
  }
  // bez numeru już w trasie
  for (const r of local.drv.route.filter(r => r.client === c.name && !r.pkg)) {
    const b = document.createElement("button");
    b.className = "tile done"; b.disabled = true;
    b.innerHTML = `<span>☑ ${esc(r.item)} – bez numeru</span><span class='got'>✓ w trasie: ${fmtEntry(r)}</span>`;
    box.append(b);
  }
  $("#dAll").hidden = !drvOpenCount(c.name);
  if (!box.children.length) box.innerHTML = "<div class='empty'>Dla tego klienta nie ma nic w magazynie.</div>";
}
$("#dAll").onclick = () => {
  const c = drv.client; if (!c) return;
  const chosen = new Set(local.drv.route.filter(r => r.pkg).map(r => r.pkg));
  const left = drvLeftovers(c.name);
  for (const p of drvPackages(c.name)) if (!chosen.has(p.no)) drvAdd(c, p.item, pkgEntry(p));
  for (const s of left) drvAdd(c, s.item, s.unit === "szt_kg" ? { unit: s.unit, qty: s.qty, kg: s.kg } : { unit: s.unit, qty: s.qty });
};
$("#dBack").onclick = () => { drv.client = null; renderDrive(); };
$("#dLineBack").onclick = () => { local.drv.line = ""; drv.client = null; save(); renderDrive(); };
function renderDriveSummary() {
  const route = local.drv.route;
  if (!route.length) { $("#dSummary").innerHTML = "Brak wpisów. Wybierz klienta i pranie z magazynu."; return; }
  const byClient = new Map();
  route.forEach((r, i) => { if (!byClient.has(r.client)) byClient.set(r.client, []); byClient.get(r.client).push(i); });
  let h = "";
  for (const [c, idx] of byClient) {
    h += `<div class='rClient'>${esc(c)}</div>`;
    for (const i of idx) { const r = route[i]; h += `<div class='rRow'><span class='nm'>${r.pkg ? "<b>nr " + esc(String(r.pn ?? r.pkg)) + "</b> " : ""}${esc(r.item)}</span><span class='q'>${fmtEntry(r)}</span><button data-del='${i}' aria-label='Usuń wpis' title='Usuń wpis'>✕</button></div>`; }
  }
  const npk = route.filter(r => r.pkg).length;
  h += `<div class='rTotal'>Klientów: <b>${byClient.size}</b> · ${npk ? `paczek: <b>${npk}</b>` : `wpisów: <b>${route.length}</b>`}</div>`;
  $("#dSummary").innerHTML = h;
  $("#dSummary").querySelectorAll("[data-del]").forEach(b => b.onclick = async () => {
    const r = route[+b.dataset.del]; if (!r) return;
    if (!await bigYes(`Usunąć z trasy: ${r.client} – ${r.pkg ? "paczka nr " + (r.pn ?? r.pkg) + ", " : ""}${r.item} ${fmtEntry(r)}? Pranie wróci do magazynu.`)) return;
    route.splice(+b.dataset.del, 1); if (!route.length) local.drv.routeId = null;
    save(); renderDrive();
  });
}
$("#dCopy").onclick = () => { navigator.clipboard?.writeText(summaryText(local.drv.route)); };
$("#dClear").onclick = async () => { if (await bigYes("Usunąć wszystkie wpisy bieżącej trasy? Pranie wróci do magazynu.")) { local.drv.route = []; local.drv.routeId = null; drv.client = null; save(); renderDrive(); } };
// ---------- skanowanie kodu QR z etykiety (telefon kierowcy) ----------
// kod QR zawiera adres …/pralnia?p=<nr paczki>; sam numer też jest przyjmowany
const scanNo = text => { const t = String(text || "").trim(); const m = t.match(/[?&]p=(\d+)/) || t.match(/^(\d+)$/); return m ? +m[1] : null; };
function scanBeep(ok) {
  try { navigator.vibrate?.(ok ? 80 : [60, 60, 60]); } catch (e) {}
  try {
    const a = scanBeep.ctx || (scanBeep.ctx = new (window.AudioContext || window.webkitAudioContext)());
    const o = a.createOscillator(), g = a.createGain(); o.frequency.value = ok ? 1200 : 300; g.gain.value = .15;
    o.connect(g); g.connect(a.destination); o.start(); o.stop(a.currentTime + (ok ? .12 : .35));
  } catch (e) {}
}
// dodaje paczkę do bieżącej trasy kierowcy; zwraca {ok, msg}
async function drvAddPackage(no) {
  const sent = local.pending.filter(p => p.kind !== "magazyn" && !p.saved).some(p => (p.route || []).some(r => r.pkg === no));
  if (sent) return { ok: false, msg: `Ta paczka jest już w wysłanej trasie.` };
  const inRoute = local.drv.route.find(r => r.pkg === no);
  if (inRoute) return { ok: false, msg: `Paczka nr ${inRoute.pn ?? no} (${inRoute.client}) jest już w trasie.` };
  let p = st.packages.find(x => x.no === no);
  if (!p) { await loadStock(); p = st.packages.find(x => x.no === no); }
  if (!p) return { ok: false, msg: `Tej paczki nie ma w magazynie (już wydana albo usunięta).` };
  const c = cat().clients.find(x => x.name === p.client);
  if (!c) return { ok: false, msg: `Paczka nr ${pn(p)}: nie znam klienta „${p.client}”.` };
  const other = local.drv.line && !inLine(c, local.drv.line);
  if (!local.drv.line) local.drv.line = c.lineId || ALL;
  drvAdd(c, p.item, pkgEntry(p));
  return { ok: true, msg: `✓ Paczka nr ${pn(p)} – ${c.name}, ${p.item} ${fmtEntry(p)}` + (other ? " (klient z innej trasy)" : "") };
}
const scan = { stream: null, timer: 0, last: "", lastAt: 0, busy: false, det: null, cv: null, n: 0 };
function loadJsQr() {
  if (window.jsQR) return Promise.resolve();
  return loadJsQr.p || (loadJsQr.p = new Promise((ok, bad) => { const s = document.createElement("script"); s.src = "/pralnia/jsqr.js"; s.onload = ok; s.onerror = () => { loadJsQr.p = null; bad(new Error("brak programu do kodów")); }; document.head.append(s); }));
}
async function scanFrame() {
  const v = $("#scanVideo");
  if (!scan.stream || v.readyState < 2 || scan.busy) return;
  scan.busy = true;
  try {
    let text = null;
    if (scan.det) { const r = await scan.det.detect(v); text = r[0]?.rawValue || null; }
    else if (window.jsQR) {
      const w = Math.min(640, v.videoWidth), h = Math.round(v.videoHeight * w / v.videoWidth);
      const cv = scan.cv || (scan.cv = document.createElement("canvas")); cv.width = w; cv.height = h;
      const g = cv.getContext("2d", { willReadFrequently: true }); g.drawImage(v, 0, 0, w, h);
      text = jsQR(g.getImageData(0, 0, w, h).data, w, h, { inversionAttempts: "dontInvert" })?.data || null;
    }
    // ten sam kod przed aparatem: nie powtarzamy przez 3 s
    if (text && (text !== scan.last || Date.now() - scan.lastAt > 3000)) {
      scan.last = text; scan.lastAt = Date.now();
      const no = scanNo(text);
      const r = no == null ? { ok: false, msg: "To nie jest kod paczki z etykiety pralni." } : await drvAddPackage(no);
      scanBeep(r.ok);
      $("#scanMsg").textContent = r.msg; $("#scanMsg").className = r.ok ? "ok" : "bad";
      $("#scanBox").className = r.ok ? "ok" : "bad";
      setTimeout(() => { if ($("#scanBox").className) $("#scanBox").className = ""; }, 900);
      if (r.ok) { const li = document.createElement("li"); li.textContent = r.msg.replace(/^✓ /, ""); $("#scanList").prepend(li); scan.n++; }
    }
  } catch (e) {}
  scan.busy = false;
}
function scanStop() {
  clearInterval(scan.timer); scan.timer = 0;
  if (scan.stream) scan.stream.getTracks().forEach(t => t.stop());
  scan.stream = null; $("#scanVideo").srcObject = null;
}
async function scanOpen() {
  if (!navigator.mediaDevices?.getUserMedia) { bigAlert("Ta przeglądarka nie ma dostępu do aparatu. Otwórz aplikację w Chrome lub Safari (adres https)."); return; }
  $("#scanList").innerHTML = ""; scan.n = 0; scan.last = "";
  $("#scanMsg").textContent = "Uruchamiam aparat…"; $("#scanMsg").className = ""; $("#scanBox").className = "";
  $("#scanDlg").showModal();
  loadStock();
  try {
    if ("BarcodeDetector" in window && (await BarcodeDetector.getSupportedFormats()).includes("qr_code")) scan.det = new BarcodeDetector({ formats: ["qr_code"] });
    else { scan.det = null; await loadJsQr(); }
    scan.stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
    if (!$("#scanDlg").open) { scanStop(); return; }
    const v = $("#scanVideo"); v.srcObject = scan.stream; await v.play();
    $("#scanMsg").textContent = "Nakieruj aparat na kod QR z etykiety paczki.";
    scan.timer = setInterval(scanFrame, 200);
  } catch (e) {
    scanStop();
    $("#scanMsg").textContent = e && e.name === "NotAllowedError" ? "Brak zgody na aparat. Zezwól na aparat dla tej strony w ustawieniach przeglądarki i spróbuj ponownie." : "Nie udało się uruchomić aparatu: " + (e?.message || e);
    $("#scanMsg").className = "bad";
  }
}
$("#dScan").onclick = scanOpen;
$("#scanDone").onclick = () => $("#scanDlg").close();
$("#scanDlg").addEventListener("close", () => { scanStop(); renderDrive(); });
// kod zeskanowany zwykłym aparatem telefonu otwiera /pralnia?p=<nr>: paczka trafia do trasy kierowcy
async function openedPackage() {
  const no = scanNo(location.search); if (no == null) return;
  history.replaceState(null, "", location.pathname + location.hash);
  if (!local.canDrive) { bigAlert(`To kod paczki. Do trasy dodaje ją kierowca.`); return; }
  document.querySelector("nav button[data-tab=trasa]")?.click();
  const r = await drvAddPackage(no);
  scanBeep(r.ok); bigAlert(r.msg);
}
// ---------- ustawienia pralni (administrator) i data trasy ----------
const todayKey = () => dk(new Date());
function applySettings() {
  const st = local.settings || {};
  $("#voiceBox").hidden = !!st.hideVoice; $("#voiceSettings").hidden = !!st.hideVoice;
  if (st.hideVoice && running) stop();
  $("#dDateBox").hidden = !!st.hideRouteDate;
  if (!$("#dDate").value) $("#dDate").value = todayKey();
  $("#aHideVoice").checked = !!st.hideVoice; $("#aHideDate").checked = !!st.hideRouteDate; $("#aLabelQr").checked = !!st.labelQr;
}
async function saveSettings(body, out = "#aSaved") {
  try { local.settings = await api("ustawienia", { method: "PUT", body }); save(); $(out).textContent = "Zapisano."; }
  catch (e) { bigAlert("Nie zapisano: " + e.message); }
  applySettings();
}
$("#aHideVoice").onchange = e => saveSettings({ hideVoice: e.target.checked });
$("#aHideDate").onchange = e => saveSettings({ hideRouteDate: e.target.checked });
// drukowanie QR może zmienić każdy pracownik pralni (ustawienie wspólne)
$("#aLabelQr").onchange = e => saveSettings({ labelQr: e.target.checked }, "#qrSaved");
// data trasy: wybrany dzień z obecną godziną (żeby kolejność tras w dniu została); ukryta albo dzisiejsza — teraz
function routeDate() {
  const v = $("#dDate").value;
  if ((local.settings || {}).hideRouteDate || !v || v === todayKey()) return new Date().toISOString();
  const [y, m, d] = v.split("-").map(Number), now = new Date();
  return new Date(y, m - 1, d, now.getHours(), now.getMinutes(), now.getSeconds()).toISOString();
}

$("#dSend").onclick = async () => {
  const d = local.drv;
  if (!d.route.length) { bigAlert("Trasa jest pusta."); return; }
  const date = routeDate();
  const other = dk(date) !== todayKey() ? ` z datą ${new Date(date).toLocaleDateString("pl-PL")}` : "";
  if (!await bigYes(`Zakończyć trasę${other} i wysłać podsumowanie?`)) return;
  const device = await deviceHints();
  const named = d.line && d.line !== ALL && d.line !== NONE ? lineName(d.line) : undefined;
  local.pending.push({ kind: "trasa", id: d.routeId || newId(), line: named, worker: local.worker, date, device, route: plain(d.route) });
  d.route = []; d.routeId = null; d.line = ""; drv.client = null; save(); renderDrive();
  $("#dDate").value = todayKey();
  const ok = await flushPending(true);
  bigAlert(ok ? "Koniec trasy. Podsumowanie wysłane." : "Nie udało się wysłać. Trasa czeka na tym urządzeniu i wyśle się sama, gdy wróci połączenie.");
};

// ---------- trasy kierowców (zakładka Klienci, kierownik) ----------
const lineOptions = sel => "<option value=''>— bez trasy —</option>" + (cat().lines || []).map(l => `<option value='${esc(l.id)}' ${l.id === sel ? "selected" : ""}>${esc(l.name)}</option>`).join("");
function renderLines() {
  const ul = $("#lList"); if (!ul) return;
  const lines = cat().lines || [];
  ul.innerHTML = lines.length ? "" : "<li class='small'>Brak tras.</li>";
  for (const l of lines) {
    const n = cat().clients.filter(c => c.lineId === l.id).length;
    const li = document.createElement("li");
    li.innerHTML = `<span><b>${esc(l.name)}</b> <span class='small'>· ${n} ${n === 1 ? "klient" : "klientów"}</span></span>${local.isAdmin ? "<span class='row' style='justify-content:flex-end'><button class='btn' data-e>Zmień nazwę</button><button class='btn del' data-d>Usuń</button></span>" : ""}`;
    if (!local.isAdmin) { ul.append(li); continue; }
    li.querySelector("[data-e]").onclick = async () => {
      const name = await ask("Nazwa trasy:", l.name); if (!name || !name.trim()) return;
      try { await api("linie", { method: "PUT", body: { id: l.id, name: name.trim() } }); } catch (e) { bigAlert("Nie zapisano: " + e.message); }
      loadCatalog();
    };
    li.querySelector("[data-d]").onclick = async () => {
      if (!await bigYes(`Usunąć trasę „${l.name}”? Klienci zostaną, tylko bez przypisanej trasy.`)) return;
      try { await api("linie?id=" + encodeURIComponent(l.id), { method: "DELETE" }); } catch (e) { bigAlert(e.message); }
      loadCatalog();
    };
    ul.append(li);
  }
  const keep = $("#cLine").value;
  $("#cLine").innerHTML = lineOptions(keep);
}
$("#lAdd").onclick = async () => {
  const name = $("#lName").value.trim(); if (!name) return;
  try { await api("linie", { method: "POST", body: { name } }); $("#lName").value = ""; } catch (e) { bigAlert("Nie dodano: " + e.message); }
  loadCatalog();
};

// wylogowanie: niewysłane wpisy zostają na urządzeniu i wyślą się po ponownym zalogowaniu
$("#logout").onclick = async () => {
  if (local.pending.length && !await bigYes("Na tym urządzeniu czekają niewysłane wpisy. Zostaną tutaj i wyślą się po ponownym zalogowaniu. Wylogować?")) return;
  try { await fetch("/api/wyloguj", { method: "POST" }); } catch (e) {}
  location.href = "/login";
};
// ---------- lista obecności (dawna „Lista Obecności Brzozów”) ----------
// Kafelki pracowników; dotknięcie otwiera okno z godziną rozpoczęcia i zakończenia pracy w wybranym dniu.
const ob = { day: dk(new Date()), people: [], shifts: [], rates: {}, mYear: new Date().getFullYear(), mMonth: new Date().getMonth(), edit: null };
const hm = d => { const x = new Date(d); return String(x.getHours()).padStart(2, "0") + ":" + String(x.getMinutes()).padStart(2, "0"); };
const minsText = m => { const h = Math.floor(m / 60), r = Math.round(m % 60); return r ? `${h} h ${r} min` : `${h} h`; };
const dayStart = key => { const [y, m, d] = key.split("-").map(Number); return new Date(y, m - 1, d); };
async function loadObec() {
  $("#oDay").value = ob.day;
  const from = dayStart(ob.day), to = new Date(from.getFullYear(), from.getMonth(), from.getDate() + 1);
  try { const d = await api(`obecnosc?od=${from.toISOString()}&do=${to.toISOString()}`); ob.people = d.people; ob.shifts = d.shifts; }
  catch (e) { $("#oPeople").innerHTML = `<div class='empty'>Nie można pobrać listy: ${esc(e.message)}</div>`; return; }
  renderObec();
  if (local.isAdmin) { renderPersons(); loadObecDayCost(from, to); }
  if (local.canManage) loadObecMonth();
}
// ---------- koszt pracy i wartość prania (tylko administrator) ----------
// koszt = godziny × koszt roboczogodziny pracownika; wartość = paczki wyprane tego dnia × cena z cennika klienta
const plPaczki = n => n === 1 ? "paczka" : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? "paczki" : "paczek";
const zlOr = v => v.toLocaleString("pl-PL", { style: "currency", currency: "PLN" });
const costNotes = d => [
  d.noRate?.length ? `bez stawki: ${d.noRate.map(esc).join(", ")}` : "",
  d.open ? `${d.open} ${d.open === 1 ? "osoba jeszcze pracuje" : "osoby jeszcze pracują"} (nie wliczono)` : "",
  d.noPrice?.length ? `bez ceny w cenniku: ${d.noPrice.map(esc).join(", ")}` : "",
].filter(Boolean);
async function loadObecDayCost(from, to) {
  const box = $("#oDayCost");
  let d; try { d = await api(`obecnosc/koszty?od=${from.toISOString()}&do=${to.toISOString()}`); } catch (e) { box.innerHTML = `<p class='small warn'>${esc(e.message)}</p>`; return; }
  ob.rates = d.rates || {}; renderPersons();
  const x = d.days[0] || { hours: 0, cost: 0, value: 0, packages: 0 }, diff = r2(x.value - x.cost), notes = costNotes(x);
  box.innerHTML = `<div class='oCostBox'><div><span class='small'>Przepracowane godziny</span><b>${minsText(x.hours * 60)}</b></div>` +
    `<div><span class='small'>Koszt dnia pracy</span><b>${zlOr(x.cost)}</b></div>` +
    `<div><span class='small'>Wartość prania (${x.packages} ${plPaczki(x.packages)})</span><b>${zlOr(x.value)}</b></div>` +
    `<div><span class='small'>Wartość − koszt</span><b class='${diff >= 0 ? "oPlus" : "oMinus"}'>${diff >= 0 ? "+" : "−"}${zlOr(Math.abs(diff))}</b></div></div>` +
    (notes.length ? `<p class='small warn' style='margin:6px 0 0'>* ${notes.join(" · ")}</p>` : "");
}
async function loadObecMonthCost(from, to) {
  const box = $("#oCost");
  let d; try { d = await api(`obecnosc/koszty?od=${from.toISOString()}&do=${to.toISOString()}`); } catch (e) { box.textContent = e.message; return; }
  if (!d.days.length) { box.innerHTML = "<h3 style='margin:0 0 6px'>Koszt pracy i wartość prania</h3><p class='small'>Brak godzin pracy i prania w tym miesiącu.</p>"; return; }
  const t = d.days.reduce((a, x) => ({ hours: a.hours + x.hours, cost: a.cost + x.cost, value: a.value + x.value, packages: a.packages + x.packages }), { hours: 0, cost: 0, value: 0, packages: 0 });
  const sign = v => `<b class='${v >= 0 ? "oPlus" : "oMinus"}'>${v >= 0 ? "+" : "−"}${zlOr(Math.abs(v))}</b>`;
  let miss = false;
  const rows = d.days.map(x => {
    const n = costNotes(x); if (n.length) miss = true;
    const [y, m, dd] = x.day.split("-").map(Number), wd = new Date(y, m - 1, dd).toLocaleDateString("pl-PL", { weekday: "short" });
    return `<tr${x.day === ob.day ? " class='sel'" : ""}><td>${dd}.${String(m).padStart(2, "0")} <span class='small'>${wd}</span></td><td class='n'>${minsText(x.hours * 60)}</td><td class='n'>${zlOr(x.cost)}</td><td class='n'>${x.packages}</td><td class='n'>${zlOr(x.value)}${n.length ? " <span class='warn' title='" + esc(n.join(" · ").replace(/<[^>]*>/g, "")) + "'>*</span>" : ""}</td><td class='n'>${sign(r2(x.value - x.cost))}</td></tr>`;
  }).join("");
  box.innerHTML = "<h3 style='margin:0 0 6px'>Koszt pracy i wartość prania</h3><table class='oSumT' style='width:100%'><tr><th>Dzień</th><th class='n'>Godziny</th><th class='n'>Koszt pracy</th><th class='n'>Paczki</th><th class='n'>Wartość prania</th><th class='n'>Wartość − koszt</th></tr>" + rows +
    `<tr class='sum'><td>Razem</td><td class='n'>${minsText(t.hours * 60)}</td><td class='n'>${zlOr(r2(t.cost))}</td><td class='n'>${t.packages}</td><td class='n'>${zlOr(r2(t.value))}</td><td class='n'>${sign(r2(t.value - t.cost))}</td></tr></table>` +
    (miss ? "<p class='small warn' style='margin:6px 0 0'>* Nie wszystko wliczono: brak stawki pracownika, brak ceny w cenniku albo ktoś jeszcze pracuje. Szczegóły widać po wybraniu dnia u góry.</p>" : "") +
    "<p class='small' style='margin:6px 0 0'>Liczone według aktualnych stawek i cen. Wartość prania = paczki przyjęte na magazyn tego dnia × cena z cennika klienta.</p>";
}
function renderObec() {
  const box = $("#oPeople"); box.innerHTML = "";
  const active = ob.people.filter(p => p.active);
  if (!active.length) { box.innerHTML = "<div class='empty'>Na liście nie ma pracowników." + (local.isAdmin ? " Dodaj ich niżej." : " Dodaje ich administrator.") + "</div>"; return; }
  for (const p of active) {
    const sh = ob.shifts.find(x => x.personId === p.id);
    const b = document.createElement("button");
    b.className = "tile" + (sh ? " done" : "");
    const t = sh ? (sh.endedAt ? `${hm(sh.startedAt)} – ${hm(sh.endedAt)}` : `od ${hm(sh.startedAt)}`) : "";
    b.innerHTML = `<span>${esc(p.name)}</span>` + (sh ? `<span class='got'>🕘 ${t}${sh.endedAt ? " · " + minsText((new Date(sh.endedAt) - new Date(sh.startedAt)) / 60000) : ""}</span>` : "<span class='sub'>brak wpisu</span>");
    b.onclick = () => openObec(p, sh);
    box.append(b);
  }
}
// okno godzin: minuty od północy wybranego dnia
function openObec(p, sh) {
  const base = dayStart(ob.day);
  const min = d => Math.round((new Date(d) - base) / 60000);
  ob.edit = { p, sh, s: sh ? min(sh.startedAt) : 7 * 60, e: sh ? (sh.endedAt ? min(sh.endedAt) : null) : 15 * 60 };
  $("#oDlgName").textContent = p.name;
  $("#oDlgDay").textContent = base.toLocaleDateString("pl-PL", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  $("#oDel").style.visibility = sh && local.canManage ? "" : "hidden";
  $("#oDlgInfo").textContent = "";
  renderObecDlg(); $("#oDlg").showModal();
}
const clock = m => String(Math.floor(m / 60) % 24).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0");
function renderObecDlg() {
  const e = ob.edit;
  $("#oStart").textContent = clock(e.s);
  $("#oNoEnd").checked = e.e === null;
  $("#oEndRow").classList.toggle("off", e.e === null);
  $("#oEnd").textContent = e.e === null ? "––:––" : clock(e.e) + (e.e >= 1440 ? " (+1 dzień)" : "");
  $("#oDlgInfo").textContent = e.e !== null && e.e > e.s ? "Czas pracy: " + minsText(e.e - e.s) : e.e !== null ? "Zakończenie musi być po rozpoczęciu." : "";
}
$("#oDlg").querySelectorAll(".oRow button").forEach(b => b.onclick = () => {
  const e = ob.edit, k = b.dataset.t === "s" ? "s" : "e";
  if (b.dataset.now !== undefined) { const now = new Date(), m = Math.round((now - dayStart(ob.day)) / 60000); e[k] = Math.max(0, Math.min(k === "s" ? 1439 : 2880, m)); }
  else e[k] = Math.max(0, Math.min(k === "s" ? 1439 : 2880, (e[k] ?? e.s + 480) + +b.dataset.d));
  renderObecDlg();
});
$("#oNoEnd").onchange = ev => { ob.edit.e = ev.target.checked ? null : Math.min(2880, ob.edit.s + 480); renderObecDlg(); };
$("#oCancel").onclick = () => $("#oDlg").close();
$("#oSave").onclick = async () => {
  const e = ob.edit, base = dayStart(ob.day).getTime();
  if (e.e !== null && e.e <= e.s) { bigAlert("Zakończenie musi być po rozpoczęciu."); return; }
  const body = { personId: e.p.id, startedAt: new Date(base + e.s * 60000).toISOString(), endedAt: e.e === null ? null : new Date(base + e.e * 60000).toISOString(), ...(e.sh ? { id: e.sh.id } : {}) };
  try { await api("obecnosc", { method: "PUT", body }); } catch (err) { bigAlert("Nie zapisano: " + err.message); return; }
  $("#oDlg").close(); log(`Obecność: ${e.p.name} ${clock(e.s)}${e.e === null ? "" : "–" + clock(e.e)}`, "ok"); loadObec();
};
$("#oDel").onclick = async () => {
  const e = ob.edit; if (!e.sh) return;
  $("#oDlg").close();
  if (!await bigYes(`Usunąć godziny pracy: ${e.p.name}, ${dayStart(ob.day).toLocaleDateString("pl-PL")}?`)) return;
  try { await api("obecnosc?id=" + encodeURIComponent(e.sh.id), { method: "DELETE" }); } catch (err) { bigAlert("Nie usunięto: " + err.message); }
  loadObec();
};
const obShift = n => { const d = dayStart(ob.day); d.setDate(d.getDate() + n); ob.day = dk(d); loadObec(); };
$("#oPrev").onclick = () => obShift(-1);
$("#oNext").onclick = () => obShift(1);
$("#oToday").onclick = () => { ob.day = dk(new Date()); loadObec(); };
$("#oDay").onchange = e => { if (e.target.value) { ob.day = e.target.value; loadObec(); } };
// wymiar czasu pracy w miesiącu (Kodeks pracy, art. 130, pełny etat 8 h): 8 h × dni pon.–pt.
// minus 8 h za każde święto wypadające w inny dzień niż niedziela (święto w sobotę też obniża wymiar)
function easterDate(y) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mo = Math.floor((h + l - 7 * m + 114) / 31), da = (h + l - 7 * m + 114) % 31 + 1;
  return new Date(y, mo - 1, da);
}
function plHolidays(y) {
  const e = easterDate(y), plus = n => new Date(y, e.getMonth(), e.getDate() + n);
  const list = [[0, 1], [0, 6], [4, 1], [4, 3], [7, 15], [10, 1], [10, 11], [11, 25], [11, 26]].map(([m, d]) => new Date(y, m, d));
  if (y >= 2025) list.push(new Date(y, 11, 24)); // Wigilia wolna od 2025 r.
  return [...list, e, plus(1), plus(49), plus(60)]; // Wielkanoc, poniedziałek wielkanocny, Zielone Świątki, Boże Ciało
}
function monthNorm(y, m) {
  let days = 0;
  for (let d = new Date(y, m, 1); d.getMonth() === m; d.setDate(d.getDate() + 1)) if (d.getDay() >= 1 && d.getDay() <= 5) days++;
  days -= plHolidays(y).filter(h => h.getMonth() === m && h.getDay() !== 0).length;
  return { days, hours: days * 8 };
}
// podsumowanie miesiąca (kierownik): dni i godziny każdego pracownika, porównane z wymiarem czasu pracy
async function loadObecMonth() {
  const from = new Date(ob.mYear, ob.mMonth, 1), to = new Date(ob.mYear, ob.mMonth + 1, 1);
  $("#oMonth").textContent = from.toLocaleDateString("pl-PL", { month: "long", year: "numeric" });
  let d; try { d = await api(`obecnosc?od=${from.toISOString()}&do=${to.toISOString()}`); } catch (e) { $("#oSum").textContent = e.message; return; }
  const rows = d.people.map(p => {
    const sh = d.shifts.filter(s => s.personId === p.id);
    const mins = sh.reduce((a, s) => a + (s.endedAt ? (new Date(s.endedAt) - new Date(s.startedAt)) / 60000 : 0), 0);
    return { p, sh, mins };
  }).filter(r => r.p.active || r.sh.length);
  const norm = monthNorm(ob.mYear, ob.mMonth), now = new Date(), open = to > now;
  const diff = mins => { const d = Math.round(mins - norm.hours * 60); return d >= 0 ? `<b class='oPlus'>+${minsText(d)}</b>` : `<b class='oMinus'>−${minsText(-d)}</b>`; };
  $("#oSum").innerHTML = `<p style='margin:0 0 8px'>Wymiar czasu pracy: <b>${norm.hours} h</b> (${norm.days} dni roboczych po 8 h)${open ? " · <span class='small'>miesiąc jeszcze trwa</span>" : ""}</p>` +
    (rows.length ? "<table class='oSumT'><tr><th>Pracownik</th><th>Dni</th><th>Godziny</th><th>Nadmiar / brak</th><th></th></tr>" + rows.map((r, i) =>
    `<tr><td><b>${esc(r.p.name)}</b></td><td>${r.sh.length}</td><td><b>${minsText(r.mins)}</b></td><td style='white-space:nowrap'>${diff(r.mins)}</td><td><button class='btn' data-cal='${i}'>📅 Kalendarz</button></td></tr>`).join("") + "</table>" : "<p class='small'>Brak wpisów w tym miesiącu.</p>");
  $("#oSum").querySelectorAll("[data-cal]").forEach(b => b.onclick = () => showObecCal(rows[+b.dataset.cal], norm));
  if (local.isAdmin) loadObecMonthCost(from, to);
}
// kalendarz pracownika: tabelka z każdym dniem miesiąca (weekendy i święta wyróżnione)
function showObecCal(r, norm) {
  const y = ob.mYear, m = ob.mMonth, hol = new Set(plHolidays(y).map(dk));
  let h = `<table class='oCalT'><tr><th>Dzień</th><th>Od</th><th>Do</th><th>Godziny</th></tr>`;
  for (let d = new Date(y, m, 1); d.getMonth() === m; d.setDate(d.getDate() + 1)) {
    const key = dk(d), free = d.getDay() === 0 || d.getDay() === 6 || hol.has(key);
    const list = r.sh.filter(s => dk(new Date(s.startedAt)) === key);
    const wd = d.toLocaleDateString("pl-PL", { weekday: "short" });
    const cls = free ? " class='free'" : "";
    if (!list.length) { h += `<tr${cls}><td>${d.getDate()} <span class='small'>${wd}${hol.has(key) ? " · święto" : ""}</span></td><td>–</td><td>–</td><td></td></tr>`; continue; }
    for (const s of list) {
      const mins = s.endedAt ? (new Date(s.endedAt) - new Date(s.startedAt)) / 60000 : 0;
      h += `<tr${cls}><td>${d.getDate()} <span class='small'>${wd}${hol.has(key) ? " · święto" : ""}</span></td><td><b>${hm(s.startedAt)}</b></td><td><b>${s.endedAt ? hm(s.endedAt) : "?"}</b></td><td>${s.endedAt ? minsText(mins) : "w trakcie"}</td></tr>`;
    }
  }
  const d = Math.round(r.mins - norm.hours * 60);
  h += `<tr class='sum'><td colspan=3>Razem (${r.sh.length} dni)</td><td><b>${minsText(r.mins)}</b></td></tr>`;
  h += `<tr class='sum'><td colspan=3>Wymiar ${norm.hours} h · nadmiar / brak</td><td>${d >= 0 ? `<b class='oPlus'>+${minsText(d)}</b>` : `<b class='oMinus'>−${minsText(-d)}</b>`}</td></tr></table>`;
  $("#oCalTitle").textContent = r.p.name + " – " + new Date(y, m, 1).toLocaleDateString("pl-PL", { month: "long", year: "numeric" });
  $("#oCalBody").innerHTML = h;
  $("#oCalDlg").showModal();
}
$("#oCalClose").onclick = () => $("#oCalDlg").close();
$("#oMPrev").onclick = () => { ob.mMonth--; if (ob.mMonth < 0) { ob.mMonth = 11; ob.mYear--; } loadObecMonth(); };
$("#oMNext").onclick = () => { ob.mMonth++; if (ob.mMonth > 11) { ob.mMonth = 0; ob.mYear++; } loadObecMonth(); };
function renderPersons() {
  const ul = $("#oPersons"); ul.innerHTML = "";
  for (const p of ob.people) {
    const li = document.createElement("li");
    const rate = ob.rates[p.id];
    li.innerHTML = `<span${p.active ? "" : " style='opacity:.5'"}><b>${esc(p.name)}</b>${p.active ? "" : " <span class='small'>· ukryty</span>"}<br><span class='small'>Roboczogodzina: ${rate == null ? "<span class='warn'>nie wpisano</span>" : "<b>" + zlOr(rate) + "</b>"}</span></span><span class='row' style='justify-content:flex-end'><button class='btn' data-r>💰 Stawka</button><button class='btn' data-e>Zmień nazwę</button><button class='btn${p.active ? " del" : ""}' data-a>${p.active ? "Ukryj" : "Przywróć"}</button></span>`;
    li.querySelector("[data-r]").onclick = async () => {
      const v = await ask(`Koszt roboczogodziny – ${p.name} (zł za godzinę, puste = brak):`, rate == null ? "" : String(rate).replace(".", ","));
      if (v === null) return;
      const t = v.trim().replace(/\s|zł/g, "").replace(",", "."), n = t === "" ? null : Number(t);
      if (n !== null && (!Number.isFinite(n) || n < 0)) { bigAlert("Podaj kwotę w złotych, np. 35,50."); return; }
      try { await api("obecnosc/osoby", { method: "PUT", body: { id: p.id, hourlyRate: n } }); } catch (e) { bigAlert("Nie zapisano: " + e.message); }
      loadObec();
    };
    li.querySelector("[data-e]").onclick = async () => {
      const name = await ask("Imię i nazwisko:", p.name); if (!name || !name.trim()) return;
      try { await api("obecnosc/osoby", { method: "PUT", body: { id: p.id, name: name.trim() } }); } catch (e) { bigAlert("Nie zapisano: " + e.message); }
      loadObec();
    };
    li.querySelector("[data-a]").onclick = async () => {
      if (p.active && !await bigYes(`Ukryć ${p.name} na liście obecności? Zapisane godziny zostaną.`)) return;
      try { await api("obecnosc/osoby", { method: "PUT", body: { id: p.id, active: !p.active } }); } catch (e) { bigAlert(e.message); }
      loadObec();
    };
    ul.append(li);
  }
}
$("#oAdd").onclick = async () => {
  const name = $("#oNewName").value.trim(); if (!name) return;
  try { await api("obecnosc/osoby", { method: "POST", body: { name } }); $("#oNewName").value = ""; } catch (e) { bigAlert("Nie dodano: " + e.message); }
  loadObec();
};
// ⟳ Odśwież: przeładowanie strony (wpisy i trasa w toku są zapisane na urządzeniu)
$("#reloadBtn").onclick = () => location.reload();
window.addEventListener("online", () => flushPending(false));
renderList("c"); renderList("a"); ui();
renderDrive(); renderLines(); applySettings();
loadHelperPrefs();
loadCatalog().then(async ok => { if (ok) flushPending(false); loadHistory(); loadPickups(); await loadStock(); if (ok) openedPackage(); });
window.__pralnia = { handle, parseItems, findClient, local };
