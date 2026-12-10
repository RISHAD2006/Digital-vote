/* Digital Vote - admin/student modules wired to Supabase. Loaded after dv-backend.js. */
(function () {
  const sb = window.dvSb; if (!sb) return;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fail = e => showToast((e && e.message) || String(e), 'error');
  const fmt = d => d ? new Date(d).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';
  const local = d => { if (!d) return ''; const x = new Date(d); return new Date(x - x.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };
  const iso = v => v ? new Date(v).toISOString() : null;
  const refresh = async () => { await dvLoadData(); renderAdminTables(); };
  const fld = (l, n, t, v, x) => `<label class="text-sm text-muted" style="display:block;margin:.6rem 0 .2rem">${l}</label><input name="${n}" type="${t || 'text'}" value="${esc(v)}" ${x || ''} style="width:100%">`;
  const csvCell = v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
  const download = (name, rows) => { const b = new Blob(['\ufeff' + rows.map(r => r.map(csvCell).join(',')).join('\n')], { type: 'text/csv' }); const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = name; a.click(); URL.revokeObjectURL(a.href); };
  const electionOptions = (list, sel) => list.map(e => `<option value="${e.id}" ${e.id == sel ? 'selected' : ''}>${esc(e.title)}</option>`).join('');

  function dvModal(title, body, onSubmit, ok) {
    const old = document.getElementById('dvDyn'); if (old) old.remove();
    const m = document.createElement('div'); m.className = 'modal-overlay open'; m.id = 'dvDyn';
    m.innerHTML = `<div class="modal"><h3 style="margin-bottom:.5rem">${esc(title)}</h3><form>${body}<div style="display:flex;gap:.5rem;justify-content:flex-end;margin-top:1rem"><button type="button" class="btn btn-outline btn-sm" onclick="dvCloseModal()">Close</button>${onSubmit ? `<button class="btn btn-primary btn-sm">${ok || 'Save'}</button>` : ''}</div></form></div>`;
    document.body.appendChild(m);
    m.querySelector('form').onsubmit = async ev => { ev.preventDefault(); if (onSubmit) { try { await onSubmit(new FormData(ev.target)); } catch (e) { fail(e); } } };
  }
  window.dvCloseModal = () => { const m = document.getElementById('dvDyn'); if (m) m.remove(); };

  /* ===== Elections CRUD ===== */
  window.createElection = async ev => {
    ev.preventDefault(); const name = $('#elName').value.trim(); if (!name) return showToast('Enter election name.', 'error');
    const pos = [...$$('.el-pos-cb')].filter(c => c.checked).map(c => c.value); if (!pos.length) return showToast('Select at least one position.', 'error');
    const s = $('#elStart').value; if (!s) return showToast('Choose a start date and time.', 'error');
    let e = $('#elEnd').value; if (!e) { const d = new Date(s); d.setDate(d.getDate() + state.electionDefaults.durationDays); e = local(d); }
    if (new Date(e) <= new Date(s)) return showToast('End must be after the start.', 'error');
    const u = (await sb.auth.getUser()).data.user;
    const r = await sb.from('elections').insert({ title: name, description: $('#elDesc').value.trim(), start_at: iso(s), end_at: iso(e), created_by: u.id }).select().single();
    if (r.error) return fail(r.error);
    const p = await sb.from('positions').insert(pos.map(n => ({ election_id: r.data.id, name: n })));
    if (p.error) return fail(p.error);
    closeModal('modalCreateElection'); showToast('Election created.', 'success'); await refresh();
  };
  window.confirmDeleteElection = async () => {
    const { error } = await sb.from('elections').delete().eq('id', parseInt($('#deleteElectionId').value));
    closeModal('modalDeleteElection'); if (error) return fail(error); showToast('Election deleted.', 'success'); await refresh();
  };
  window.dvEditElection = id => {
    const e = elections.find(x => x.id === id).raw;
    dvModal('Edit election', fld('Title', 'title', 'text', e.title, 'required') + fld('Description', 'description', 'text', e.description) +
      fld('Voting opens', 'start_at', 'datetime-local', local(e.start_at), 'required') + fld('Voting closes', 'end_at', 'datetime-local', local(e.end_at), 'required') +
      fld('Nominations open', 'nomination_start', 'datetime-local', local(e.nomination_start)) + fld('Nominations close', 'nomination_end', 'datetime-local', local(e.nomination_end)) +
      fld('Campaign starts', 'campaign_start', 'datetime-local', local(e.campaign_start)), async f => {
        if (new Date(f.get('end_at')) <= new Date(f.get('start_at'))) return showToast('End must be after the start.', 'error');
        const ns = f.get('nomination_start'), ne = f.get('nomination_end');
        if ((ns && !ne) || (!ns && ne) || (ns && new Date(ne) <= new Date(ns))) return showToast('Nomination window is invalid.', 'error');
        const { error } = await sb.from('elections').update({ title: f.get('title').trim(), description: f.get('description'), start_at: iso(f.get('start_at')), end_at: iso(f.get('end_at')), nomination_start: iso(ns), nomination_end: iso(ne), campaign_start: iso(f.get('campaign_start')) }).eq('id', id);
        if (error) return fail(error); dvCloseModal(); showToast('Election updated.', 'success'); await refresh();
      });
  };
  window.dvPositions = id => {
    const e = elections.find(x => x.id === id);
    const list = e.positions.map(p => `<div style="display:flex;justify-content:space-between;padding:.4rem 0;border-bottom:1px solid var(--border)"><span>${esc(p.name)}</span><button type="button" class="btn btn-outline btn-sm" onclick="dvDelPosition(${p.id},${id})">Delete</button></div>`).join('') || '<p class="text-muted text-sm">No positions yet.</p>';
    dvModal('Positions: ' + e.title, list + fld('New position name', 'name', 'text', '', 'required'), async f => {
      const { error } = await sb.from('positions').insert({ election_id: id, name: f.get('name').trim() });
      if (error) return fail(error); await dvLoadData(); renderAdminTables(); dvPositions(id); showToast('Position added (NOTA added automatically).', 'success');
    }, 'Add position');
  };
  window.dvDelPosition = async (pid, eid) => {
    if (!confirm('Delete this position and its candidates?')) return;
    const { error } = await sb.from('positions').delete().eq('id', pid); if (error) return fail(error);
    await dvLoadData(); renderAdminTables(); dvPositions(eid);
  };
  window.renderAdminElectionsTable = () => {
    const q = ($('#electionSearch') ? $('#electionSearch').value : '').toLowerCase(); updateCandidateCounts();
    $('#adminElectionsTable').innerHTML = elections.filter(e => !q || e.title.toLowerCase().includes(q)).map(e => `<tr><td class="font-medium td-primary" data-label="Election">${esc(e.title)}</td><td data-label="Status">${getStatusBadge(e.status)}</td><td class="text-sm" data-label="Start">${fmt(e.startDate)}</td><td class="text-sm" data-label="End">${fmt(e.endDate)}</td><td data-label="Candidates">${e.candidates}</td><td data-label="Votes">${e.votes.toLocaleString()}</td><td data-label="Actions"><div class="table-actions"><button onclick="dvPositions(${e.id})" title="Positions"><i data-lucide="list" style="width:14px;height:14px"></i></button><button onclick="dvEditElection(${e.id})" title="Edit"><i data-lucide="edit" style="width:14px;height:14px"></i></button><button class="danger-btn" onclick="openDeleteElectionModal(${e.id},elections.find(x=>x.id===${e.id}).title)" title="Delete"><i data-lucide="trash-2" style="width:14px;height:14px"></i></button></div></td></tr>`).join('') || '<tr><td colspan="7" class="text-muted">No elections yet. Click Create Election.</td></tr>';
    setTimeout(() => lucide.createIcons(), 50);
  };

  /* ===== Candidates CRUD + photo upload ===== */
  let photoFile = null;
  const baseOpenCand = window.openCandidateModal; window.openCandidateModal = id => { photoFile = null; baseOpenCand(id); };
  window.handleCandidatePhotoUpload = ev => {
    const f = ev.target.files && ev.target.files[0]; if (!f) return;
    if (!/^image\/(jpeg|png|webp)$/.test(f.type)) return showToast('Use a JPG, PNG or WebP image.', 'error');
    if (f.size > 2 * 1024 * 1024) return showToast('Image must be under 2 MB.', 'error');
    photoFile = f; const r = new FileReader(); r.onload = e => { $('#candPhotoPreview').src = e.target.result; }; r.readAsDataURL(f);
  };
  window.saveCandidate = async ev => {
    ev.preventDefault(); const id = $('#candEditId').value, eid = parseInt($('#candElection').value), pn = $('#candPosition').value;
    const name = $('#candName').value.trim(), dept = $('#candDept').value, year = $('#candYear').value;
    if (!name || !dept || !year || !pn || !eid) return showToast('Fill all required fields.', 'error');
    const pid = (dvPosIds()[eid] || {})[pn]; if (!pid) return showToast('Unknown position.', 'error');
    const row = { election_id: eid, position_id: pid, name, department: dept, year, manifesto: $('#candDesc').value.trim() };
    if (photoFile) {
      const ext = (photoFile.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, ''), path = `${eid}/${crypto.randomUUID()}.${ext}`;
      const up = await sb.storage.from('candidate-photos').upload(path, photoFile, { contentType: photoFile.type }); if (up.error) return fail(up.error);
      row.photo_url = sb.storage.from('candidate-photos').getPublicUrl(path).data.publicUrl;
    }
    const { error } = await (id ? sb.from('candidates').update(row).eq('id', id) : sb.from('candidates').insert(row));
    if (error) return fail(error); closeModal('modalCandidate'); showToast(id ? 'Candidate updated.' : 'Candidate added.', 'success'); await refresh();
  };
  window.confirmDeleteCandidate = async () => {
    const id = parseInt($('#deleteCandId').value), c = candidates.find(x => x.id === id);
    if (c && c.isNota) { closeModal('modalDelete'); return showToast('NOTA cannot be deleted.', 'error'); }
    const { error } = await sb.from('candidates').delete().eq('id', id); closeModal('modalDelete');
    if (error) return fail(error); showToast('Candidate deleted.', 'success'); await refresh();
  };

  /* ===== Students: CSV import + management ===== */
  let stuRows = [], stuElection = null;
  function injectStudentTools() {
    const row = $('#admin-panel-students .admin-actions-row'); if (!row || $('#dvStuElection')) return;
    row.insertAdjacentHTML('afterbegin', '<select id="dvStuElection" onchange="renderAdminStudentsTable()"></select> <button class="btn btn-outline btn-sm" onclick="dvAddStudent()">Add student</button>');
    const ths = $$('#admin-panel-students thead th'); if (ths.length) ths[ths.length - 1].textContent = 'Ballot / Actions';
    const imp = row.querySelector('button'); if (imp) imp.nextElementSibling;
  }
  function syncStuSelect() { injectStudentTools(); const s = $('#dvStuElection'); if (!s) return; const keep = s.value; s.innerHTML = electionOptions(elections, keep || (elections[0] || {}).id); }
  window.renderAdminStudentsTable = async () => {
    syncStuSelect(); const s = $('#dvStuElection'); if (!s || !s.value) { $('#adminStudentsTable').innerHTML = '<tr><td colspan="7" class="text-muted">Create an election first.</td></tr>'; return; }
    stuElection = parseInt(s.value); const { data, error } = await sb.rpc('get_student_overview', { p_election: stuElection }); if (error) return fail(error);
    stuRows = data; const q = ($('#studentSearch').value || '').toLowerCase(), fd = $('#filterDept').value, fy = $('#filterYear').value, fv = $('#filterVoted').value, fe = $('#filterEligible').value;
    const f = stuRows.filter(r => (!q || (r.student_name || '').toLowerCase().includes(q) || (r.student_id || '').toLowerCase().includes(q) || r.email.includes(q)) && (!fd || r.department === fd) && (!fy || r.year === fy) && (fv !== 'voted' || r.voted) && (fv !== 'not-voted' || !r.voted) && fe !== 'no');
    $('#adminStudentsTable').innerHTML = f.map(r => `<tr><td class="font-medium td-sub">${esc(r.student_id || r.email)}</td><td class="td-primary" data-label="Name">${esc(r.student_name || '—')}</td><td data-label="Department">${esc(r.department || '—')}</td><td data-label="Year">${esc(r.year || '—')}</td><td data-label="Eligible"><span class="badge badge-success">Yes</span></td><td data-label="Voting Status">${r.voted ? '<span class="badge badge-success">Voted</span>' : '<span class="badge badge-neutral">Not Voted</span>'}</td><td data-label="Ballot"><span class="text-sm text-muted">Secret</span> ${r.voted ? '' : `<button class="btn btn-outline btn-sm" onclick="dvRemoveVoter('${esc(r.email)}')">Remove</button>`}</td></tr>`).join('') || '<tr><td colspan="7" class="text-muted">No eligible students. Import a CSV.</td></tr>';
  };
  window.dvRemoveVoter = async email => { if (!confirm('Remove ' + email + ' from this election?')) return; const { error } = await sb.rpc('remove_voter', { p_election: stuElection, p_email: email }); if (error) return fail(error); renderAdminStudentsTable(); };
  window.dvAddStudent = () => { if (!stuElection) return showToast('Select an election first.', 'error'); dvModal('Add eligible student', fld('College email', 'email', 'email', '', 'required') + fld('Name', 'name', 'text', '') + fld('Student ID', 'student_id', 'text', '') + fld('Department', 'department', 'text', '') + fld('Year', 'year', 'text', ''), async f => {
    const { data, error } = await sb.rpc('import_voters', { p_election: stuElection, p_rows: [Object.fromEntries(f)] }); if (error) return fail(error);
    if (!data) return showToast('Invalid email.', 'error'); dvCloseModal(); renderAdminStudentsTable(); showToast('Student added.', 'success'); }); };
  window.importStudentsExcel = async ev => {
    const file = ev.target.files && ev.target.files[0]; ev.target.value = ''; if (!file) return;
    if (!stuElection) return showToast('Select an election first.', 'error');
    try {
      const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' }), raw = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: '' });
      const pick = (r, keys) => { for (const k of Object.keys(r)) if (keys.includes(k.toLowerCase().trim())) return String(r[k]).trim(); return ''; };
      const rows = raw.map(r => ({ email: pick(r, ['email', 'college email', 'e-mail', 'email id']), name: pick(r, ['name', 'student name', 'full name']), student_id: pick(r, ['student id', 'student_id', 'id', 'roll no', 'enrollment']), department: pick(r, ['department', 'dept', 'branch']), year: pick(r, ['year', 'academic year', 'semester'])}));
      if (!rows.length || !rows.some(r => r.email)) return showToast('No "email" column found in the file.', 'error');
      let ok = 0; for (let i = 0; i < rows.length; i += 1000) { const { data, error } = await sb.rpc('import_voters', { p_election: stuElection, p_rows: rows.slice(i, i + 1000) }); if (error) return fail(error); ok += data; }
      showToast(`Imported ${ok} of ${rows.length} rows (${rows.length - ok} invalid/skipped).`, ok ? 'success' : 'error'); renderAdminStudentsTable();
    } catch (e) { fail(e); }
  };
  window.exportStudentsExcel = () => { if (!stuRows.length) return showToast('Nothing to export.', 'error'); download('eligible-students.csv', [['email', 'name', 'student_id', 'department', 'year', 'voted'], ...stuRows.map(r => [r.email, r.student_name, r.student_id, r.department, r.year, r.voted ? 'yes' : 'no'])]); };

  /* ===== Audit logs ===== */
  window.renderAuditLogs = async () => {
    const { data, error } = await sb.rpc('get_audit_logs', { p_limit: 300 }); if (error) return fail(error);
    $('#auditLogsTable').innerHTML = data.map(l => { const [act, ...rest] = l.action.split(' '); return `<tr><td class="text-sm td-primary" data-label="Timestamp">${fmt(l.created_at)}</td><td class="font-medium" data-label="Administrator">${esc(l.actor_email || 'system')}</td><td data-label="Action">${esc(l.action)}${l.detail ? ': ' + esc(l.detail) : ''}</td><td data-label="Module">${esc(rest.join(' ') || 'Voting')}</td><td data-label="Status"><span class="badge badge-success">OK</span></td></tr>`; }).join('') || '<tr><td colspan="5" class="text-muted">No entries yet.</td></tr>';
  };

  /* ===== Extra admin panels: nominations, integrity, security, live monitor ===== */
  function addAdminPanel(key, title, label, icon, html) {
    const nav = $('.admin-sidebar-nav'); nav.insertAdjacentHTML('beforeend', `<a href="#" data-admin="${key}" onclick="navigateAdmin('${key}');return false"><i data-lucide="${icon}" class="nav-icon"></i> ${label}</a>`);
    $('.admin-content').insertAdjacentHTML('beforeend', `<div class="admin-panel" id="admin-panel-${key}"><h3 style="font-size:1.125rem;margin-bottom:1rem">${title}</h3>${html}</div>`);
  }
  const tbl = (head, id) => `<div class="admin-table-wrap"><table class="admin-table"><thead><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody id="${id}"></tbody></table></div>`;
  addAdminPanel('nominations', 'Nominations', 'Nominations', 'file-check', tbl(['Election', 'Position', 'Nominee', 'Manifesto', 'Status', 'Actions'], 'dvNomTable'));
  addAdminPanel('integrity', 'Hash Chain Verification', 'Chain Check', 'shield-check', '<div style="display:flex;gap:.5rem;flex-wrap:wrap"><select id="dvChainElection"></select><button class="btn btn-primary btn-sm" onclick="dvRunChain()">Verify chain</button></div><div id="dvChainResult" style="margin-top:1rem"></div>');
  addAdminPanel('security', 'Suspicious Logins', 'Security', 'shield-alert', '<p class="text-sm text-muted" style="margin-bottom:.75rem">Emails with 3 or more failed code attempts in 24 hours. 5 failures in 15 minutes locks the email.</p>' + tbl(['Email', 'Failed (24h)', 'Failed (15m)', 'Last attempt', 'Status'], 'dvSecTable'));
  const baseNavAdmin = window.navigateAdmin;
  window.navigateAdmin = p => {
    baseNavAdmin(p);
    const t = { nominations: 'Nominations', integrity: 'Hash Chain Verification', security: 'Suspicious Logins' }; if (t[p]) $('#adminPageTitle').textContent = t[p];
    if (p === 'nominations') renderAdminNominations(); if (p === 'security') renderSecurity(); if (p === 'monitor') renderMonitor();
    if (p === 'integrity') $('#dvChainElection').innerHTML = electionOptions(elections);
    if (p === 'results-admin') renderAdminResultsTable(); if (p === 'students') renderAdminStudentsTable();
    lucide.createIcons();
  };
  async function renderAdminNominations() {
    const { data, error } = await sb.rpc('get_nominations'); if (error) return fail(error);
    $('#dvNomTable').innerHTML = data.map(n => `<tr><td data-label="Election">${esc(n.election_title)}</td><td data-label="Position">${esc(n.position_name)}</td><td data-label="Nominee">${esc(n.nominee_name)}<br><span class="text-sm text-muted">${esc(n.email)}</span></td><td class="text-sm" data-label="Manifesto">${esc(n.manifesto)}</td><td data-label="Status"><span class="badge ${n.status === 'approved' ? 'badge-success' : n.status === 'rejected' ? 'badge-danger' : 'badge-warning'}">${n.status}</span></td><td data-label="Actions">${n.status === 'pending' ? `<button class="btn btn-primary btn-sm" onclick="dvReview(${n.id},true)">Approve</button> <button class="btn btn-outline btn-sm" onclick="dvReview(${n.id},false)">Reject</button>` : esc(n.admin_note || '')}</td></tr>`).join('') || '<tr><td colspan="6" class="text-muted">No nominations yet.</td></tr>';
  }
  window.dvReview = async (id, ok) => { const note = ok ? '' : (prompt('Reason for rejection (optional):') || ''); const { error } = await sb.rpc('review_nomination', { p_id: id, p_approve: ok, p_note: note }); if (error) return fail(error); showToast(ok ? 'Approved: candidate created.' : 'Rejected.', 'success'); await dvLoadData(); renderAdminNominations(); };
  async function renderSecurity() {
    const { data, error } = await sb.rpc('get_suspicious_logins'); if (error) return fail(error);
    $('#dvSecTable').innerHTML = data.map(r => `<tr><td>${esc(r.email)}</td><td>${r.failures_24h}</td><td>${r.failures_15m}</td><td class="text-sm">${fmt(r.last_attempt)}</td><td><span class="badge ${r.locked ? 'badge-danger' : 'badge-warning'}">${r.locked ? 'Locked' : 'Suspicious'}</span></td></tr>`).join('') || '<tr><td colspan="5" class="text-muted">No suspicious activity.</td></tr>';
  }
  window.dvRunChain = async () => {
    const eid = parseInt($('#dvChainElection').value), box = $('#dvChainResult'); if (!eid) return showToast('Select an election.', 'error');
    const { data, error } = await sb.rpc('verify_chain_detail', { p_election: eid }); if (error) return fail(error); const r = data[0];
    box.innerHTML = r.ok ? `<div class="glass-solid" style="padding:1rem;border-left:4px solid var(--success)"><b style="color:var(--success)">Chain intact.</b> ${r.ballot_count} ballot rows verified.</div>` : `<div class="glass-solid" style="padding:1rem;border-left:4px solid var(--danger)"><b style="color:var(--danger)">Chain BROKEN</b> at ballot row ${r.first_bad} (after ${r.ballot_count} rows checked). Votes may have been tampered with.</div>`;
  };
  let monTimer = null;
  function renderMonitor() {
    const p = $('#admin-panel-monitor'); if (!$('#dvMonSel')) p.innerHTML = '<h3 style="margin-bottom:1rem">Live Voting Turnout</h3><select id="dvMonSel" onchange="dvMonTick()"></select><div id="dvMon" style="margin-top:1rem"></div>';
    const s = $('#dvMonSel'), keep = s.value; s.innerHTML = electionOptions(elections, keep); dvMonTick();
    clearInterval(monTimer); monTimer = setInterval(() => { if (state.adminPage === 'monitor' && state.isAdmin) dvMonTick(); else clearInterval(monTimer); }, 10000);
  }
  window.dvMonTick = async () => {
    const eid = parseInt($('#dvMonSel').value); if (!eid) { $('#dvMon').innerHTML = '<p class="text-muted">No elections.</p>'; return; }
    const { data } = await sb.rpc('get_turnout', { p_election: eid }); const pct = data.eligible ? Math.round(data.voted * 1000 / data.eligible) / 10 : 0;
    $('#dvMon').innerHTML = `<div class="results-summary"><div class="glass ed-stat"><div class="ed-num">${data.eligible}</div><div class="ed-label">Eligible</div></div><div class="glass ed-stat"><div class="ed-num">${data.voted}</div><div class="ed-label">Voted</div></div><div class="glass ed-stat"><div class="ed-num">${data.eligible - data.voted}</div><div class="ed-label">Remaining</div></div><div class="glass ed-stat"><div class="ed-num" style="color:var(--success)">${pct}%</div><div class="ed-label">Turnout</div></div></div><div class="ec-progress"><div class="ec-progress-bar" style="width:${pct}%"></div></div><p class="text-sm text-muted" style="margin-top:.5rem">Updated ${new Date().toLocaleTimeString()} (refreshes every 10 s)</p>`;
  };

  /* ===== Admin dashboard (real numbers + charts) ===== */
  const baseTables = window.renderAdminTables;
  window.renderAdminTables = () => { baseTables(); patchDashboard(); };
  function patchDashboard() {
    const tot = k => elections.reduce((s, e) => s + e[k], 0), act = elections.filter(e => e.status === 'active');
    const m = { 'Total Students': Math.max(0, ...elections.map(e => e.eligible)), 'Eligible Voters': tot('eligible'), 'Total Candidates': candidates.filter(c => !c.isNota).length, 'Votes Cast': tot('votes'), 'Voting Turnout': (tot('eligible') ? Math.round(tot('votes') * 100 / tot('eligible')) : 0) + '%', 'Active Elections': act.length };
    $$('.admin-stat-card').forEach(c => { const l = c.querySelector('.asc-label'), v = c.querySelector('.asc-value'), ch = c.querySelector('.asc-change'); if (l && v && l.textContent.trim() in m) v.textContent = m[l.textContent.trim()]; if (ch) ch.remove(); });
    const h = $$('#admin-panel-dashboard h3'); if (h[0]) h[0].textContent = 'Votes per Election'; if (h[1]) h[1].textContent = 'Turnout per Election';
  }
  window.initAdminCharts = () => {
    const dk = state.isDarkMode, tc = dk ? '#94A3B8' : '#64748B', labels = elections.map(e => e.title.slice(0, 18));
    const mk = (id, key, label, data, pct) => { const c = document.getElementById(id); if (!c) return; if (state.charts[key]) state.charts[key].destroy(); state.charts[key] = new Chart(c, { type: 'bar', data: { labels, datasets: [{ label, data, backgroundColor: 'rgba(15,122,85,.7)', borderRadius: 6 }] }, options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { x: { ticks: { color: tc } }, y: { beginAtZero: true, max: pct ? 100 : undefined, ticks: { color: tc } } } } }); };
    mk('adminChartLine', 'line', 'Votes', elections.map(e => e.votes), false); mk('adminChartBar', 'bar', 'Turnout %', elections.map(e => e.progress), true);
  };

  /* ===== Results (student + admin), CSV export ===== */
  let rc = { eid: null, rows: [], turn: null };
  function groupRows(rows) { const g = {}; rows.forEach(r => (g[r.position_id] = g[r.position_id] || { name: r.position_name, list: [] }).list.push(r)); return Object.entries(g).map(([id, x]) => { const total = x.list.reduce((s, c) => s + Number(c.votes), 0); x.list.forEach(c => c.pct = total ? Math.round(c.votes * 1000 / total) / 10 : 0); const real = x.list.filter(c => !c.is_nota), top = real[0], tie = real.length > 1 && real[0].votes === real[1].votes && top.votes > 0; return { id, name: x.name, list: x.list, total, winner: tie ? null : (top && top.votes > 0 ? top : null), tie, notaLeads: x.list[0] && x.list[0].is_nota && total > 0 }; }); }
  function resultsHtml(rows, turn) {
    const pct = turn.eligible ? Math.round(turn.voted * 1000 / turn.eligible) / 10 : 0;
    let h = `<div class="results-summary"><div class="glass ed-stat"><div class="ed-num">${turn.eligible}</div><div class="ed-label">Total Eligible</div></div><div class="glass ed-stat"><div class="ed-num">${turn.voted}</div><div class="ed-label">Votes Cast</div></div><div class="glass ed-stat"><div class="ed-num" style="color:var(--success)">${pct}%</div><div class="ed-label">Turnout</div></div><div class="glass ed-stat"><div class="ed-num">${groupRows(rows).length}</div><div class="ed-label">Positions</div></div></div><div style="height:220px;margin-bottom:1.5rem"><canvas id="dvChTurn"></canvas></div>`;
    groupRows(rows).forEach(p => { h += `<div class="glass-solid" style="padding:1rem;margin-bottom:1rem"><h3>${esc(p.name)}</h3><p class="text-sm text-muted">${p.total} votes. ${p.winner ? 'Winner: <b>' + esc(p.winner.candidate_name) + '</b>' : p.tie ? 'Tie for first place' : 'No winner yet'}${p.notaLeads ? ' (NOTA received the most votes)' : ''}</p><div style="height:${60 + p.list.length * 34}px"><canvas id="dvCh_${p.id}"></canvas></div></div>`; });
    return h;
  }
  function drawCharts() {
    const dk = state.isDarkMode, tc = dk ? '#94A3B8' : '#64748B'; Object.keys(state.charts).filter(k => k.startsWith('dv')).forEach(k => { state.charts[k].destroy(); delete state.charts[k]; });
    const t = document.getElementById('dvChTurn'); if (t && rc.turn) state.charts.dvTurn = new Chart(t, { type: 'doughnut', data: { labels: ['Voted', 'Not voted'], datasets: [{ data: [rc.turn.voted, Math.max(0, rc.turn.eligible - rc.turn.voted)], backgroundColor: ['rgba(16,185,129,.8)', 'rgba(148,163,184,.3)'], borderWidth: 0 }] }, options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'right', labels: { color: tc } } } } });
    groupRows(rc.rows).forEach(p => { const c = document.getElementById('dvCh_' + p.id); if (c) state.charts['dv' + p.id] = new Chart(c, { type: 'bar', data: { labels: p.list.map(x => x.candidate_name), datasets: [{ label: 'Votes', data: p.list.map(x => Number(x.votes)), backgroundColor: p.list.map(x => x.is_nota ? 'rgba(148,163,184,.7)' : 'rgba(15,122,85,.75)'), borderRadius: 6 }] }, options: { indexAxis: 'y', responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { x: { beginAtZero: true, ticks: { color: tc, precision: 0 } }, y: { ticks: { color: tc } } } } }); });
  }
  window.renderResultsCharts = drawCharts;
  async function loadResults(eid) { const [r, t] = await Promise.all([sb.rpc('get_results', { p_election: eid }), sb.rpc('get_turnout', { p_election: eid })]); if (r.error) throw r.error; rc = { eid, rows: r.data, turn: t.data }; }
  window.dvShowResults = async (eid, boxId) => { const box = document.getElementById(boxId); try { await loadResults(parseInt(eid)); box.querySelector('.dvResBody').innerHTML = resultsHtml(rc.rows, rc.turn); drawCharts(); } catch (e) { box.querySelector('.dvResBody').innerHTML = `<p class="text-muted">${esc(e.message)}</p>`; } };
  window.renderResultsTo = async container => {
    if (!container) return; const pub = elections.filter(e => e.status === 'closed' && e.published);
    if (!pub.length) { container.innerHTML = '<div class="glass-solid" style="padding:1.5rem"><h3>Results not published yet</h3><p class="text-muted">Results appear here after an election closes and the administrator publishes them.</p></div>'; return; }
    container.id = container.id || 'dvResBox'; container.innerHTML = `<select onchange="dvShowResults(this.value,'${container.id}')" style="margin-bottom:1rem">${electionOptions(pub)}</select><div class="dvResBody"></div>`;
    dvShowResults(pub[0].id, container.id);
  };
  let admResEid = null;
  window.renderAdminResultsTable = async () => {
    const panel = $('#admin-panel-results-admin'); if (!$('#dvResSel')) {
      panel.insertAdjacentHTML('afterbegin', '<select id="dvResSel" onchange="renderAdminResultsTable()" style="margin-bottom:1rem"></select>'); panel.insertAdjacentHTML('beforeend', '<div id="dvAdminResView" style="margin-top:1.5rem"></div>');
      const pdf = [...panel.querySelectorAll('button')].find(b => (b.getAttribute('onclick') || '').includes('Exporting PDF')); if (pdf) { pdf.setAttribute('onclick', 'dvExportCsv()'); pdf.innerHTML = 'Export CSV'; }
    }
    const s = $('#dvResSel'), keep = s.value; s.innerHTML = electionOptions(elections, keep); const eid = parseInt(s.value);
    const btn = $('#publishResultsBtn'), el = elections.find(e => e.id === eid); if (!eid) { $('#adminResultsTable').innerHTML = '<tr><td colspan="7" class="text-muted">No elections.</td></tr>'; return; }
    btn.innerHTML = el.published ? 'Unpublish Results' : 'Publish Results';
    try { await loadResults(eid); } catch (e) { return fail(e); }
    $('#adminResultsTable').innerHTML = groupRows(rc.rows).map(p => { const pl = i => p.list[i] && p.total ? `${esc(p.list[i].candidate_name)} (${p.list[i].pct}%)` : '—'; return `<tr><td class="font-medium td-primary" data-label="Position">${esc(p.name)}</td><td data-label="Total Votes">${p.total}</td><td data-label="1st Place"><span class="badge badge-success">${pl(0)}</span></td><td data-label="2nd Place">${pl(1)}</td><td data-label="3rd Place">${pl(2)}</td><td data-label="Turnout">${rc.turn.eligible ? Math.round(rc.turn.voted * 1000 / rc.turn.eligible) / 10 : 0}%</td><td data-label="Status"><span class="badge ${el.published ? 'badge-success' : 'badge-warning'}">${el.published ? 'Published' : 'Unpublished'}</span></td></tr>`; }).join('');
    $('#dvAdminResView').innerHTML = resultsHtml(rc.rows, rc.turn); drawCharts();
  };
  window.publishResultsAction = async () => {
    const eid = parseInt($('#dvResSel').value), el = elections.find(e => e.id === eid); if (!el) return;
    if (!el.published && el.status !== 'closed' && !confirm('Voting has not ended. Students will only see results after it ends. Publish anyway?')) return;
    const { error } = await sb.rpc('set_results_published', { p_election: eid, p_pub: !el.published }); if (error) return fail(error);
    showToast(el.published ? 'Results unpublished.' : 'Results published.', 'success'); await dvLoadData(); renderAdminResultsTable();
  };
  window.dvExportCsv = () => { if (!rc.rows.length) return showToast('No results loaded.', 'error'); const e = elections.find(x => x.id === rc.eid); download(`results-${rc.eid}.csv`, [['election', 'position', 'candidate', 'is_nota', 'votes', 'percent'], ...groupRows(rc.rows).flatMap(p => p.list.map(c => [e.title, p.name, c.candidate_name, c.is_nota, c.votes, c.pct])), ['', 'turnout', '', '', `${rc.turn.voted}/${rc.turn.eligible}`, '']]); };

  /* ===== Student pages: nominate, calendar, verify receipt, profile ===== */
  function addPage(id, html) { const d = document.createElement('div'); d.className = 'page'; d.id = 'page-' + id; d.innerHTML = `<div class="container" style="padding:2rem 1.25rem 3rem;max-width:760px"><button class="btn btn-ghost btn-sm" onclick="navigateTo('dashboard')" style="margin-bottom:1rem">Back to dashboard</button>${html}</div>`; $('#page-profile').parentNode.appendChild(d); }
  addPage('nominate', '<h2>Online Nomination</h2><p class="text-muted">Nominate yourself during the nomination window. An administrator will review it.</p><form id="dvNomForm" class="glass-solid" style="padding:1rem;margin:1rem 0"><select id="dvNomEl" onchange="dvNomPos()" style="width:100%;margin-bottom:.5rem"></select><select id="dvNomPosSel" style="width:100%;margin-bottom:.5rem"></select><textarea id="dvNomMan" rows="5" maxlength="2000" placeholder="Your manifesto (min 20 characters)" style="width:100%"></textarea><button class="btn btn-primary btn-sm" style="margin-top:.5rem">Submit nomination</button></form><h3>My nominations</h3><div id="dvMyNoms"></div>');
  addPage('calendar', '<h2>Election Calendar</h2><div id="dvCal"></div>');
  addPage('verify', '<h2>Verify My Vote</h2><p class="text-muted">Enter the receipt code shown after you voted. Only the ballot holding that code is shown; it is not linked to your account.</p><form id="dvVerForm" class="glass-solid" style="padding:1rem;margin:1rem 0"><select id="dvVerEl" style="width:100%;margin-bottom:.5rem"></select><input id="dvVerCode" placeholder="Receipt code" style="width:100%;text-transform:uppercase"><button class="btn btn-primary btn-sm" style="margin-top:.5rem">Verify</button></form><div id="dvVerOut"></div>');
  const nomOpen = e => e.raw.nomination_start && Date.now() >= +new Date(e.raw.nomination_start) && Date.now() <= +new Date(e.raw.nomination_end);
  window.dvNomPos = () => { const e = elections.find(x => x.id == $('#dvNomEl').value); $('#dvNomPosSel').innerHTML = e ? e.positions.map(p => `<option value="${p.id}">${esc(p.name)}</option>`).join('') : ''; };
  async function renderNominate() {
    const open = elections.filter(nomOpen); $('#dvNomEl').innerHTML = open.length ? electionOptions(open) : '<option value="">No nomination window is open</option>'; dvNomPos();
    const { data } = await sb.rpc('my_nominations'); $('#dvMyNoms').innerHTML = (data || []).map(n => `<div class="glass-solid" style="padding:.75rem;margin-bottom:.5rem">${esc(n.election_title)}: ${esc(n.position_name)} <span class="badge ${n.status === 'approved' ? 'badge-success' : n.status === 'rejected' ? 'badge-danger' : 'badge-warning'}">${n.status}</span> ${esc(n.admin_note || '')}</div>`).join('') || '<p class="text-muted">None yet.</p>';
  }
  $('#dvNomForm').onsubmit = async ev => { ev.preventDefault(); const eid = parseInt($('#dvNomEl').value); if (!eid) return showToast('No nomination window is open.', 'error'); const { error } = await sb.rpc('submit_nomination', { p_election: eid, p_position: parseInt($('#dvNomPosSel').value), p_manifesto: $('#dvNomMan').value.trim() }); if (error) return fail(error); showToast('Nomination submitted.', 'success'); $('#dvNomMan').value = ''; renderNominate(); };
  function renderCalendar() {
    const ev = []; elections.forEach(e => { const r = e.raw; [['Nominations open', r.nomination_start], ['Nominations close', r.nomination_end], ['Campaign starts', r.campaign_start], ['Voting opens', r.start_at], ['Voting closes', r.end_at]].forEach(([l, d]) => d && ev.push({ t: +new Date(d), d, l, e: e.title })); ev.push({ t: +new Date(r.end_at) + 1, d: r.end_at, l: e.published ? 'Results published' : 'Results (after publication)', e: e.title }); });
    ev.sort((a, b) => a.t - b.t); $('#dvCal').innerHTML = ev.map(x => `<div style="display:flex;gap:.75rem;padding:.6rem 0;border-left:3px solid ${x.t < Date.now() ? 'var(--border-strong)' : 'var(--accent)'};padding-left:.75rem;margin-left:.25rem"><div style="min-width:150px" class="text-sm text-muted">${fmt(x.d)}</div><div><b>${x.l}</b><div class="text-sm text-muted">${esc(x.e)}</div></div></div>`).join('') || '<p class="text-muted">No elections scheduled.</p>';
  }
  function renderVerify() { $('#dvVerEl').innerHTML = electionOptions(elections); $('#dvVerOut').innerHTML = ''; }
  $('#dvVerForm').onsubmit = async ev => { ev.preventDefault(); const r = await dvVerifyReceipt(parseInt($('#dvVerEl').value), $('#dvVerCode').value); if (r.error) return fail(r.error);
    $('#dvVerOut').innerHTML = r.rows.length ? `<div class="glass-solid" style="padding:1rem;border-left:4px solid var(--success)"><b style="color:var(--success)">Receipt found in the ballot chain.</b>${r.rows.map(x => `<div style="margin-top:.5rem">${esc(x.position_name)}: <b>${esc(x.candidate_name)}</b><div class="text-sm text-muted" style="word-break:break-all">hash ${esc(x.hash)}</div></div>`).join('')}</div>` : '<div class="glass-solid" style="padding:1rem;border-left:4px solid var(--danger)">No ballot found for that receipt in this election.</div>'; };
  const baseNav = window.navigateTo; window.navigateTo = p => { baseNav(p); if (p === 'nominate') renderNominate(); if (p === 'calendar') renderCalendar(); if (p === 'verify') renderVerify(); };
  const links = '<div style="display:flex;gap:.5rem;flex-wrap:wrap;margin:1rem 0"><button class="btn btn-outline btn-sm" onclick="navigateTo(\'nominate\')">Nominate</button><button class="btn btn-outline btn-sm" onclick="navigateTo(\'calendar\')">Election calendar</button><button class="btn btn-outline btn-sm" onclick="navigateTo(\'verify\')">Verify receipt</button></div>';
  const g = $('#dashGreeting'); if (g) g.parentNode.insertAdjacentHTML('afterend', links);
  const el = $('#page-elections .container'); if (el) el.insertAdjacentHTML('afterbegin', '<div style="margin:1rem 0"><button class="btn btn-outline btn-sm" onclick="navigateTo(\'calendar\')">Election calendar</button></div>');
  const baseSuccess = window.renderVoteSuccess; window.renderVoteSuccess = () => { baseSuccess(); const c = $('#page-vote-success .container') || $('#page-vote-success'); if (c && !$('#dvVerBtn')) c.insertAdjacentHTML('beforeend', '<div style="text-align:center;margin:1rem"><button id="dvVerBtn" class="btn btn-outline btn-sm" onclick="navigateTo(\'verify\')">Verify my vote</button></div>'); };

  /* ----- profile ----- */
  $('#page-profile .container').insertAdjacentHTML('beforeend', '<form id="dvProfForm" class="glass-solid" style="padding:1rem;margin-top:1.5rem"><h3>Edit profile</h3><input id="pfName" placeholder="Full name" style="width:100%;margin:.4rem 0"><input id="pfId" placeholder="Student ID" style="width:100%;margin:.4rem 0"><input id="pfDept" placeholder="Department" style="width:100%;margin:.4rem 0"><input id="pfYear" placeholder="Year (e.g. 3rd)" style="width:100%;margin:.4rem 0"><button class="btn btn-primary btn-sm">Save profile</button></form>');
  let prof = null;
  async function loadProfile() { const u = (await sb.auth.getUser()).data.user; if (!u) return; const { data } = await sb.from('profiles').select('*').eq('id', u.id).single(); prof = data; if (!data) return; $('#pfName').value = data.full_name || ''; $('#pfId').value = data.student_id || ''; $('#pfDept').value = data.department || ''; $('#pfYear').value = data.year || '';
    $$('#page-profile span.text-muted').forEach(s => { const v = s.nextElementSibling, l = s.textContent.trim(); if (!v) return; if (l === 'Student ID') v.textContent = data.student_id || '—'; if (l === 'Department') v.textContent = data.department || '—'; if (l === 'Academic Year') v.textContent = data.year || '—'; if (l === 'Batch') s.parentNode.remove(); });
    const h = $('#page-profile .profile-card h2, #page-profile .profile-card h3'); if (h) h.textContent = data.full_name || data.email; const gr = $('#dashGreeting'); if (gr) gr.textContent = `${timeGreeting()}, ${(data.full_name || '').split(' ')[0] || 'student'}!`; }
  $('#dvProfForm').onsubmit = async ev => { ev.preventDefault(); const name = $('#pfName').value.trim(); if (name.length < 2) return showToast('Enter your full name.', 'error'); const { error } = await sb.from('profiles').update({ full_name: name, student_id: $('#pfId').value.trim(), department: $('#pfDept').value.trim(), year: $('#pfYear').value.trim() }).eq('id', prof.id); if (error) return fail(error); showToast('Profile saved.', 'success'); loadProfile(); };
  const baseProfile = window.renderProfile; window.renderProfile = () => { baseProfile(); loadProfile(); };
  const baseDash = window.renderDashboard; window.renderDashboard = () => { baseDash(); loadProfile(); };
  const baseLogin = window.handleStudentLogin; window.addEventListener('dv-login', loadProfile);
})();
