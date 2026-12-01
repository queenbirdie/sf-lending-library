var adminPasscode = sessionStorage.getItem('sfll_admin_passcode') || '';
var TIME_WINDOWS = ['8 - 9am', '9 - 10am', '10 - 11am', '11am - 12pm', '12 - 1pm', '1 - 2pm', '2 - 3pm', '3 - 4pm', '4 - 5pm', '5 - 6pm', '6 - 7pm'];
var SECTION_KEYS = ['pending', 'todayReturns', 'upcoming', 'pickups', 'returns', 'checkedOut', 'overduePickups', 'overdue', 'conflicts', 'pastReservations'];
var DEFAULT_COLLAPSED_KEYS = { pastReservations: true };
var sectionCollapseOverride = {};
var isolatedSection = null;

if (adminPasscode) {
  document.getElementById('lockScreen').style.display = 'none';
  document.getElementById('dashboard').style.display = 'block';
  loadAdminData();
}

var unlockInFlight = false;

function unlockAdmin() {
  if (unlockInFlight) return;
  var val = document.getElementById('passcodeInput').value.trim();
  var errEl = document.getElementById('lockError');
  errEl.style.display = 'none';
  if (!val) return;
  unlockInFlight = true;
  var btn = document.querySelector('#lockScreen .modal-submit-btn');
  if (btn) { btn.disabled = true; btn.textContent = 'Unlocking...'; }
  adminPasscode = val;
  document.getElementById('lockScreen').style.display = 'none';
  document.getElementById('dashboard').style.display = 'block';
  loadAdminData(function(ok, message) {
    unlockInFlight = false;
    if (btn) { btn.disabled = false; btn.textContent = 'Unlock'; }
    if (!ok) {
      document.getElementById('dashboard').style.display = 'none';
      document.getElementById('lockScreen').style.display = 'block';
      errEl.textContent = message || 'Incorrect passcode.';
      errEl.style.display = 'block';
      adminPasscode = '';
    } else {
      sessionStorage.setItem('sfll_admin_passcode', adminPasscode);
    }
  });
}

function loadAdminData(cb, opts) {
  var silent = opts && opts.silent;
  if (!silent) {
    document.getElementById('adminLoading').style.display = 'block';
    document.getElementById('adminContent').style.display = 'none';
  }
  apiPost({ action: 'admin', passcode: adminPasscode }, function(data) {
    if (!silent) document.getElementById('adminLoading').style.display = 'none';
    var ok = data && Array.isArray(data.pending);
    if (!ok) { if (cb) cb(false, data && (data.error || data.message)); return; }
    document.getElementById('adminContent').style.display = 'block';
    renderGroupedSection('pendingList', 'pendingCount', data.pending, ['confirm', 'decline', 'revise'], { label: 'Confirm all', status: 'Confirmed', hoistMeta: true }, false);
    renderGroupedSection('todayReturnsList', 'todayReturnsCount', sortByDateTime(data.todayReturns || [], 'returnDateISO', 'returnTime'), ['markReturned', 'lostDamaged', 'revise'], { label: 'Mark all returned', status: 'Returned', hoistMeta: false }, false, 'return');
    renderGroupedSection('upcomingList', 'upcomingCount', sortByDateTime(data.upcoming || [], 'pickupDateISO', 'pickupTime'), ['markLentOut', 'revise', 'cancel'], { label: 'Mark all lent out', status: 'Lent Out', hoistMeta: false }, false, 'pickup');
    renderGroupedSection('pickupsList', 'pickupsCount', sortByDateTime(data.tomorrowPickups || [], 'pickupDateISO', 'pickupTime'), ['markLentOut', 'revise', 'cancel'], { label: 'Mark all lent out', status: 'Lent Out', hoistMeta: false }, false, 'pickup');
    renderGroupedSection('returnsList', 'returnsCount', sortByDateTime(data.tomorrowReturns || [], 'returnDateISO', 'returnTime'), ['markReturned', 'revise'], { label: 'Mark all returned', status: 'Returned', hoistMeta: false }, false, 'return');
    renderGroupedSection('checkedOutList', 'checkedOutCount', sortByDateTime(data.checkedOut || [], 'returnDateISO', 'returnTime'), ['markReturned', 'lostDamaged', 'revise'], { label: 'Mark all returned', status: 'Returned', hoistMeta: false }, false, 'return');
    renderGroupedSection('overduePickupsList', 'overduePickupsCount', data.overduePickups || [], ['markLentOut', 'revise', 'cancel'], { label: 'Mark all lent out', status: 'Lent Out', hoistMeta: false }, true, 'pickup');
    renderGroupedSection('overdueList', 'overdueCount', data.overdue || [], ['markReturned', 'revise'], { label: 'Mark all returned', status: 'Returned', hoistMeta: false }, true, 'return');
    renderConflicts(data.conflicts || []);
    renderPastReservations('pastReservationsList', 'pastReservationsCount', data.pastReservations || []);
    SECTION_KEYS.forEach(applySectionState);
    filterAdminSearch(document.getElementById('adminSearch').value);
    if (cb) cb(true);
  }, function(err) {
    if (!silent) document.getElementById('adminLoading').style.display = 'none';
    if (cb) cb(false, 'Could not reach the server' + (err && err.message ? ' (' + err.message + ')' : '') + '.');
  });
}

