
/* Digital Vote - Supabase integration (Phase 1 core). */
(function () {
  const cfg = window.DV_CONFIG || {};

  if (
    !window.supabase ||
    !cfg.SUPABASE_URL ||
    cfg.SUPABASE_URL.includes('YOUR-PROJECT')
  ) {
    console.warn('Digital Vote: Supabase not configured. Edit assets/js/config.js');
    return;
  }

  const sb = window.supabase.createClient(
    cfg.SUPABASE_URL,
    cfg.SUPABASE_ANON_KEY
  );

  window.dvSb = sb;
  window.dvPosIds = () => posIds;
  window.dvLoadData = () => loadData();

  let posIds = {};
  let otpSentTo = null;

  const statusOf = e => {
    const n = Date.now();
    return n < +new Date(e.start_at)
      ? 'upcoming'
      : n > +new Date(e.end_at)
      ? 'closed'
      : 'active';
  };

  async function loadData() {
    const [el, po, ca] = await Promise.all([
      sb.from('elections').select('*').order('id'),
      sb.from('positions').select('*').order('id'),
      sb.from('candidates').select('*').order('id')
    ]);

    if (el.error) {
      showToast(el.error.message, 'error');
      return;
    }

    posIds = {};
    const posById = {};

    po.data.forEach(p => {
      posById[p.id] = p;
      (posIds[p.election_id] = posIds[p.election_id] || {})[p.name] = p.id;
    });

    const turn = await Promise.all(
      el.data.map(e => sb.rpc('get_turnout', { p_election: e.id }))
    );

    elections = el.data.map((e, i) => {
      const t = turn[i].data || { eligible: 0, voted: 0 };

      return {
        id: e.id,
        title: e.title,
        description: e.description || '',
        status: statusOf(e),
        startDate: e.start_at,
        endDate: e.end_at,
        candidates: 0,
        votes: t.voted,
        eligible: t.eligible,
        progress: t.eligible
          ? Math.round(t.voted * 100 / t.eligible)
          : 0,
        posList: po.data
          .filter(p => p.election_id === e.id)
          .map(p => p.name),
        published: e.results_published,
        raw: e,
        positions: po.data.filter(p => p.election_id === e.id)
      };
    });

    candidates = ca.data.map(c => ({
      id: c.id,
      electionId: c.election_id,
      name: c.name,
      dept: c.department || '',
      year: c.year || '',
      position: (posById[c.position_id] || {}).name,
      desc: c.manifesto || '',
      photo: c.name,
      photoData: c.photo_url || null,
      isNota: c.is_nota,
      positionId: c.position_id
    }));

    updateCandidateCounts();

    const vs = await sb.from('voter_status').select('election_id');
    state.votedElections = new Set(
      (vs.data || []).map(v => v.election_id)
    );
  }

  async function otpStep(emailEl, codeEl, onDone) {
    const email = emailEl.value.trim().toLowerCase();
    const code = codeEl.value.trim();

    if (!email) {
      return showToast('Enter your college email.', 'error');
    }

    if (otpSentTo !== email) {
      const { error } = await sb.auth.signInWithOtp({
        email,
        options: {
          shouldCreateUser: true,
          emailRedirectTo: 'https://rishad2006.github.io/Digital-vote/'
        }
      });

      if (error) {
        return showToast(error.message, 'error');
      }

      otpSentTo = email;
      codeEl.value = '';

      return showToast(
        'Code sent. Type it in the second field and press Login again.',
        'info'
      );
    }

    const { data, error } = await sb.auth.verifyOtp({
      email,
      token: code,
      type: 'email'
    });

    const locked = await sb.rpc('log_login_attempt', {
      p_email: email,
      p_success: !error
    });

    if (error) {
      return showToast(
        locked.data ? 'Too many failures. Try later.' : error.message,
        'error'
      );
    }

    otpSentTo = null;
    await onDone(data.user);
  }

  window.handleStudentLogin = ev => {
    ev.preventDefault();

    otpStep($('#studentId'), $('#studentPass'), async () => {
      await loadData();
      state.isLoggedIn = true;
      updateNavbarForLogin();
      navigateTo('dashboard');
      showToast('Logged in.', 'success');
    });
  };

  window.handleAdminLogin = ev => {
    ev.preventDefault();

    otpStep($('#adminEmail'), $('#adminPass'), async () => {
      const { data } = await sb.rpc('is_admin');

      if (!data) {
        await sb.auth.signOut();
        return showToast('This account is not an admin.', 'error');
      }

      await loadData();
      state.isAdmin = true;
      navigateTo('admin');
      showToast('Welcome, admin.', 'success');
    });
  };

  const baseStudentLogout = window.handleStudentLogout;

  window.handleStudentLogout = async () => {
    await sb.auth.signOut();
    baseStudentLogout();
  };

  const baseAdminLogout = window.handleAdminLogout;

  window.handleAdminLogout = async () => {
    await sb.auth.signOut();
    baseAdminLogout();
  };

  window.submitVote = async () => {
    closeModal('modalVoteConfirm');

    const eid = state.voting.electionId;
    const map = posIds[eid] || {};
    const choices = {};

    Object.entries(state.voting.selections).forEach(([name, cid]) => {
      choices[map[name]] = cid;
    });

    const { data, error } = await sb.rpc('cast_vote', {
      p_election: eid,
      p_choices: choices
    });

    if (error) {
      return showToast(error.message, 'error');
    }

    state.voting.submitted = true;
    state.votedElections.add(eid);
    state.myVotes[eid] = { ...state.voting.selections };

    navigateTo('vote-success');
    window.dvLastReceipt = data;

    setTimeout(() => {
      document.querySelectorAll('.sd-row').forEach(r => {
        const l = r.querySelector('.sd-label');

        if (l && l.textContent === 'Reference') {
          r.querySelector('.sd-value').textContent = data;
        }
      });
    }, 150);

    showToast('Vote recorded. Save your receipt: ' + data, 'success');
  };

  window.dvVerifyReceipt = async (eid, receipt) => {
    const { data, error } = await sb.rpc('verify_receipt', {
      p_election: eid,
      p_receipt: receipt
    });

    return error ? { error: error.message } : { rows: data };
  };

  window.dvVerifyChain = async eid =>
    (await sb.rpc('verify_chain', { p_election: eid })).data;

  window.dvPublishResults = async (eid, pub) =>
    sb.rpc('set_results_published', {
      p_election: eid,
      p_pub: pub
    });

  window.dvGetResults = async eid =>
    sb.rpc('get_results', { p_election: eid });

  sb.auth.getSession().then(async ({ data }) => {
    if (data.session) {
      await loadData();
      state.isLoggedIn = true;
      updateNavbarForLogin();
    } else {
      await loadData().catch(() => {});
    }
  });
})();
