const $ = id => document.getElementById(id);
let base = '', token = '';

const STORAGE_BASE = 'footballScannerBase';
const STORAGE_TOKEN = 'footballScannerToken';

const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[c]));

function credentials() {
  base = $('apiUrl').value.trim().replace(/\/$/, '');
  token = $('apiToken').value.trim();
}

async function api(path, method = 'GET', body = null) {
  const headers = { 'Authorization': 'Bearer ' + token };
  if (body !== null) headers['Content-Type'] = 'application/json';

  const response = await fetch(base + path, {
    method,
    headers,
    body: body === null ? undefined : JSON.stringify(body)
  });

  let data = {};
  try { data = await response.json(); } catch {}
  if (!response.ok) {
    throw Error(data.detail || data.message || ('HTTP ' + response.status));
  }
  return data;
}

function connected(value) {
  $('connection').textContent = value ? 'Verbunden' : 'Nicht verbunden';
  $('connection').className = 'status ' + (value ? 'online' : 'offline');
  $('connect').hidden = value;
  $('dashboard').hidden = !value;
}

async function connect() {
  credentials();
  $('connectMessage').textContent = 'Verbindung wird geprüft …';

  try {
    await api('/api/health');

    // Zugangsdaten bleiben beim Neuladen dieses Browser-Tabs erhalten.
    // Sie werden beim Schließen des Tabs automatisch verworfen.
    sessionStorage.setItem(STORAGE_BASE, base);
    sessionStorage.setItem(STORAGE_TOKEN, token);

    connected(true);
    $('connectMessage').textContent = '';
    await refresh();
  } catch (error) {
    connected(false);
    $('connectMessage').textContent =
      'Verbindung fehlgeschlagen: ' + error.message;
  }
}

function restoreConnection() {
  const savedBase = sessionStorage.getItem(STORAGE_BASE) || '';
  const savedToken = sessionStorage.getItem(STORAGE_TOKEN) || '';

  if (savedBase && savedToken) {
    $('apiUrl').value = savedBase;
    $('apiToken').value = savedToken;
    connect();
  }
}

function tipControls(t) {
  if (t.result === 'CANCELLED') {
    return '<div class="detail"><b>STORNIERT</b> · Nicht gespielt; nicht in der Auswertung.</div>';
  }

  if (t.result === 'WON' || t.result === 'LOST') {
    return `<div class="detail"><b>${t.result === 'WON' ? 'GEWONNEN' : 'VERLOREN'}</b> · Abgerechnet mit ${Number(t.actual_odds || t.odds).toFixed(2)}${t.actual_bookmaker ? ' bei ' + esc(t.actual_bookmaker) : ' (Referenzquote)'} · Bilanz ${Number(t.profit_eur || 0).toFixed(2)} €</div>
      <div class="actions"><button class="danger" onclick="cancelTip(${t.id})">Stornieren</button></div>`;
  }

  const saved = Number(t.actual_odds) > 1;

  return `<div class="tip-controls">
    <label>Deine Quote
      <input id="odds-${t.id}" type="number" min="1.01" max="100" step="0.01"
        placeholder="z. B. 1,35" value="${saved ? Number(t.actual_odds).toFixed(2) : ''}">
    </label>
    <label>Buchmacher
      <input id="book-${t.id}" type="text" maxlength="120"
        placeholder="z. B. Tipico" value="${esc(t.actual_bookmaker || '')}">
    </label>
    <div class="actions">
      <button onclick="saveQuote(${t.id})">Quote speichern</button>
      <button class="secondary" onclick="setResult(${t.id},'WON')" ${saved ? '' : 'disabled'}>Gewonnen</button>
      <button class="secondary" onclick="setResult(${t.id},'LOST')" ${saved ? '' : 'disabled'}>Verloren</button>
      <button class="danger" onclick="cancelTip(${t.id})">Storniert</button>
    </div>
    <div class="detail">${saved
      ? `Gespeichert: ${Number(t.actual_odds).toFixed(2)} bei ${esc(t.actual_bookmaker || '')}`
      : 'Bitte zuerst die tatsächlich erhaltene Quote und den Buchmacher speichern.'}</div>
  </div>`;
}

async function loadTips() {
  const rows = await api('/api/tips/latest');
  $('tips').innerHTML = rows.length
    ? rows.map(t => `<div class="tip">
        <strong>${esc(t.home)} – ${esc(t.away)}</strong>
        <div>${esc(t.league)} · ${esc(t.type)}: <b>${esc(t.pick)} @ ${Number(t.odds).toFixed(2)}</b></div>
        <div class="detail">${esc(t.bookmakers)} Buchmacher · ${esc(t.risk)} · ${esc(t.result)} · Einsatz ${Number(t.stake_eur || 2).toFixed(2)} €</div>
        ${tipControls(t)}
      </div>`).join('')
    : 'Noch keine qualifizierten Tipps vorhanden.';
}