function sortByDateTime(items, dateField, timeField) {
  return items.slice().sort(function(a, b) {
    var da = a[dateField] || '', db = b[dateField] || '';
    if (da !== db) return da < db ? -1 : 1;
    var ia = TIME_WINDOWS.indexOf(a[timeField]), ib = TIME_WINDOWS.indexOf(b[timeField]);
    if (ia === -1) ia = TIME_WINDOWS.length;
    if (ib === -1) ib = TIME_WINDOWS.length;
    return ia - ib;
  });
}

function groupItems(items) {
  var order = [], map = {};
  items.forEach(function(e) {
    var k = e.groupKey || ('row-' + e.row);
    if (!map[k]) { map[k] = []; order.push(k); }
    map[k].push(e);
  });
  return order.map(function(k) { return map[k]; });
}

function searchTextFor(e) {
  return [e.name, e.email, e.phone, e.item, e.itemId, e.brand, e.library, e.caution ? 'caution' : ''].filter(Boolean).join(' ').toLowerCase();
}

// Borrower is on the "$hit list" tab (matched by phone in getAdminData()).
// Collapsed by default so a long history doesn't swamp the card; the
// summary line alone is enough to catch her eye before confirming.
function cautionHtml(e) {
  if (!e || !e.caution) return '';
  var listedAs = e.caution.name && e.caution.name.toLowerCase() !== String(e.name || '').toLowerCase()
    ? ' (listed as ' + esc(e.caution.name) + ')' : '';
  return '<details class="admin-caution"><summary>&#9888; Caution list' + listedAs + '</summary>' +
    '<div class="admin-caution-reason">' + esc(e.caution.reason || 'No reason noted.') + '</div></details>';
}

function itemLineHtml(e, showAvailability) {
  var details = [e.brand, e.size].filter(Boolean).join(', ');
  var idSpan = e.itemId ? ' <span class="admin-item-id">[' + esc(e.itemId) + ']</span>' : '';
  var label = esc(e.item) + (details ? ' (' + esc(details) + ')' : '');
  var qtyBadge = e.qty > 1 ? ' <span class="admin-qty-badge">\xd7' + e.qty + '</span>' : '';
  var thumb = e.imageUrl ? '<img class="admin-card-thumb" src="' + esc(e.imageUrl) + '" alt="" loading="lazy" onerror="this.remove()">' : '<div class="admin-card-thumb admin-card-thumb-empty"></div>';
  var avail = showAvailability === false ? '' : availabilityBadgeHtml(e.availabilityStatus);
  return '<div class="admin-item-row">' + thumb + '<div class="admin-item-text">' + label + qtyBadge + idSpan + (avail ? '<br>' + avail : '') + '</div></div>';
}

function availabilityBadgeHtml(status) {
  if (!status) return '';
  var cls = status.indexOf('Unavailable') !== -1 ? 'badge-out' : status.indexOf('Tight') !== -1 ? 'badge-tight' : status.indexOf('Available') !== -1 ? 'badge-available' : 'badge-neutral';
  return '<span class="badge ' + cls + '">' + esc(status) + '</span>';
}

function pastStatusBadgeHtml(status) {
  var label = status === 'Returned' ? 'Completed' : status;
  var cls = status === 'Returned' ? 'badge-available' : status === 'Cancelled' ? 'badge-neutral' : 'badge-lost';
  return '<span class="badge ' + cls + '">' + esc(label) + '</span>';
}

