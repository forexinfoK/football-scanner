const $ = id => document.getElementById(id);
let base = '', token = '';
const STORAGE_BASE = 'footballScannerBase';
const STORAGE_TOKEN = 'footballScannerSession';

const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[c]));


function formatKickoff(value) {
  if (!value) return 'Anstoßzeit nicht verfügbar';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Anstoßzeit nicht verfügbar';
  return new Intl.DateTimeFormat('de-AT', {
    timeZone: 'Europe/Vienna',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: '2-digit'
  }).format(date) + ' Uhr';
}

function connected(value) {
  $('connection').textContent = value ? 'Angemeldet' : 'Nicht angemeldet';
  $('connection').className = 'status ' + (value ? 'online' : 'offline');
  $('connect').hidden = value;
  $('dashboard').hidden = !value;
}

async function api(path, method = 'GET', body = null) {
  const headers = {};
  if (token) headers['Authorization'] = 'Bearer ' + token;
  if (body !== null) headers['Content-Type'] = 'application/json';
  const response = await fetch(base + path, {
    method, headers, body: body === null ? undefined : JSON.stringify(body)
  });
  let data = {};
  try { data = await response.json(); } catch {}
  if (!response.ok) {
    if (response.status === 401 && path !== '/api/login') {
      token = '';
      localStorage.removeItem(STORAGE_TOKEN);
      connected(false);
      $('connectMessage').textContent = 'Deine Anmeldung ist abgelaufen. Bitte erneut anmelden.';
    }
    throw Error(data.detail || data.message || ('HTTP ' + response.status));
  }
  return data;
}

async function connect() {
  base = $('apiUrl').value.trim().replace(/\/$/, '');
  const email = $('loginEmail').value.trim();
  const password = $('loginPassword').value;
  if (!base || !/^https?:\/\//i.test(base)) {
    $('connectMessage').textContent = 'Bitte zuerst die Scanner-Adresse eintragen.';
    return;
  }
  if (!email || !password) {
    $('connectMessage').textContent = 'Bitte E-Mail-Adresse und Passwort eingeben.';
    return;
  }
  $('loginBtn').disabled = true;
  $('connectMessage').textContent = 'Anmeldung wird geprüft …';
  try {
    const response = await fetch(base + '/api/login', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({email, password})
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw Error(data.detail || 'Anmeldung fehlgeschlagen.');
    token = data.access_token;
    localStorage.setItem(STORAGE_BASE, base);
    localStorage.setItem(STORAGE_TOKEN, token);
    $('loginPassword').value = '';
    connected(true);
    $('connectMessage').textContent = '';
    await refresh();
  } catch (error) {
    connected(false);
    $('connectMessage').textContent = 'Anmeldung fehlgeschlagen: ' + error.message;
  } finally {
    $('loginBtn').disabled = false;
  }
}

async function restoreConnection() {
  base = localStorage.getItem(STORAGE_BASE) || '';
  token = localStorage.getItem(STORAGE_TOKEN) || '';
  if (base) $('apiUrl').value = base;
  if (!base || !token) return;
  try {
    await api('/api/health');
    connected(true);
    await refresh();
  } catch {
    connected(false);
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
        <div class="detail">📅 ${esc(formatKickoff(t.kickoff))}</div>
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

$('loginBtn').onclick = connect;
$('scanBtn').onclick = () => run('/api/scan', $('scanBtn'), 'Analyse läuft …');
$('resultsBtn').onclick = () => run('/api/results/check', $('resultsBtn'), 'Ergebnisse werden geprüft …');
$('refreshBtn').onclick = refresh;
$('resetEvaluationBtn').onclick = resetEvaluation;
$('disconnectBtn').onclick = () => {
  token = '';
  localStorage.removeItem(STORAGE_TOKEN);
  connected(false);
  $('loginPassword').value = '';
  $('connectMessage').textContent = 'Du wurdest abgemeldet.';
};

if ('serviceWorker' in navigator)
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js'));

restoreConnection();