async function loadStats() {
  const d = await api('/api/stats');
  $('settled').textContent = d.settled;
  $('hitRate').textContent = Number(d.hit_rate).toFixed(1) + ' %';
  $('profit').textContent = (d.profit_eur >= 0 ? '+' : '') + Number(d.profit_eur).toFixed(2) + ' €';
  $('pending').textContent = d.pending;
  $('record').textContent = `Siege: ${d.wins} · Niederlagen: ${d.losses} · Einsatz: ${Number(d.stake_eur).toFixed(2)} € · ROI: ${Number(d.roi_percent).toFixed(1)} %`;

  $('byType').innerHTML = d.by_type?.length
    ? '<table><thead><tr><th>Tippart</th><th>S</th><th>N</th><th>Quote</th><th>Bilanz</th></tr></thead><tbody>' +
      d.by_type.map(x => `<tr><td>${esc(x.type)}</td><td>${x.wins}</td><td>${x.losses}</td><td>${Number(x.hit_rate).toFixed(1)} %</td><td>${Number(x.profit_eur).toFixed(2)} €</td></tr>`).join('') +
      '</tbody></table>'
    : '';
}

async function loadScans() {
  const rows = await api('/api/scans/latest');
  $('scans').innerHTML = rows.length
    ? rows.map(x => `<div class="tip">${esc(x.date)} · ${esc(x.type)} · <b>${esc(x.status)}</b> · ${esc(x.credits_used)} Credits</div>`).join('')
    : 'Noch keine Analysen durchgeführt.';
}

async function refresh() {
  try {
    await Promise.all([loadTips(), loadStats(), loadScans()]);
  } catch (error) {
    $('actionMessage').textContent = 'Aktualisierung fehlgeschlagen: ' + error.message;
  }
}

async function run(path, button, message) {
  button.disabled = true;
  $('actionMessage').textContent = message;
  try {
    const data = await api(path, 'POST');
    $('actionMessage').textContent = data.message || 'Abgeschlossen.';
    if (data.credits_remaining != null) {
      $('quota').textContent = 'Verbleibende API-Credits: ' + data.credits_remaining;
    } else if (data.credits_used != null) {
      $('quota').textContent = 'Verbrauchte API-Credits: ' + data.credits_used;
    }
    await refresh();
  } catch (error) {
    $('actionMessage').textContent = 'Fehler: ' + error.message;
  } finally {
    button.disabled = false;
  }
}

async function saveQuote(id) {
  const odds = Number($('odds-' + id).value.replace(',', '.'));
  const bookmaker = $('book-' + id).value.trim();

  if (!(odds > 1) || !bookmaker) {
    $('actionMessage').textContent = 'Bitte gültige Quote und Buchmacher eintragen.';
    return;
  }

  try {
    const data = await api(`/api/tips/${id}/quote`, 'POST', { odds, bookmaker });
    $('actionMessage').textContent = data.message || 'Quote gespeichert.';
    await refresh();
  } catch (error) {
    $('actionMessage').textContent = 'Quote konnte nicht gespeichert werden: ' + error.message;
  }
}

async function setResult(id, result) {
  const label = result === 'WON' ? 'gewonnen' : 'verloren';
  if (!confirm(`Diesen Tipp wirklich als ${label} erfassen?`)) return;

  try {
    const data = await api(`/api/tips/${id}/result`, 'POST', { result });
    $('actionMessage').textContent = data.message || 'Ergebnis gespeichert.';
    await refresh();
  } catch (error) {
    $('actionMessage').textContent = 'Ergebnis konnte nicht gespeichert werden: ' + error.message;
  }
}

async function cancelTip(id) {
  if (!confirm('Diesen Tipp wirklich stornieren? Er wird aus Trefferquote und Gewinn-/Verlustrechnung ausgeschlossen.')) return;

  try {
    const data = await api(`/api/tips/${id}/cancel`, 'POST');
    $('actionMessage').textContent = data.message || 'Tipp storniert.';
    await refresh();
  } catch (error) {
    $('actionMessage').textContent = 'Stornieren fehlgeschlagen: ' + error.message;
  }
}

async function resetEvaluation() {
  if (!confirm('Auswertung wirklich zurücksetzen? Gewonnene und verlorene Tipps werden wieder OFFEN. Tipps und gespeicherte Quoten bleiben erhalten.')) return;
  if (!confirm('Bitte nochmals bestätigen.')) return;

  const button = $('resetEvaluationBtn');
  button.disabled = true;
  try {
    const data = await api('/api/evaluation/reset', 'POST');
    $('actionMessage').textContent = data.message || 'Auswertung zurückgesetzt.';
    await refresh();
  } catch (error) {
    $('actionMessage').textContent = 'Zurücksetzen fehlgeschlagen: ' + error.message;
  } finally {
    button.disabled = false;
  }
}

$('connectBtn').onclick = connect;
$('scanBtn').onclick = () => run('/api/scan', $('scanBtn'), 'Analyse läuft …');
$('resultsBtn').onclick = () => run('/api/results/check', $('resultsBtn'), 'Ergebnisse werden geprüft …');
$('refreshBtn').onclick = refresh;
$('resetEvaluationBtn').onclick = resetEvaluation;
$('disconnectBtn').onclick = () => {
  token = '';
  base = '';
  sessionStorage.removeItem(STORAGE_BASE);
  sessionStorage.removeItem(STORAGE_TOKEN);
  $('apiUrl').value = '';
  $('apiToken').value = '';
  connected(false);
  $('actionMessage').textContent = 'Abgemeldet.';
};

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js'));
}

restoreConnection();