function durationDays(e) {
  if (!e.pickupDateISO || !e.returnDateISO) return null;
  var p = new Date(e.pickupDateISO + 'T00:00:00');
  var r = new Date(e.returnDateISO + 'T00:00:00');
  var days = Math.round((r - p) / 86400000);
  return isNaN(days) || days < 0 ? null : days;
}

function metaHtml(e, showLate, emphasize) {
  var lateLine = (showLate && e.daysLate) ? '<br><span class="admin-card-late">' + e.daysLate + ' day' + (e.daysLate === 1 ? '' : 's') + ' late</span>' : '';
  var days = durationDays(e);
  var durationLabel = days === null ? '' : ' (' + days + ' day' + (days === 1 ? '' : 's') + ')';
  var pickupText = esc(e.pickupDate) + (e.pickupTime ? ' \xb7 ' + esc(e.pickupTime) : '');
  var returnText = esc(e.returnDate) + (e.returnTime ? ' \xb7 ' + esc(e.returnTime) : '');
  if (emphasize === 'pickup') pickupText = '<span class="admin-date-emphasis">' + pickupText + '</span>';
  if (emphasize === 'return') returnText = '<span class="admin-date-emphasis">' + returnText + '</span>';
  return '<div class="admin-card-detail">' +
    pickupText + ' &#8594; ' + returnText + durationLabel + lateLine + '<br>' +
    '<a href="tel:' + esc(e.phone) + '">' + esc(e.phone) + '</a> &middot; <a href="mailto:' + esc(e.email) + '">' + esc(e.email) + '</a></div>';
}

var sectionCounts = {};

function setCount(id, n) {
  var key = id.replace(/Count$/, '');
  sectionCounts[key] = n;
  ['', 'nav'].forEach(function(prefix) {
    var elId = prefix ? prefix + id.charAt(0).toUpperCase() + id.slice(1) : id;
    var el = document.getElementById(elId);
    if (!el) return;
    el.textContent = n;
    el.className = 'admin-count-badge' + (n === 0 ? ' zero' : '');
  });
}

function setSectionCollapsed(key, collapsed) {
  var listEl = document.getElementById(key + 'List');
  var chevron = document.getElementById('chevron-' + key);
  var sectionEl = document.getElementById('section-' + key);
  if (listEl) listEl.style.display = collapsed ? 'none' : '';
  if (chevron) chevron.innerHTML = collapsed ? '&#9656;' : '&#9662;';
  if (sectionEl) sectionEl.classList.toggle('collapsed', collapsed);
}

function applySectionState(key) {
  var collapsed = sectionCollapseOverride.hasOwnProperty(key) ? sectionCollapseOverride[key] : (DEFAULT_COLLAPSED_KEYS[key] || (sectionCounts[key] || 0) === 0);
  setSectionCollapsed(key, collapsed);
}

function toggleSection(key) {
  var listEl = document.getElementById(key + 'List');
  var collapsing = listEl.style.display !== 'none';
  sectionCollapseOverride[key] = collapsing;
  setSectionCollapsed(key, collapsing);
}

function jumpToSection(key, e) {
  if (e) e.preventDefault();
  if (isolatedSection === key) {
    clearIsolation();
  } else {
    isolateSection(key);
  }
  return false;
}

function isolateSection(key) {
  isolatedSection = key;
  SECTION_KEYS.forEach(function(k) {
    var sectionEl = document.getElementById('section-' + k);
    if (sectionEl) sectionEl.style.display = (k === key) ? '' : 'none';
  });
  sectionCollapseOverride[key] = false;
  setSectionCollapsed(key, false);
  updateJumpNavActive();
  window.scrollTo(0, 0);
}

function clearIsolation() {
  isolatedSection = null;
  SECTION_KEYS.forEach(function(k) {
    var sectionEl = document.getElementById('section-' + k);
    if (sectionEl) sectionEl.style.display = '';
  });
  updateJumpNavActive();
}

function updateJumpNavActive() {
  var clearBtn = document.getElementById('clearIsolationBtn');
  if (clearBtn) clearBtn.style.display = isolatedSection ? '' : 'none';
  document.querySelectorAll('.admin-jumpnav-pill').forEach(function(pill) {
    pill.classList.toggle('active', pill.getAttribute('data-section-key') === isolatedSection);
  });
}

function filterAdminSearch(query) {
  var q = query.trim().toLowerCase();
  SECTION_KEYS.forEach(function(key) {
    var listEl = document.getElementById(key + 'List');
    if (!listEl) return;
    var cards = listEl.querySelectorAll('[data-search]');
    if (!cards.length) { if (!q) applySectionState(key); return; }
    if (!q) {
      cards.forEach(function(card) { card.classList.remove('search-hidden'); });
      applySectionState(key);
      return;
    }
    var anyMatch = false;
    cards.forEach(function(card) {
      var match = (card.getAttribute('data-search') || '').indexOf(q) !== -1;
      card.classList.toggle('search-hidden', !match);
      if (match) anyMatch = true;
    });
    setSectionCollapsed(key, !anyMatch);
  });
}

var ACTION_DEFS = {
  confirm:      { label: 'Confirm',        cls: 'admin-btn-confirm', onclick: function(e) { return 'updateStatus(' + e.row + ',' + e.sortKey + ",'Confirmed',this)"; } },
  decline:      { label: 'Decline',        cls: 'admin-btn-decline', onclick: function(e) { return 'cancelWithNote(' + e.row + ',' + e.sortKey + ",'Cancelled',this)"; } },
  cancel:       { label: 'Cancel',         cls: 'admin-btn-decline', onclick: function(e) { return 'cancelWithNote(' + e.row + ',' + e.sortKey + ",'Cancelled',this)"; } },
  markLentOut:  { label: 'Mark Lent Out',  cls: 'admin-btn-done',    onclick: function(e) { return 'updateStatus(' + e.row + ',' + e.sortKey + ",'Lent Out',this)"; } },
  markReturned: { label: 'Mark Returned',  cls: 'admin-btn-done',    onclick: function(e) { return 'updateStatus(' + e.row + ',' + e.sortKey + ",'Returned',this)"; } },
  lostDamaged:  { label: 'Lost/Damaged',   cls: 'admin-btn-decline', onclick: function(e) { return 'updateStatus(' + e.row + ',' + e.sortKey + ",'Lost or Damaged',this)"; } },
  revise:       { label: 'Revise',         cls: 'admin-btn-neutral', onclick: function(e) { return 'toggleRevise(' + e.row + ')'; } }
};

function actionButtonsHtml(e, actions) {
  return actions.map(function(key) {
    var a = ACTION_DEFS[key];
    return '<button class="admin-btn ' + a.cls + '" onclick="' + a.onclick(e) + '">' + a.label + '</button>';
  }).join('');
}

function timeSelectHtml(id, current) {
  var opts = '<option value="">Select window</option>';
  TIME_WINDOWS.forEach(function(t) {
    opts += '<option' + (t === current ? ' selected' : '') + '>' + esc(t) + '</option>';
  });
  if (current && TIME_WINDOWS.indexOf(current) === -1) {
    opts += '<option selected>' + esc(current) + '</option>';
  }
  return '<select id="' + id + '">' + opts + '</select>';
}

function groupReviseFormHtml(groupKey, group) {
  var first = group[0];
  var rowsInfo = JSON.stringify(group.map(function(g) { return { row: g.row, qty: g.qty, ts: g.sortKey }; }));
  return '<div class="admin-revise-form" id="grouprevise-' + esc(groupKey) + '" style="display:none">' +
    '<div class="admin-revise-row">' +
      '<div class="admin-revise-field"><label>Pickup date</label><input type="date" id="grouprevisePickup-' + esc(groupKey) + '" value="' + esc(first.pickupDateISO) + '"></div>' +
      '<div class="admin-revise-field"><label>Pickup time</label>' + timeSelectHtml('grouprevisePickupTime-' + esc(groupKey), first.pickupTime) + '</div>' +
    '</div>' +
    '<div class="admin-revise-row">' +
      '<div class="admin-revise-field"><label>Return date</label><input type="date" id="grouprevisereturn-' + esc(groupKey) + '" value="' + esc(first.returnDateISO) + '"></div>' +
      '<div class="admin-revise-field"><label>Return time</label>' + timeSelectHtml('grouprevisereturnTime-' + esc(groupKey), first.returnTime) + '</div>' +
    '</div>' +
    '<div class="admin-revise-error" id="groupreviseError-' + esc(groupKey) + '" style="display:none"></div>' +
    '<div class="admin-card-actions">' +
      '<button class="admin-btn admin-btn-confirm" onclick=\'saveGroupRevise(' + JSON.stringify(groupKey) + ',' + rowsInfo + ')\'>Save changes for all ' + group.length + '</button>' +
      '<button class="admin-btn admin-btn-neutral" onclick=\'toggleGroupRevise(' + JSON.stringify(groupKey) + ')\'>Cancel edit</button>' +
    '</div></div>';
}

function toggleGroupRevise(groupKey) {
  var el = document.getElementById('grouprevise-' + groupKey);
  if (el) el.style.display = el.style.display === 'none' ? 'block' : 'none';
}

function saveGroupRevise(groupKey, rowsInfo) {
  var pickupDate = document.getElementById('grouprevisePickup-' + groupKey).value;
  var pickupTime = document.getElementById('grouprevisePickupTime-' + groupKey).value;
  var returnDate = document.getElementById('grouprevisereturn-' + groupKey).value;
  var returnTime = document.getElementById('grouprevisereturnTime-' + groupKey).value;
  var errEl = document.getElementById('groupreviseError-' + groupKey);
  errEl.style.display = 'none';
  if (!pickupDate || !returnDate) { errEl.textContent = 'Pickup and return dates are required.'; errEl.style.display = 'block'; return; }
  var btn = document.querySelector('#grouprevise-' + groupKey + ' .admin-btn-confirm');
  if (btn) { btn.disabled = true; btn.textContent = 'Saving...'; }

  // One batched call for the whole group — not one call per item — so the
  // backend can validate every item before writing anything, and regenerate
  // a single combined calendar invite instead of one per item.
  apiPost({ action: 'adminReviseReservation', passcode: adminPasscode, rows: rowsInfo, pickupDate: pickupDate, pickupTime: pickupTime, returnDate: returnDate, returnTime: returnTime }, function(result) {
    if (result.success) {
      loadAdminData(null, { silent: true });
    } else {
      errEl.textContent = result.message || 'Something went wrong.';
      errEl.style.display = 'block';
      if (btn) { btn.disabled = false; btn.textContent = 'Save changes for all ' + rowsInfo.length; }
    }
  }, function() {
    errEl.textContent = 'Something went wrong — please try again.';
    errEl.style.display = 'block';
    if (btn) { btn.disabled = false; btn.textContent = 'Save changes for all ' + rowsInfo.length; }
  });
}

// esc() (common.js) doesn't escape ' — fine for the double-quoted
// attributes used everywhere else, but bulkButtonsHtml's onclick
// attributes below are single-quoted (to hold the JSON-stringified rows
// list, which contains "), so an apostrophe in the label would terminate
// *this* attribute. Scoped to this one call site rather than hardening
// esc() itself, since esc() output is also used as a CSS attribute-
// selector value elsewhere (library.js removeFromCart()) where escaping
// ' would break matching an item name that actually contains one.
function escForSingleQuoteAttr(s) {
  return esc(s).replace(/'/g, '&#39;');
}

function bulkButtonsHtml(group, actions, bulkDef) {
  if (group.length <= 1) return '';
  var rows = group.map(function(g) { return { row: g.row, ts: g.sortKey }; });
  // rowsJson is a JSON array of objects, so it contains double quotes
  // (JSON.stringify always double-quotes object keys) — these onclick
  // attributes must be single-quoted (and any JS string literals inside
  // them double-quoted instead) so the embedded JSON doesn't terminate
  // the attribute early, same as toggleGroupRevise()'s onclick below.
  var rowsJson = JSON.stringify(rows);
  var primary = bulkDef ? '<button class="admin-btn admin-btn-bulk" onclick=\'bulkUpdateStatus(' + rowsJson + ',"' + bulkDef.status + '",this,"' + escForSingleQuoteAttr(bulkDef.label) + '")\'>' + esc(bulkDef.label) + ' (' + group.length + ')</button>' : '';
  var secondary = '';
  if (actions.indexOf('cancel') !== -1 || actions.indexOf('decline') !== -1) {
    var cancelLabel = actions.indexOf('decline') !== -1 ? 'Decline all' : 'Cancel all';
    secondary += '<button class="admin-btn admin-btn-decline" onclick=\'bulkCancelWithNote(' + rowsJson + ',"Cancelled",this,"' + escForSingleQuoteAttr(cancelLabel) + '")\'>' + esc(cancelLabel) + ' (' + group.length + ')</button>';
  }
  if (actions.indexOf('revise') !== -1) {
    var groupKey = String(group[0].groupKey || group[0].row);
    secondary += '<button class="admin-btn admin-btn-neutral" onclick=\'toggleGroupRevise(' + JSON.stringify(groupKey) + ')\'>Revise all (' + group.length + ')</button>';
  }
  var html = '';
  if (primary) html += '<div class="admin-card-actions">' + primary + '</div>';
  if (secondary) html += '<div class="admin-card-actions">' + secondary + '</div>';
  return html;
}

function reviseFormHtml(e) {
  return '<div class="admin-revise-form" id="revise-' + e.row + '" style="display:none">' +
    '<div class="admin-revise-row">' +
      '<div class="admin-revise-field"><label>Pickup date</label><input type="date" id="revisePickup-' + e.row + '" value="' + esc(e.pickupDateISO) + '"></div>' +
      '<div class="admin-revise-field"><label>Pickup time</label>' + timeSelectHtml('revisePickupTime-' + e.row, e.pickupTime) + '</div>' +
    '</div>' +
    '<div class="admin-revise-row">' +
      '<div class="admin-revise-field"><label>Return date</label><input type="date" id="reviseReturn-' + e.row + '" value="' + esc(e.returnDateISO) + '"></div>' +
      '<div class="admin-revise-field"><label>Return time</label>' + timeSelectHtml('reviseReturnTime-' + e.row, e.returnTime) + '</div>' +
    '</div>' +
    '<div class="admin-revise-row admin-revise-row-single">' +
      '<div class="admin-revise-field"><label>Qty</label><input type="number" id="reviseQty-' + e.row + '" value="' + e.qty + '" min="1"></div>' +
    '</div>' +
    '<div class="admin-revise-error" id="reviseError-' + e.row + '" style="display:none"></div>' +
    '<div class="admin-card-actions">' +
      '<button class="admin-btn admin-btn-confirm" onclick="saveRevise(' + e.row + ',' + e.sortKey + ')">Save changes</button>' +
      '<button class="admin-btn admin-btn-neutral" onclick="toggleRevise(' + e.row + ')">Cancel edit</button>' +
    '</div></div>';
}

function toggleRevise(row) {
  var el = document.getElementById('revise-' + row);
  if (el) el.style.display = el.style.display === 'none' ? 'block' : 'none';
}

function saveRevise(row, ts) {
  var pickupDate = document.getElementById('revisePickup-' + row).value;
  var pickupTime = document.getElementById('revisePickupTime-' + row).value;
  var returnDate = document.getElementById('reviseReturn-' + row).value;
  var returnTime = document.getElementById('reviseReturnTime-' + row).value;
  var qty = document.getElementById('reviseQty-' + row).value;
  var errEl = document.getElementById('reviseError-' + row);
  errEl.style.display = 'none';
  if (!pickupDate || !returnDate) { errEl.textContent = 'Pickup and return dates are required.'; errEl.style.display = 'block'; return; }
  apiPost({ action: 'adminReviseReservation', passcode: adminPasscode, row: row, ts: ts, pickupDate: pickupDate, pickupTime: pickupTime, returnDate: returnDate, returnTime: returnTime, qty: qty }, function(result) {
    if (result.success) {
      loadAdminData(null, { silent: true });
    } else {
      errEl.textContent = result.message || 'Something went wrong.';
      errEl.style.display = 'block';
    }
  }, function() {
    errEl.textContent = 'Something went wrong — please try again.';
    errEl.style.display = 'block';
  });
}

function renderGroupedSection(listId, countId, items, actions, bulkDef, showLate, emphasize) {
  setCount(countId, items.length);
  var el = document.getElementById(listId);
  if (!items.length) { el.innerHTML = '<div class="admin-empty">Nothing here.</div>'; return; }
  var groups = groupItems(items);
  el.innerHTML = groups.map(function(group) {
    var first = group[0];
    var searchText = group.map(searchTextFor).join(' ');
    var groupKey = String(first.groupKey || first.row);
    var groupLabel = group.length > 1 ? '<div class="admin-group-label">' + group.length + ' items · same request</div>' : '';
    var itemsHtml = group.map(function(e) {
      return '<div class="admin-group-item">' +
        itemLineHtml(e) +
        (bulkDef.hoistMeta ? '' : metaHtml(e, showLate, emphasize)) +
        '<div class="admin-card-actions">' + actionButtonsHtml(e, actions) + '</div>' +
        reviseFormHtml(e) +
        '</div>';
    }).join('');
    return '<div class="admin-card' + (group.length > 1 ? ' admin-group-card' : '') + '" data-search="' + esc(searchText) + '">' +
      '<div class="admin-card-top"><span class="admin-card-name">' + esc(first.name) + '</span><span class="admin-card-lib">' + esc(first.library) + '</span></div>' +
      cautionHtml(first) +
      groupLabel +
      (bulkDef.hoistMeta ? metaHtml(first, showLate, emphasize) : '') +
      bulkButtonsHtml(group, actions, bulkDef) +
      (group.length > 1 ? groupReviseFormHtml(groupKey, group) : '') +
      '<div class="admin-group-items">' + itemsHtml + '</div>' +
      '</div>';
  }).join('');
}

function renderConflicts(items) {
  setCount('conflictsCount', items.length);
  var el = document.getElementById('conflictsList');
  if (!items.length) { el.innerHTML = '<div class="admin-empty">No conflicts detected.</div>'; return; }
  el.innerHTML = items.map(function(c) {
    var names = c.rows.map(function(r) { return esc(r.name) + ' (row ' + r.row + ', ' + esc(r.status) + ')'; }).join(', ');
    var idSpan = c.itemId ? ' <span class="admin-item-id">[' + esc(c.itemId) + ']</span>' : '';
    return '<div class="admin-card conflict">' +
      '<div class="admin-card-top"><span class="admin-card-name">' + esc(c.item) + idSpan + '</span><span class="admin-card-lib">' + esc(c.library) + '</span></div>' +
      '<div class="admin-card-detail">' + c.bookedQty + ' booked, only ' + c.totalQty + ' available' + (c.worstDate ? ' around ' + esc(c.worstDate) : '') + '<br>' +
      names + '</div></div>';
  }).join('');
}

function renderPastReservations(listId, countId, items) {
  setCount(countId, items.length);
  var el = document.getElementById(listId);
  if (!items.length) { el.innerHTML = '<div class="admin-empty">No past reservations yet.</div>'; return; }
  el.innerHTML = items.map(function(e) {
    return '<div class="admin-card" data-search="' + esc(searchTextFor(e)) + '">' +
      '<div class="admin-card-top"><span class="admin-card-name">' + esc(e.name) + '</span><span class="admin-card-lib">' + esc(e.library) + '</span></div>' +
      cautionHtml(e) +
      itemLineHtml(e, false) +
      metaHtml(e, false) +
      '<div class="admin-card-status-line">' + pastStatusBadgeHtml(e.status) + '</div>' +
      '</div>';
  }).join('');
}

// Prompts for an optional note before cancelling/declining — Cancel on
// the prompt itself backs out of the cancellation entirely (nothing is
// changed), rather than proceeding without a note.
function cancelWithNote(row, ts, status, btn) {
  var note = prompt('Add a note for this cancellation? (optional — OK with it blank skips adding one)');
  if (note === null) return;
  updateStatus(row, ts, status, btn, note);
}

function updateStatus(row, ts, status, btn, note) {
  btn.disabled = true;
  btn.textContent = 'Saving...';
  apiPost({ action: 'adminUpdateStatus', passcode: adminPasscode, row: row, ts: ts, status: status, note: note || '' }, function(result) {
    if (result.success) {
      loadAdminData(null, { silent: true });
    } else {
      btn.disabled = false;
      alert(result.message || 'Something went wrong.');
    }
  }, function() {
    btn.disabled = false;
    alert('Something went wrong — please try again.');
  });
}

function bulkCancelWithNote(rows, status, btn, label) {
  var note = prompt('Add a note for this cancellation? (optional — OK with it blank skips adding one)');
  if (note === null) return;
  bulkUpdateStatus(rows, status, btn, label, note);
}

function bulkUpdateStatus(rows, status, btn, label, note) {
  btn.disabled = true;
  btn.textContent = 'Saving...';
  apiPost({ action: 'adminBatchUpdateStatus', passcode: adminPasscode, rows: rows, status: status, note: note || '' }, function(result) {
    if (result.success) {
      loadAdminData(null, { silent: true });
    } else {
      btn.disabled = false;
      btn.textContent = label + ' (' + rows.length + ')';
      alert(result.message || 'Something went wrong.');
    }
  }, function() {
    btn.disabled = false;
    btn.textContent = label + ' (' + rows.length + ')';
    alert('Something went wrong — please try again.');
  });
}
