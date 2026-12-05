/* Trợ lý FM26 — đội hình tối ưu, chọn phong cách / Clean Slate, 4 ô chiến thuật, set piece, phát hiện bị bắt bài. */
(function (FM) {
  'use strict';
  var norm = FM.norm, esc = FM.esc, card = FM.card, num = FM.num, int = FM.int;
  function b(s) { return '<b>' + esc(s) + '</b>'; }

  // ================================================================ formations
  var R = {
    GK: ['Goalkeeper', 'Sweeper Keeper'],
    DC: ['Central Defender', 'Ball Playing Defender', 'No-Nonsense Centre-Back'],
    DC3: ['Central Defender', 'Ball Playing Defender', 'No-Nonsense Centre-Back', 'Wide Centre Back'],
    FB: ['Full-Back', 'Defensive Full Back', 'Inverted Full Back', 'Wing-Back', 'Inverted Wing Back'],
    WB: ['Wing-Back', 'Inverted Wing Back', 'Full-Back'],
    DM: ['Defensive Midfielder', 'Anchor', 'Deep Lying Playmaker', 'Ball Winning Midfielder'],
    MC: ['Central Midfielder', 'Box To Box Midfielder', 'Deep Lying Playmaker', 'Ball Winning Midfielder', 'Roaming Playmaker', 'Advanced Playmaker'],
    WM: ['Winger', 'Inverted Winger'],
    AMW: ['Winger', 'Inside Forward', 'Inverted Winger'],
    AMC: ['Advanced Playmaker', 'Trequartista'],
    ST: ['Advanced Forward', 'Poacher', 'Complete Forward', 'Deep Lying Forward', 'Target Forward', 'Pressing Forward', 'Trequartista']
  };
  function S(area, roles, side) { return { area: area, roles: roles, side: side || 'C' }; }
  function back4() { return [S('GK', R.GK), S('DL', R.FB, 'L'), S('DC', R.DC, 'L'), S('DC', R.DC, 'R'), S('DR', R.FB, 'R')]; }
  function back3() { return [S('GK', R.GK), S('DC', R.DC3, 'L'), S('DC', R.DC, 'C'), S('DC', R.DC3, 'R')]; }
  function back5() { return [S('GK', R.GK), S('WBL', R.WB, 'L'), S('DC', R.DC3, 'L'), S('DC', R.DC, 'C'), S('DC', R.DC3, 'R'), S('WBR', R.WB, 'R')]; }
  var FORMATIONS = {
    '4-2-3-1': back4().concat([S('MC', R.MC, 'L'), S('MC', R.MC, 'R'), S('AML', R.AMW, 'L'), S('AMC', R.AMC), S('AMR', R.AMW, 'R'), S('ST', R.ST)]),
    '4-3-3': back4().concat([S('DM', R.DM), S('MC', R.MC, 'L'), S('MC', R.MC, 'R'), S('AML', R.AMW, 'L'), S('AMR', R.AMW, 'R'), S('ST', R.ST)]),
    '4-4-2': back4().concat([S('ML', R.WM, 'L'), S('MC', R.MC, 'L'), S('MC', R.MC, 'R'), S('MR', R.WM, 'R'), S('ST', R.ST, 'L'), S('ST', R.ST, 'R')]),
    '4-4-1-1': back4().concat([S('ML', R.WM, 'L'), S('MC', R.MC, 'L'), S('MC', R.MC, 'R'), S('MR', R.WM, 'R'), S('AMC', R.AMC), S('ST', R.ST)]),
    '4-1-4-1': back4().concat([S('DM', R.DM), S('ML', R.WM, 'L'), S('MC', R.MC, 'L'), S('MC', R.MC, 'R'), S('MR', R.WM, 'R'), S('ST', R.ST)]),
    '4-1-2-1-2': back4().concat([S('DM', R.DM), S('MC', R.MC, 'L'), S('MC', R.MC, 'R'), S('AMC', R.AMC), S('ST', R.ST, 'L'), S('ST', R.ST, 'R')]),
    '3-5-2': back3().concat([S('WBL', R.WB, 'L'), S('DM', R.DM), S('MC', R.MC, 'L'), S('MC', R.MC, 'R'), S('WBR', R.WB, 'R'), S('ST', R.ST, 'L'), S('ST', R.ST, 'R')]),
    '3-4-3': back3().concat([S('ML', R.WM, 'L'), S('MC', R.MC, 'L'), S('MC', R.MC, 'R'), S('MR', R.WM, 'R'), S('AML', R.AMW, 'L'), S('ST', R.ST), S('AMR', R.AMW, 'R')]),
    '3-4-1-2': back3().concat([S('WBL', R.WB, 'L'), S('MC', R.MC, 'L'), S('MC', R.MC, 'R'), S('WBR', R.WB, 'R'), S('AMC', R.AMC), S('ST', R.ST, 'L'), S('ST', R.ST, 'R')]),
    '5-3-2': back5().concat([S('MC', R.MC, 'L'), S('MC', R.MC, 'C'), S('MC', R.MC, 'R'), S('ST', R.ST, 'L'), S('ST', R.ST, 'R')]),
    '5-4-1': back5().concat([S('ML', R.WM, 'L'), S('MC', R.MC, 'L'), S('MC', R.MC, 'R'), S('MR', R.WM, 'R'), S('ST', R.ST)])
  };
  // area compatibility: penalty when a player is not natural there
  var NEAR = {
    DL: { WBL: 0.5, DC: 2 }, DR: { WBR: 0.5, DC: 2 }, WBL: { DL: 0.5, ML: 1 }, WBR: { DR: 0.5, MR: 1 },
    DC: { DM: 1.5, DL: 2, DR: 2 }, DM: { MC: 0.7, DC: 1.5 }, MC: { DM: 0.7, AMC: 0.8 }, AMC: { MC: 0.8, ST: 1 },
    ML: { AML: 0.5, WBL: 1, MC: 2 }, MR: { AMR: 0.5, WBR: 1, MC: 2 }, AML: { ML: 0.5, ST: 1.5, AMR: 1.5 },
    AMR: { MR: 0.5, ST: 1.5, AML: 1.5 }, ST: { AMC: 1, AML: 1.5, AMR: 1.5 }, GK: {}
  };
  var AREA_VI = { GK: 'Thủ môn', DL: 'Hậu vệ trái', DR: 'Hậu vệ phải', DC: 'Trung vệ', WBL: 'Wing-back trái', WBR: 'Wing-back phải',
    DM: 'Tiền vệ phòng ngự', MC: 'Tiền vệ trung tâm', ML: 'Tiền vệ trái', MR: 'Tiền vệ phải', AML: 'Cánh trái', AMR: 'Cánh phải',
    AMC: 'Tiền vệ tấn công', ST: 'Tiền đạo' };
  function slotName(sl) {
    var n = AREA_VI[sl.area] || sl.area;
    if ((sl.area === 'DC' || sl.area === 'MC' || sl.area === 'ST') && sl.side !== 'C') n += sl.side === 'L' ? ' (trái)' : ' (phải)';
    return n + ' ' + sl.area;
  }

  // ================================================================ player value for a slot
  function avail(p) {
    var s = FM.load(), med = s.medical || {};
    if (med.injuries && med.injuries[p.key]) return { ok: false, why: 'chấn thương' };
    if (p.loanOut) return { ok: false, why: 'đang cho mượn' };
    var pen = 0, notes = [];
    var r = med.risk && med.risk[p.key];
    if (r && /at risk|high/i.test(r.a || '')) { pen += 1.5; notes.push('At risk'); }
    else if (r && /sharp/i.test(r.t || '')) { pen += 0.4; notes.push('thiếu nhịp'); }
    if (p.cond != null && p.cond < 85) { pen += (85 - p.cond) * 0.12; notes.push('thể lực ' + p.cond + '%'); }
    return { ok: true, pen: pen, notes: notes };
  }
  function baseScore(p) {
    // when attributes are unknown: average rating / stars / value give a rough level
    var v = 10;
    if (p.avr) v += (p.avr - 6.7) * 5;
    if (p.ca != null) v += (p.ca - 2.5) * 1.5;
    return v;
  }
  // broad positions from the profile card word ("Midfielder", "Centre-back"...)
  var CARD_POS = [[/goalkeeper/i, ['GK']], [/defensive midfielder/i, ['DM']], [/attacking midfielder/i, ['AMC']], [/wide midfielder|left midfielder/i, ['ML', 'MR']],
    [/right midfielder/i, ['MR', 'ML']], [/wing-?back/i, ['WBL', 'WBR', 'DL', 'DR']], [/left[- ]back/i, ['DL', 'WBL']], [/right[- ]back/i, ['DR', 'WBR']], [/full[- ]back/i, ['DL', 'DR']],
    [/centre[- ]back|central defender|defender/i, ['DC']], [/winger/i, ['AML', 'AMR', 'ML', 'MR']], [/striker|forward/i, ['ST']], [/midfielder/i, ['MC', 'DM']]];
  function cardAreas(p) {
    var t = p.cardPos || p.posName || ''; if (!t) return null;
    for (var i = 0; i < CARD_POS.length; i++) if (CARD_POS[i][0].test(t)) { var o = {}; CARD_POS[i][1].forEach(function (a) { o[a] = 1; }); return o; }
    return null;
  }
  /** is he a goalkeeper? attributes and profile card beat a (possibly misread) position list */
  function isKeeper(p) {
    var n = Object.keys(p.attrs || {}).length;
    if (n >= 5) return FM.isGkAttrs(p.attrs);
    if (p.cardPos) return /goalkeeper/i.test(p.cardPos);
    if (p.pitchGk != null) return p.pitchGk;
    return !!(p.areas && p.areas.GK);
  }
  function effAreas(p) {
    var a = Object.assign({}, p.areas || {}), c = cardAreas(p);
    var keys = Object.keys(a);
    if (c && (!keys.length || !keys.some(function (k) { return c[k]; }))) a = c;   // misread list: trust the card
    var gk = isKeeper(p);
    if (gk) return { GK: 1 };
    delete a.GK;
    if (!Object.keys(a).length && p.pitchArea && p.pitchArea !== 'GK') a[p.pitchArea] = 1;   // where he plays on our pitch
    return a;
  }
  function fitArea(p, area) {
    var a = effAreas(p);
    if (!Object.keys(a).length) return null;
    if (a[area]) return 0;
    var best = 9;
    Object.keys(a).forEach(function (k) { var near = NEAR[area] && NEAR[area][k]; if (near != null && near < best) best = near; });
    return best;
  }
  function slotValue(p, sl) {
    var gk = sl.area === 'GK';
    if (gk !== isKeeper(p)) return null;          // keepers only in goal, outfielders never in goal
    var areaPen = fitArea(p, sl.area);
    if (areaPen == null || areaPen >= 9) return null; // unknown or wrong position: never guess
    var best = null;
    sl.roles.forEach(function (rn) {
      var r = FM.roleByName(rn); if (!r) return;
      if ((r.group === 'GK') !== gk) return;
      var sc = FM.roleScore(p.attrs || {}, r);
      if (sc == null) return;
      // unknown key attributes count against him, so a player with all of them known and good wins
      var miss = r.attrs.filter(function (k) { return (p.attrs || {})[k] == null; }).length;
      var adj = sc - miss * 0.8;
      if (!best || adj > best.adj) best = { role: r, sc: sc, adj: adj, miss: miss };
    });
    var approx = !best;
    var v = best ? best.adj : baseScore(p) - 1;   // never let a guess beat real attributes
    var a = avail(p);
    return { v: v - areaPen - a.pen, raw: best ? best.sc : v, miss: best ? best.miss : null, role: best ? best.role : FM.roleByName(sl.roles[0]), approx: approx, areaPen: areaPen, notes: a.notes };
  }

  // ================================================================ optimiser
  function pool() {
    return FM.ourPlayers().filter(function (p) { return avail(p).ok && Object.keys(effAreas(p)).length; });
  }
  /** Hungarian algorithm, n rows (slots) <= m cols (players); null = not allowed. Returns col index per row or -1. */
  function assignMax(V, m) {
    var n = V.length; if (!n) return [];
    var M = Math.max(m, n), BIG = 1e6, i, j;
    var cost = function (r, c) { var v = c < m ? V[r][c] : null; return v == null ? BIG : 100 - v; };
    var u = new Array(n + 1).fill(0), v = new Array(M + 1).fill(0), p = new Array(M + 1).fill(0), way = new Array(M + 1).fill(0);
    for (i = 1; i <= n; i++) {
      p[0] = i; var j0 = 0, minv = new Array(M + 1).fill(Infinity), usedc = new Array(M + 1).fill(false);
      do {
        usedc[j0] = true; var i0 = p[j0], delta = Infinity, j1 = 0;
        for (j = 1; j <= M; j++) if (!usedc[j]) {
          var cur = cost(i0 - 1, j - 1) - u[i0] - v[j];
          if (cur < minv[j]) { minv[j] = cur; way[j] = j0; }
          if (minv[j] < delta) { delta = minv[j]; j1 = j; }
        }
        for (j = 0; j <= M; j++) { if (usedc[j]) { u[p[j]] += delta; v[j] -= delta; } else minv[j] -= delta; }
        j0 = j1;
      } while (p[j0] !== 0);
      do { var jn = way[j0]; p[j0] = p[jn]; j0 = jn; } while (j0);
    }
    var asg = new Array(n).fill(-1);
    for (j = 1; j <= M; j++) if (p[j] && j - 1 < m && V[p[j] - 1][j - 1] != null) asg[p[j] - 1] = j - 1;
    return asg;
  }
  var ROLE_BONUS = 2;
  function bestXI(fname, opts) {
    opts = opts || {};
    var slots = (opts.slots || FORMATIONS[fname]).map(function (s, i) { return Object.assign({ i: i }, s, opts.roleOverride && opts.roleOverride[i] ? { roles: opts.roleOverride[i] } : {}); });
    var ps = opts.pool || pool();
    var val = slots.map(function (sl) { return ps.map(function (p) { return slotValue(p, sl); }); });
    // role priority: in each position, the k players with the best key attributes for the role (k = slots there)
    // get a strong bonus, so e.g. the two centre-backs are the two best Central Defenders of the squad
    var bonus = slots.map(function () { return ps.map(function () { return 0; }); });
    var byArea = {};
    slots.forEach(function (sl, i) { (byArea[sl.area] = byArea[sl.area] || []).push(i); });
    Object.keys(byArea).forEach(function (area) {
      var idx = byArea[area], k = idx.length;
      idx.forEach(function (i) {
        var cand = ps.map(function (p, j) { return { j: j, c: val[i][j] }; })
          .filter(function (x) { return x.c && !x.c.approx && x.c.areaPen === 0; })
          .sort(function (a, b) { return (b.c.raw - (b.c.miss || 0) * 0.8) - (a.c.raw - (a.c.miss || 0) * 0.8); });
        cand.slice(0, k).forEach(function (x) { bonus[i][x.j] = ROLE_BONUS; });
      });
    });
    // exact best assignment (Hungarian algorithm) over all 11 slots at once
    var asg = assignMax(val.map(function (row, i) { return row.map(function (c, j) { return c ? c.v + bonus[i][j] : null; }); }), ps.length);
    var xi = slots.map(function (sl, i) {
      var j = asg[i];
      return { slot: sl, p: j >= 0 ? ps[j] : null, val: j >= 0 ? val[i][j] : null };
    });
    diversify(xi);
    roleBest(xi, ps);
    var total = xi.reduce(function (s, x) { return s + (x.val ? x.val.v : -20); }, 0);
    var approxN = xi.filter(function (x) { return x.val && x.val.approx; }).length;
    var bench = benchFor(xi, ps);
    return { name: fname, pool: ps, xi: xi, total: total, avg: total / xi.length, approx: approxN, bench: bench, missing: xi.filter(function (x) { return !x.p; }).length };
  }
  /** final check by the role actually shown: nobody on the bench who plays that position naturally
   *  may have better key attributes for it than the starter (e.g. both Central Defenders = best two of the squad) */
  function roleBest(xi, ps) {
    var adj = function (p, r) { var sc = FM.roleScore(p.attrs || {}, r); if (sc == null) return null; return sc - r.attrs.filter(function (k) { return (p.attrs || {})[k] == null; }).length * 0.8; };
    for (var it = 0; it < 4; it++) {
      var changed = false;
      xi.forEach(function (x) {
        if (!x.p || !x.val || x.val.approx) return;
        var r = x.val.role, mine = adj(x.p, r);
        if (mine == null) return;
        var best = null;
        ps.forEach(function (q) {
          if (xi.some(function (y) { return y.p === q; }) || !avail(q).ok || isKeeper(q) !== (x.slot.area === 'GK') || fitArea(q, x.slot.area) !== 0) return;
          var a = adj(q, r);
          if (a != null && a > mine + 0.01 && (!best || a > best.a)) best = { q: q, a: a };
        });
        if (best) {
          var nv = slotValue(best.q, x.slot);
          if (!nv) return;
          nv.role = r; nv.raw = FM.roleScore(best.q.attrs, r); nv.miss = r.attrs.filter(function (k) { return best.q.attrs[k] == null; }).length;
          x.p = best.q; x.val = nv; changed = true;
        }
      });
      if (!changed) break;
    }
  }
  // avoid identical roles on paired positions when an alternative is almost as good
  function diversify(xi) {
    function pair(area) { return xi.filter(function (x) { return x.slot.area === area && x.p && !x.val.approx; }); }
    function swapRole(x, names) {
      var best = null;
      names.forEach(function (n) { var r = FM.roleByName(n); var sc = r && FM.roleScore(x.p.attrs, r); if (sc != null && x.slot.roles.indexOf(n) >= 0 && (!best || sc > best.sc)) best = { role: r, sc: sc }; });
      if (best && x.val.raw - best.sc <= 0.6) { x.val.role = best.role; x.val.raw = best.sc; x.val.alt = true; return true; }
      return false;
    }
    var dcs = pair('DC');
    if (dcs.length === 2 && dcs[0].val.role.name === dcs[1].val.role.name) {
      var bp = dcs.slice().sort(function (a, b) { return (b.p.attrs.passing || 0) - (a.p.attrs.passing || 0); })[0];
      swapRole(bp, [dcs[0].val.role.name === 'Ball Playing Defender' ? 'Central Defender' : 'Ball Playing Defender']);
    }
    [['AML', 'AMR', ['Inside Forward', 'Winger']], ['ML', 'MR', ['Inverted Winger', 'Winger']], ['DL', 'DR', ['Full-Back', 'Wing-Back', 'Defensive Full Back']], ['WBL', 'WBR', ['Wing-Back', 'Full-Back']]].forEach(function (q) {
      var L = xi.filter(function (x) { return x.slot.area === q[0] && x.p && !x.val.approx; })[0], Rr = xi.filter(function (x) { return x.slot.area === q[1] && x.p && !x.val.approx; })[0];
      if (!L || !Rr || L.val.role.name !== Rr.val.role.name) return;
      var alt = q[2].filter(function (n) { return n !== L.val.role.name; });
      var cand = [L, Rr].sort(function (a, b) { return (b.p.attrs.shooting || 0) - (a.p.attrs.shooting || 0); });
      if (!swapRole(cand[0], alt)) swapRole(cand[1], alt);
    });
  }
  function benchFor(xi, ps) {
    var inXI = {}; xi.forEach(function (x) { if (x.p) inXI[x.p.key] = 1; });
    var rest = ps.filter(function (p) { return !inXI[p.key]; });
    var out = [];
    var gk = rest.filter(function (p) { return isKeeper(p); })[0];
    if (gk) out.push(gk);
    // one cover per line, then best remaining
    ['DC', 'DL', 'DR', 'MC', 'AML', 'AMR', 'ST'].forEach(function (a) {
      if (out.length >= 7) return;
      var c = rest.filter(function (p) { return out.indexOf(p) < 0 && !isKeeper(p) && effAreas(p)[a]; })
        .sort(function (x, y) { return quality(y) - quality(x); })[0];
      if (c) out.push(c);
    });
    rest.filter(function (p) { return out.indexOf(p) < 0 && !isKeeper(p); }).sort(function (x, y) { return quality(y) - quality(x); })
      .forEach(function (p) { if (out.length < 7) out.push(p); });
    return out;
  }
  function quality(p) { var br = FM.bestRoles(p.attrs || {})[0]; return br ? br.score : baseScore(p); }

  function rankFormations(names) {
    return (names || Object.keys(FORMATIONS)).map(function (n) { return bestXI(n); }).sort(function (a, b) { return b.total - a.total; });
  }

  // ================================================================ team profile (relative to own squad level)
  function avgAttr(xs, k) {
    var v = xs.map(function (x) { return x.p && x.p.attrs ? x.p.attrs[k] : null; }).filter(function (v) { return v != null; });
    return v.length ? v.reduce(function (a, b) { return a + b; }, 0) / v.length : null;
  }
  function profile(xi) {
    var out = xi.filter(function (x) { return x.slot.area !== 'GK'; });
    var all = [];
    out.forEach(function (x) { if (x.p && x.p.attrs) Object.keys(x.p.attrs).forEach(function (k) { if (!/handling|reflexes|kicking|throwing|communication/.test(k)) all.push(x.p.attrs[k]); }); });
    var base = all.length ? all.reduce(function (a, b) { return a + b; }, 0) / all.length : null;
    var line = function (areas) { return out.filter(function (x) { return areas.indexOf(x.slot.area) >= 0; }); };
    var P = {
      base: base, n: all.length,
      pace: avgAttr(out, 'pace'), passing: avgAttr(out, 'passing'), stamina: avgAttr(out, 'stamina'), technique: avgAttr(out, 'technique'),
      teamwork: avgAttr(out, 'teamwork'), decisions: avgAttr(out, 'decisions'), strength: avgAttr(out, 'strength'), aggression: avgAttr(out, 'aggression'),
      defPace: avgAttr(line(['DC', 'DL', 'DR', 'WBL', 'WBR']), 'pace'), atkPace: avgAttr(line(['ST', 'AML', 'AMR', 'ML', 'MR']), 'pace'),
      stAerial: avgAttr(line(['ST']), 'aerial'), wideCross: avgAttr(line(['AML', 'AMR', 'ML', 'MR', 'WBL', 'WBR', 'DL', 'DR']), 'crossing'),
      midPass: avgAttr(line(['DM', 'MC', 'AMC']), 'passing'), midCreat: avgAttr(line(['DM', 'MC', 'AMC']), 'creativity'),
      shooting: avgAttr(line(['ST', 'AMC', 'AML', 'AMR']), 'shooting')
    };
    P.hi = function (k, d) { return P[k] != null && P.base != null && P[k] >= P.base + (d == null ? 1 : d); };
    P.lo = function (k, d) { return P[k] != null && P.base != null && P[k] <= P.base - (d == null ? 1 : d); };
    // team report flags complement missing data
    var f = (FM.load().team || {}).flags || {};
    if (f.pace && P.pace == null) { P.lo = wrapLo(P.lo, ['pace', 'defPace', 'atkPace']); }
    if (f.passing && P.passing == null) { P.lo = wrapLo(P.lo, ['passing', 'midPass']); }
    return P;
  }
  function wrapLo(fn, keys) { return function (k, d) { return keys.indexOf(k) >= 0 ? true : fn(k, d); }; }

  // ================================================================ styles
  var CAT = { DC: 'D', DL: 'F', DR: 'F', WBL: 'F', WBR: 'F', DM: 'M', MC: 'M', ML: 'W', MR: 'W', AML: 'W', AMR: 'W', AMC: 'A', ST: 'S' };
  var STYLE_REQ = {
    'Tiki-Taka': { forms: ['4-3-3', '4-2-3-1', '4-1-4-1'], all: ['passing', 'technique', 'decisions'] },
    'Vertical Tiki-Taka': { forms: ['4-3-3', '4-2-3-1', '3-4-3'], all: ['passing', 'technique'], S: ['movement', 'pace'], W: ['pace', 'dribbling'] },
    'Control Possession': { forms: ['4-2-3-1', '4-3-3', '4-1-4-1'], all: ['passing', 'decisions', 'teamwork'] },
    'Gegenpress': { forms: ['4-3-3', '4-2-3-1', '4-1-2-1-2', '4-4-2'], all: ['stamina', 'teamwork', 'aggression'], D: ['pace', 'positioning'] },
    'Wing Play': { forms: ['4-4-2', '4-2-3-1', '4-3-3', '3-4-3', '3-5-2', '5-3-2'], W: ['crossing', 'pace', 'dribbling'], F: ['crossing', 'pace', 'stamina'], S: ['aerial', 'strength'], key: 'WF' },
    'Route One': { forms: ['4-4-2', '4-4-1-1', '5-3-2'], S: ['aerial', 'strength'], D: ['aerial', 'strength'], M: ['strength', 'stamina'], key: 'S' },
    'Fluid Counter-Attack': { forms: ['4-2-3-1', '4-3-3', '4-4-1-1'], S: ['pace', 'movement'], W: ['pace', 'dribbling'], M: ['passing', 'decisions'], A: ['passing', 'creativity'] },
    'Direct Counter-Attack': { forms: ['4-4-2', '4-2-3-1', '5-3-2'], S: ['pace', 'shooting'], W: ['pace'], M: ['passing', 'stamina'], D: ['positioning', 'tackling'] },
    'Catenaccio': { forms: ['5-3-2', '3-5-2', '4-1-4-1'], D: ['positioning', 'tackling', 'decisions'], F: ['positioning', 'tackling'], M: ['positioning', 'tackling', 'teamwork'], S: ['pace'] },
    'Low Block': { forms: ['5-4-1', '4-1-4-1', '5-3-2'], D: ['positioning', 'tackling', 'strength'], F: ['positioning', 'tackling'], M: ['positioning', 'teamwork', 'stamina'], S: ['pace', 'strength'] }
  };
  function slotMeets(x, req, base) {
    if (!x.p || x.slot.area === 'GK') return null;
    var c = CAT[x.slot.area];
    var attrs = req[c] || req.all;
    if (!attrs) return true;
    var a = x.p.attrs || {};
    var v = attrs.map(function (k) { return a[k]; }).filter(function (v) { return v != null; });
    if (v.length < Math.ceil(attrs.length / 2)) return null;
    return v.reduce(function (s, y) { return s + y; }, 0) / v.length >= base + 0.5;
  }
  function styleFit(style, cache) {
    var req = STYLE_REQ[style];
    var best = null;
    req.forms.forEach(function (fn) {
      var r = cache[fn] || (cache[fn] = bestXI(fn));
      var P = profile(r.xi);
      if (P.base == null) return;
      var met = 0, known = 0, keyMet = 0, keyN = 0;
      r.xi.forEach(function (x) {
        var m = slotMeets(x, req, P.base);
        if (m == null) return;
        known++; if (m) met++;
        if (req.key && req.key.indexOf(CAT[x.slot.area]) >= 0) { keyN++; if (m) keyMet++; }
      });
      if (!known) return;
      var fit = met / known;
      var sc = fit * 10 + r.avg * 0.3;
      if (!best || sc > best.sc) best = { style: style, form: fn, xi: r, met: met, known: known, fit: fit, sc: sc, keyOk: !req.key || (keyN && keyMet >= Math.min(req.key.length > 1 ? 3 : 1, keyN)) };
    });
    return best;
  }

  // ================================================================ tactic settings
  function settingsFor(kind, P, opp) {
    var s = {};
    var slowDef = P.lo('defPace', 0.5), fastAtk = P.hi('atkPace', 0.5);
    var goodPass = P.hi('passing', 0.5) || P.hi('midPass', 1), badPass = P.lo('passing', 0.5) && !P.hi('midPass', 0.5);
    var fit = P.hi('stamina', 0.5), aerial = P.hi('stAerial', 1.5), cross = P.hi('wideCross', 1);
    if (kind === 'B') return {
      'Team Mentality': 'Defensive', 'Width': 'Narrow', 'Passing Tempo': 'Slow', 'Creative Freedom': 'Disciplined',
      'Defensive Line': 'Deep', 'Closing Down': 'Own Half', 'Tackling': 'Normal', 'Offside Trap': 'No', 'Time Wasting': 'Yes',
      'Passing Style': badPass ? 'Long' : 'Mixed', 'Passing Focus': 'Mixed', 'Final Third': fastAtk ? 'Through Balls' : 'Shoot On Sight', 'Goalkeeper Distribution': 'Long'
    };
    if (kind === 'C') return {
      'Team Mentality': 'Attacking (sau phút 80: Overload)', 'Width': 'Wide', 'Passing Tempo': 'Fast', 'Creative Freedom': 'Expressive',
      'Defensive Line': slowDef ? 'Balanced' : 'High', 'Closing Down': 'All Over', 'Tackling': 'Committed', 'Offside Trap': slowDef ? 'No' : 'Yes', 'Time Wasting': 'No',
      'Passing Style': goodPass ? 'Mixed' : 'Direct', 'Passing Focus': cross ? 'Both Flanks' : 'Mixed', 'Final Third': (aerial || cross ? 'Early Crosses, ' : '') + 'Work Into Box', 'Goalkeeper Distribution': 'Short'
    };
    // A / D / generic: from the team profile
    var counter = kind === 'counter';
    var poss = kind === 'possession';
    s['Team Mentality'] = counter ? 'Counter' : poss ? 'Control' : (P.base != null && P.n > 60 ? 'Balanced' : 'Balanced');
    s['Width'] = poss ? (cross ? 'Wide' : 'Balanced') : (cross || fastAtk ? 'Wide' : 'Balanced');
    s['Passing Tempo'] = counter ? 'Fast' : poss ? (goodPass ? 'Slow' : 'Normal') : (fastAtk ? 'Fast' : 'Normal');
    s['Creative Freedom'] = P.hi('decisions', 0.7) || P.hi('midCreat', 1) ? 'Expressive' : P.lo('decisions', 0.7) ? 'Disciplined' : 'Balanced';
    s['Defensive Line'] = slowDef || counter ? 'Deep' : (P.hi('defPace', 1) ? 'High' : 'Balanced');
    s['Closing Down'] = counter ? 'Own Half' : fit && P.hi('teamwork', 0) ? 'All Over' : 'Own Half';
    s['Tackling'] = P.hi('aggression', 1) && P.hi('strength', 0.5) ? 'Committed' : 'Normal';
    s['Offside Trap'] = s['Defensive Line'] === 'High' ? 'Yes' : 'No';
    s['Time Wasting'] = 'No';
    s['Passing Style'] = counter ? (badPass ? 'Long' : 'Direct') : poss ? 'Short' : (badPass ? 'Direct' : goodPass ? 'Short' : 'Mixed');
    s['Passing Focus'] = cross ? 'Both Flanks' : (P.hi('midPass', 1) ? 'Centre' : 'Mixed');
    var ft = [];
    ft.push(cross || aerial ? 'Early Crosses' : 'Look For Overlap');
    ft.push(P.hi('shooting', 1) ? 'Shoot On Sight' : 'Work Into Box');
    ft.push(fastAtk || counter ? 'Through Balls' : 'Run At Defence');
    s['Final Third'] = ft.join(', ');
    s['Goalkeeper Distribution'] = s['Passing Style'] === 'Short' ? 'Short' : s['Passing Style'] === 'Long' ? 'Long' : 'Mixed';
    // opponent tweaks
    if (opp) {
      var w = (opp.weaknesses || []).map(norm).join(' '), st = (opp.strengths || []).map(norm).join(' ');
      if (/pace/.test(w) && !counter) { s['Final Third'] = s['Final Third'].replace(/Run At Defence|Through Balls/, 'Through Balls'); s['Passing Style'] = s['Passing Style'] === 'Short' ? 'Mixed' : s['Passing Style']; }
      if (/pace/.test(st)) { s['Defensive Line'] = 'Deep'; s['Offside Trap'] = 'No'; }
      if (/passing|decisions/.test(w) && fit) s['Closing Down'] = 'All Over';
      if (/aerial/.test(w)) s['Final Third'] = s['Final Third'].replace('Look For Overlap', 'Early Crosses');
    }
    return s;
  }
  var SET_VI = { 'Team Mentality': 'Mentality', 'Width': 'Width', 'Passing Tempo': 'Tempo', 'Creative Freedom': 'Creative Freedom',
    'Defensive Line': 'Def. Line', 'Closing Down': 'Closing Down', 'Tackling': 'Tackling', 'Offside Trap': 'Offside Trap', 'Time Wasting': 'Time Wasting',
    'Passing Style': 'Passing Style', 'Passing Focus': 'Passing Focus', 'Final Third': 'Final Third', 'Goalkeeper Distribution': 'GK Distribution' };
  function settingsLines(s) {
    var g = [['Shape', ['Team Mentality', 'Width', 'Passing Tempo', 'Creative Freedom']], ['Defence', ['Defensive Line', 'Closing Down', 'Tackling', 'Offside Trap', 'Time Wasting']], ['Attack', ['Final Third', 'Passing Style', 'Passing Focus', 'Goalkeeper Distribution']]];
    return g.map(function (x) { return '<b>' + x[0] + ':</b> ' + x[1].filter(function (k) { return s[k]; }).map(function (k) { return esc(SET_VI[k]) + ' ' + b(s[k]); }).join(' · '); });
  }
  function xiLines(r, compact) {
    var lines = r.xi.map(function (x) {
      if (!x.p) return '⚠️ ' + esc(slotName(x.slot)) + ': <i>không có ai</i>';
      var v = x.val;
      // key attributes of the role, and whether someone else is better at it
      var keys = v.approx ? '' : ' <span class="muted">(' + v.role.attrs.map(function (k) { var a = (x.p.attrs || {})[k]; return FM.attrShort(k) + ' ' + (a == null ? '?' : a); }).join(' · ') + ')</span>';
      var rival = null;
      if (!v.approx) (r.pool || []).forEach(function (q) {
        if (q === x.p || isKeeper(q) !== (x.slot.area === 'GK')) return;
        var can = fitArea(q, x.slot.area); if (can == null || can >= 9) return;   // only players who can play there
        if (r.xi.some(function (y) { return y.p === q && y.slot.area === x.slot.area; })) return;   // the partner in the same position
        var sc = FM.roleScore(q.attrs || {}, v.role);
        if (sc != null && sc > v.raw + 0.4 && v.role.attrs.every(function (k) { return (q.attrs || {})[k] != null; }) && (!rival || sc > rival.sc)) rival = { q: q, sc: sc, can: fitArea(q, x.slot.area) };
      });
      var top = !v.approx && !rival ? ' ⭐' : '';
      var riv = rival ? '<br><span class="muted">↳ ' + esc(rival.q.name) + ' hợp vai trò này hơn (' + rival.sc.toFixed(1) + ')' +
        (r.xi.some(function (y) { return y.p === rival.q; }) ? ' nhưng đang được xếp ở vị trí khác (tổng đội mạnh hơn)' : avail(rival.q).ok ? ' nhưng lệch vị trí' : ' nhưng đang chấn thương/không sẵn sàng') + '</span>' : '';
      return esc(slotName(x.slot)) + ': ' + b(x.p.name) + ' — ' + esc(v.role.name) + (v.approx ? ' <span class="muted">(ước lượng, chưa có chỉ số)</span>' : ' ' + v.raw.toFixed(1) + top + keys) + riv +
        (v.areaPen > 0 && v.areaPen < 3 ? ' <span class="muted">(trái sở trường)</span>' : '') + (v.notes && v.notes.length ? ' ⚠️ ' + esc(v.notes.join(', ')) : '');
    });
    if (!compact && r.bench.length) lines.push('<span class="muted">Dự bị: ' + r.bench.map(function (p) { return esc(p.name); }).join(', ') + '</span>');
    return lines;
  }

  // ================================================================ full analysis
  function analyzeTeam() {
    var s = FM.load();
    var ps = pool();
    var withAttrs = ps.filter(function (p) { return p.attrs && Object.keys(p.attrs).length >= 8; }).length;
    var res = { pool: ps.length, withAttrs: withAttrs };
    if (ps.length < 11) return res;
    var cache = {};
    var ranked = rankFormations();
    ranked.forEach(function (r) { cache[r.name] = r; });
    res.ranked = ranked;
    res.best = ranked[0];
    res.P = profile(res.best.xi);
    var fits = Object.keys(STYLE_REQ).map(function (st) { return styleFit(st, cache); }).filter(Boolean).sort(function (a, b) { return b.sc - a.sc; });
    res.fits = fits;
    var top = fits[0];
    res.cleanSlate = !top || top.fit < 0.8 || !top.keyOk;
    res.enough = withAttrs >= 8;
    // plan A
    var opp = s.prematch && s.prematch.opp ? s.prematch : null;
    var aForm = res.cleanSlate ? res.best : top.xi;
    var aKind = !res.cleanSlate && /counter|low block|catenaccio|route/i.test(top.style) ? 'counter' : !res.cleanSlate && /tiki|possession/i.test(top.style) ? 'possession' : 'auto';
    var A = { slot: 'A', title: 'Đá chính', style: res.cleanSlate ? 'Clean Slate' : top.style, xi: aForm, set: settingsFor(aKind, profile(aForm.xi), opp), kind: aKind };
    var bForm = ['5-4-1', '5-3-2', '4-1-4-1'].map(function (n) { return cache[n]; }).sort(function (x, y) { return y.total - x.total; })[0];
    var B = { slot: 'B', title: 'Giữ kết quả', style: (styleFit('Low Block', cache) || {}).fit >= (styleFit('Catenaccio', cache) || {}).fit ? 'Low Block' : 'Catenaccio', xi: bForm, set: settingsFor('B', profile(bForm.xi)) };
    res.plans_aForm = aForm.name;
    var cForm = ['4-1-2-1-2', '4-4-2', '3-4-1-2', '4-2-3-1'].map(function (n) { return cache[n]; }).sort(function (x, y) { return y.total - x.total; })[0];
    var C = { slot: 'C', title: 'Đuổi tỉ số', style: 'Clean Slate', xi: cForm, set: settingsFor('C', profile(cForm.xi)) };
    var dKind = aKind === 'counter' ? 'possession' : 'counter';
    var dCands = dKind === 'counter' ? ['4-4-2', '4-2-3-1', '5-3-2', '4-4-1-1'] : ['4-3-3', '4-2-3-1', '4-1-4-1'];
    dCands = dCands.filter(function (n) { return n !== aForm.name; });
    var dForm = dCands.map(function (n) { return cache[n]; }).sort(function (x, y) { return y.total - x.total; })[0];
    var rev = { id: 'rev', title: 'Phá thế: ngược kiểu đá chính', style: 'Clean Slate', xi: dForm, set: settingsFor(dKind, profile(dForm.xi), opp), kind: dKind,
      why: 'Đổi hẳn kiểu chơi so với ô A (' + (dKind === 'counter' ? 'lùi sâu, phản công nhanh' : 'cầm bóng, chuyền ngắn') + ') để đối thủ đang bắt bài A không theo kịp.', sc: dForm.avg - 0.2 };
    var D = weirdPlan(cache, opp, res, aKind, rev);
    res.plans = [A, B, C, D];
    s.plan = { at: Date.now(), slots: res.plans.map(function (p) { return { slot: p.slot, title: p.title, style: p.style, form: p.xi.name, kind: p.kind }; }) };
    FM.save();
    return res;
  }

  function weirdPlan(cache, opp, res, aKind, rev) {
    var w = opp ? (opp.weaknesses || []).map(norm).join(' ') : '', st = opp ? (opp.strengths || []).map(norm).join(' ') : '';
    var oppRoles = ((FM.load().tactic || {}).opp || {}).roles || [];
    var P = res.P;
    var opts = [];
    function mk(id, title, form, kind, ro, why, extra) {
      var r = bestXI(form, { roleOverride: ro });
      var set = settingsFor(kind, profile(r.xi), opp);
      Object.assign(set, extra || {});
      return { slot: 'D', title: 'Phá thế: ' + title, style: 'Clean Slate', xi: r, set: set, why: why, id: id, sc: r.avg, kind: kind };
    }
    var f442 = FORMATIONS['4-4-2'], f433 = FORMATIONS['4-3-3'], f4141 = FORMATIONS['4-1-2-1-2'], f343 = FORMATIONS['3-4-3'];
    function idx(F, area, side) { for (var i = 0; i < F.length; i++) if (F[i].area === area && (!side || F[i].side === side)) return i; return -1; }
    // 1. counter in one line behind slow defenders
    if (/pace/.test(w) || P.hi('atkPace', 1)) {
      var ro = {}; ro[idx(f442, 'ST', 'L')] = ['Advanced Forward']; ro[idx(f442, 'ST', 'R')] = ['Poacher', 'Advanced Forward'];
      opts.push(mk('long', 'phòng ngự sâu, phản công một đường', '4-4-2', 'counter', ro, 'Đối thủ chậm' + (/pace/.test(w) ? '' : ' hoặc hàng công bạn nhanh') + ': lùi sâu kéo họ dâng lên rồi chuyền dài ra sau lưng hàng thủ.', { 'Passing Style': 'Long', 'Final Third': 'Through Balls, Shoot On Sight', 'Defensive Line': 'Deep', 'Team Mentality': 'Counter' }));
    }
    // 2. aerial bombardment
    if (/aerial|height/.test(w) || P.hi('stAerial', 2)) {
      var ro2 = {}; ro2[idx(f442, 'ST', 'L')] = ['Target Forward']; ro2[idx(f442, 'ML')] = ['Winger']; ro2[idx(f442, 'MR')] = ['Winger'];
      opts.push(mk('air', 'dội bóng bổng', '4-4-2', 'auto', ro2, 'Đối thủ yếu không chiến: tạt sớm liên tục cho Target Forward.', { 'Width': 'Wide', 'Passing Focus': 'Both Flanks', 'Final Third': 'Early Crosses, Work Into Box' }));
    }
    // 3. suffocating press through the middle
    if (/passing|decisions|composure/.test(w) && !P.lo('stamina', 0.5)) {
      opts.push(mk('press', 'pressing nghẹt thở trung lộ', '4-1-2-1-2', 'auto', null, 'Đối thủ chuyền/ra quyết định kém: dồn người vào giữa và ép tầm cao.', { 'Width': 'Narrow', 'Closing Down': 'All Over', 'Tackling': 'Committed', 'Defensive Line': P.lo('defPace', 0.5) ? 'Balanced' : 'High', 'Passing Tempo': 'Fast' }));
    }
    // 4. lopsided flank against their overloaded / inverted side
    var weakSide = null;
    if (oppRoles.length) {
      if (oppRoles.indexOf('IWB') >= 0 || oppRoles.indexOf('IFB') >= 0) weakSide = 'phía hậu vệ bó vào của họ';
    }
    {
      var ro4 = {}; ro4[idx(f433, 'DL')] = ['Wing-Back']; ro4[idx(f433, 'AML')] = ['Winger']; ro4[idx(f433, 'DR')] = ['Defensive Full Back', 'Full-Back']; ro4[idx(f433, 'AMR')] = ['Inside Forward', 'Inverted Winger'];
      var l = mk('lop', 'lệch cánh', '4-3-3', 'auto', ro4, 'Dồn quân một cánh (Wing-Back + Winger bên trái), cánh phải thủ chắc với hậu vệ phòng ngự và tiền đạo cánh bó vào' + (weakSide ? ', đánh vào ' + weakSide : '') + '. Đối thủ phải dịch đội hình và hở cánh còn lại.', { 'Passing Focus': 'Left', 'Final Third': 'Look For Overlap, Work Into Box, Run At Defence' });
      l.sc -= 0.3; opts.push(l);
    }
    // 5. false nine
    {
      var ro5 = {}; ro5[idx(f433, 'ST')] = ['Deep Lying Forward', 'Trequartista']; ro5[idx(f433, 'AML')] = ['Inside Forward']; ro5[idx(f433, 'AMR')] = ['Inside Forward'];
      var f9 = mk('f9', 'không tiền đạo cắm (False 9)', '4-3-3', 'auto', ro5, 'Tiền đạo lùi xuống kéo trung vệ đối thủ theo, hai Inside Forward băng vào khoảng trống. Hiệu quả với đội có trung vệ chậm hoặc kèm người.', { 'Passing Style': 'Short', 'Final Third': 'Through Balls, Work Into Box', 'Width': 'Balanced' });
      f9.sc -= 0.5; opts.push(f9);
    }
    // 6. back three that morphs
    {
      var ro6 = {}; ro6[idx(f343, 'DC', 'C')] = ['Ball Playing Defender']; ro6[idx(f343, 'DC', 'L')] = ['Wide Centre Back']; ro6[idx(f343, 'DC', 'R')] = ['Wide Centre Back'];
      var b3 = mk('b3', '3 hậu vệ biến hình', '3-4-3', 'auto', ro6, 'Hai trung vệ dạt cánh (Wide Centre Back) dâng lên hỗ trợ biên khi có bóng, khi mất bóng lùi về thành 3–5 người.', {});
      b3.sc -= 0.6; opts.push(b3);
    }
    if (rev) { rev.slot = 'D'; opts.push(rev); }
    // the break-glass slot must differ from the main style
    if (aKind === 'counter') opts = opts.filter(function (o) { return o.kind !== 'counter'; });
    opts = opts.filter(function (o) { return o.xi.name !== res.plans_aForm || o.id === 'lop' || o.id === 'f9'; });
    // opponent-specific ideas first, then generic ones
    opts.forEach(function (o) { if ((o.id === 'long' && /pace/.test(w)) || (o.id === 'air' && /aerial|height/.test(w)) || (o.id === 'press' && /passing|decisions|composure/.test(w))) o.sc += 1.5; });
    opts.sort(function (a, b) { return b.sc - a.sc; });
    var e = opts[0];
    e.alts = opts.slice(1, 3).map(function (o) { return o.title.replace('Phá thế: ', ''); });
    if (!opp) e.why += ' (Chưa có thông tin đối thủ — mở Pre-Match Hub và bấm 📷 để ô D nhắm đúng điểm yếu đối thủ.)';
    return e;
  }

  // ================================================================ cards for the Tactics tab
  function planCards() {
    var res = analyzeTeam();
    var cards = [];
    if (!res.ranked) {
      cards.push(card('Cần thêm dữ liệu', 'warn', [
        'Mới có ' + res.pool + ' cầu thủ dùng được (cần ít nhất 11, biết vị trí).',
        'Đọc danh sách đội: Tactics → Formation (danh sách bên phải) hoặc Squad, cuộn hết và bấm 📷 ở mỗi trang.',
        'Muốn chính xác: mở hồ sơ từng cầu thủ chính và bấm 📷 (app lấy đủ chỉ số để tính điểm vai trò).',
        'Mẹo nhanh: Set Pieces → Takers, lật qua các trang Penalty/Corner/Free Kick và bấm 📷 — mỗi trang cho 2 chỉ số của cả đội.'
      ]));
      return cards;
    }
    var unk = unknownPos();
    if (unk.length) cards.push(card('Chưa biết vị trí', 'warn', [esc(unk.map(function (p) { return p.name; }).join(', ')) + ' chưa được xếp vì app chưa biết họ đá vị trí nào → mở hồ sơ (thẻ ghi Midfielder/Centre-back…) hoặc Club Squad và bấm 📷.']));
    var dq = res.withAttrs < 14 ? card('Độ chính xác', 'warn', ['Có chỉ số đầy đủ của ' + res.withAttrs + '/' + res.pool + ' cầu thủ. Người không có chỉ số được ước lượng theo điểm trung bình/vị trí — mở hồ sơ họ và bấm 📷 để chính xác hơn.']) : null;
    if (dq) cards.push(dq);
    // formations
    cards.push(card('Sơ đồ hợp đội nhất', 'good', res.ranked.slice(0, 4).map(function (r, i) {
      return (i === 0 ? '🥇 ' : '• ') + b(r.name) + ' — điểm TB ' + r.avg.toFixed(1) + (r.missing ? ' <span class="muted">(thiếu ' + r.missing + ' vị trí)</span>' : '');
    })));
    // styles
    if (!res.enough) {
      cards.push(card('Phong cách (Create Tactic)', 'warn', ['Chưa đủ chỉ số để chấm phong cách (cần ít nhất 8 cầu thủ có chỉ số đầy đủ, hiện có ' + res.withAttrs + ').', 'Tạm thời cài Clean Slate theo ô A; sơ đồ và đội hình dưới đây xếp theo vị trí sở trường.']));
    }
    var fl = !res.enough ? [] : res.fits.slice(0, 6).map(function (f) {
      return b(f.style) + ' (' + esc(f.form) + '): ' + f.met + '/' + f.known + ' vị trí đạt' + (!f.keyOk ? ' ⚠️ thiếu vị trí then chốt' : '');
    });
    if (res.enough) fl.push(res.cleanSlate ? '➡️ Không phong cách nào đạt ≥ 8/10 → nên chọn ' + b('Clean Slate') + ' và tự cài theo ô A bên dưới.' : '➡️ Hợp nhất: ' + b(res.fits[0].style) + ' với sơ đồ ' + esc(res.fits[0].form) + '.');
    if (res.enough) cards.push(card('Phong cách (Create Tactic)', res.cleanSlate ? 'warn' : 'good', fl));
    // weaknesses → transfers for the preferred style
    var top = res.fits[0];
    if (top && res.enough) {
      var req = STYLE_REQ[top.style], P = profile(top.xi.xi), miss = [];
      top.xi.xi.forEach(function (x) { if (slotMeets(x, req, P.base) === false) miss.push(slotName(x.slot) + ' (' + (req[CAT[x.slot.area]] || req.all).map(FM.attrShort).join(', ') + ')'); });
      if (miss.length) cards.push(card('Muốn đá ' + top.style + ' cần nâng cấp', 'info', miss.slice(0, 4).map(esc)));
    }
    // plans
    res.plans.forEach(function (pl) {
      // order: players + roles, then tactic settings, then substitutes
      var items = ['<b>Đội hình ' + esc(pl.xi.name) + '</b>'].concat(xiLines(pl.xi, true));
      items.push('<b>Chiến thuật</b> · Phong cách: ' + b(pl.style) + (pl.why ? ' — <i>' + esc(pl.why) + '</i>' : ''));
      items = items.concat(settingsLines(pl.set));
      if (pl.xi.bench && pl.xi.bench.length) items.push('<b>Dự bị:</b> ' + pl.xi.bench.map(function (p) { return esc(p.name); }).join(', '));
      if (pl.alts && pl.alts.length) items.push('<span class="muted">Phương án phá thế khác: ' + esc(pl.alts.join(', ')) + '</span>');
      cards.push(card('Ô ' + pl.slot + ' — ' + pl.title, pl.slot === 'A' ? 'good' : 'info', items));
    });
    cards.push(card('Dùng 4 ô thế nào', 'info', [
      'Ô 1 = A (đá chính), ô 2 = B (giữ kết quả), ô 3 = C (đuổi tỉ số), ô 4 = D (phá thế). A, B, C để cố định; chỉ ô 4 lưu đè trước mỗi trận theo đối thủ.',
      'Trong trận app sẽ báo: dẫn cuối trận → ô B; thua sau phút 60 → ô C; bị bắt bài (thế trận đảo chiều) → ô D.',
      'Ô D vừa là kiểu đá ngược với A, vừa nhắm điểm yếu đối thủ. Đá cùng một kiểu nhiều trận mà kết quả đi xuống → dùng D làm kiểu chính vài trận.'
    ]));
    return cards;
  }

  // ================================================================ set pieces
  var SP_ATTR = { sho: 'shooting', tec: 'technique', pas: 'passing', crs: 'crossing', hea: 'aerial', aer: 'aerial', pac: 'pace', str: 'strength' };
  function spType(title) {
    var t = norm(title);
    var side = /right/.test(t) ? 'R' : /left/.test(t) ? 'L' : 'C';
    var kind = /penalty/.test(t) ? 'pen' : /corner/.test(t) ? 'corner' : /throw/.test(t) ? 'throw' : /free kick/.test(t) ? (/deep/.test(t) ? 'fkdeep' : /centre/.test(t) ? 'fkcentral' : 'fkwide') : 'other';
    var part = /\(takers\)/i.test(title) ? 'takers' : /\(attack\)/i.test(title) ? 'attack' : /\(defence\)/i.test(title) ? 'defence' : null;
    return { kind: kind, side: side, part: part, label: title.replace(/\s*\((Takers|Attack|Defence)\)\s*/i, '').trim() };
  }
  var SP_VI = { pen: 'Penalty', corner: 'Phạt góc', fkdeep: 'Đá phạt xa', fkcentral: 'Đá phạt trực diện', fkwide: 'Đá phạt bên cánh', throw: 'Ném biên', other: 'Tình huống cố định' };
  function footLevel(rgb) {
    if (!rgb) return null;
    var r = rgb[0], g = rgb[1], bl = rgb[2], mx = Math.max(r, g, bl), mn = Math.min(r, g, bl);
    if (mx - mn < 35) return 0;                 // grey: very weak
    if (g > r + 30 && g > bl + 30) return 3;    // green: strong
    if (g > 150 && r > 150 && bl < 110) return 2; // yellow
    return 1;                                   // orange
  }
  var FOOT_VI = ['rất yếu', 'yếu', 'khá', 'tốt'];
  function sampleOne(ctx, rect) { try { var r = ctx.sample ? ctx.sample([rect]) : null; return r && r[0] ? r[0] : null; } catch (e) { return null; } }

  function parseTakers(d, ctx, sp) {
    var sh = d.findWords('Pen')[0] || d.findWords('SP')[0];
    var nameH = d.findWords('Player')[0];
    if (!nameH) return [];
    var hdr = d.words.filter(function (w) { return Math.abs(w.cy - nameH.cy) < 0.02 && w.cx > (sh ? sh.cx + 0.05 : 0.45) && w.cx < 0.65 && /^[A-Z][a-z]{2}$/.test(w.t.trim()); })
      .sort(function (a, b) { return a.cx - b.cx; });
    var rows = d.lines.filter(function (l) { return l.b[1] > nameH.b[3] && l.cx < (sh ? sh.cx : 0.4) && /^[A-Z][A-Za-zÀ-ÿ'\- ]+,\s?[A-Z]\.?$/.test(l.t.trim()); });
    var out = [];
    rows.forEach(function (l) {
      var nm = l.t.trim();
      var h = l.b[3] - l.b[1];
      var row = { name: nm, attrs: {} };
      var pk = d.leftOf(l, 0.15, function (w) { return /^(GK|D[LRC]|WB[LR]|DMC?|M[LRC]|AM[LRC]|F[LRC]|ST|S\d{1,2})$/.test(w.t.trim()); })[0];
      row.pkd = pk ? pk.t.trim() : null;
      hdr.forEach(function (H) {
        var k = SP_ATTR[norm(H.t)];
        var v = d.words.filter(function (w) { return Math.abs(w.cy - l.cy) < h * 0.8 && Math.abs(w.cx - H.cx) < 0.03 && /^\d{1,2}$/.test(w.t.trim()); })[0];
        if (k && v) row.attrs[k] = int(v.t);
      });
      if (sh && ctx && ctx.sample) {
        var cx = sh.cx, a1 = hdr[0] ? hdr[0].cx : cx + 0.17, dx = a1 - cx;
        var st = sampleOne(ctx, [cx - 0.045, l.cy - h * 0.45, cx + 0.045, l.cy + h * 0.45]);
        if (st && st[4] + st[5] > 15) row.stars = Math.round(10 * st[4] / (st[4] + st[5])) / 2;
        var r1 = h * 0.35;
        var f1 = sampleOne(ctx, [cx + dx * 0.5 - r1 * 0.6, l.cy - r1, cx + dx * 0.5 + r1 * 0.6, l.cy + r1]);
        var f2 = sampleOne(ctx, [cx + dx * 0.725 - r1 * 0.6, l.cy - r1, cx + dx * 0.725 + r1 * 0.6, l.cy + r1]);
        row.footL = footLevel(f1); row.footR = footLevel(f2);
      }
      out.push(row);
    });
    // remember in the store
    var s = FM.load();
    out.forEach(function (r) {
      var p = FM.player(r.name, true); p.ours = true;
      Object.assign(p.attrs, r.attrs);
      if (r.footL != null) p.foot = { l: r.footL, r: r.footR };
      p.sp = p.sp || {}; if (r.stars != null) p.sp[sp.kind] = r.stars;
      if (r.pkd && !/^S\d/.test(r.pkd)) p.pkd = r.pkd;
      r.p = p;
    });
    FM.save();
    return out;
  }
  function takerScore(r, sp) {
    var a = r.attrs, v = (r.stars != null ? r.stars : 2) * 2;
    var keys = sp.kind === 'pen' ? ['shooting', 'technique'] : sp.kind === 'fkcentral' ? ['shooting', 'passing'] : ['crossing', 'passing'];
    var n = 0, t = 0; keys.forEach(function (k) { if (a[k] != null) { t += a[k]; n++; } });
    if (n) v += (t / n) * 0.35;
    var want = null;
    if (sp.kind === 'corner' || sp.kind === 'fkwide' || sp.kind === 'fkdeep' || sp.kind === 'fkcentral') want = sp.side === 'R' ? 'l' : sp.side === 'L' ? 'r' : null;
    if (want && r.footL != null) v += ((want === 'l' ? r.footL : r.footR) || 0) * (sp.kind === 'fkcentral' ? 0.3 : 0.6);
    if (r.pkd && /^S\d/.test(r.pkd)) v -= 3; // substitutes are rarely on the pitch
    return { v: v, want: want };
  }
  function takersCards(rows, sp) {
    var cards = [];
    if (!rows.length) return [card('Không đọc được bảng', 'warn', ['Cuộn lên đầu bảng Takers rồi bấm 📷 lại.'])];
    var sc = rows.map(function (r) { var t = takerScore(r, sp); return { r: r, v: t.v, want: t.want }; }).sort(function (a, b) { return b.v - a.v; });
    var want = sc[0].want;
    var st0 = FM.load(); st0.spTakers = st0.spTakers || {}; st0.spTakers[sp.kind + sp.side] = sc[0].r.p ? sc[0].r.p.key : FM.pkey(sc[0].r.name); FM.save();
    var items = sc.slice(0, 3).map(function (x, i) {
      var r = x.r, bits = [];
      if (r.stars != null) bits.push(r.stars + '★');
      Object.keys(r.attrs).forEach(function (k) { bits.push(FM.attrShort(k) + ' ' + r.attrs[k]); });
      if (r.footL != null) bits.push('chân trái ' + FOOT_VI[r.footL] + ', phải ' + FOOT_VI[r.footR]);
      return (i + 1) + '. ' + b(FM.titleCase(r.name)) + ' — ' + esc(bits.join(', ')) + (r.pkd && /^S\d/.test(r.pkd) ? ' <span class="muted">(đang dự bị)</span>' : '');
    });
    var notes = [];
    if (want) notes.push('Bóng từ cánh ' + (sp.side === 'R' ? 'phải' : 'trái') + ' → ưu tiên người thuận chân ' + b(want === 'l' ? 'trái' : 'phải') + ' để bóng xoáy vào khung thành (inswinger), thủ môn khó bắt.');
    if (sp.kind === 'pen') notes.push('Penalty: ưu tiên số sao Pen, rồi Shooting/Technique. Người đá chính nên là người hay đá chính.');
    if (sp.kind === 'fkcentral') notes.push('Đá phạt trực diện: người đá cần Shooting cao; nếu không ai ≥ mức trung bình đội +2 thì chọn Distribution ' + b('Best Header') + ' thay vì Shoot.');
    notes.push('Chạm cầu thủ để thêm vào danh sách Takers theo đúng thứ tự trên (người thứ 2, 3 đá khi người trước không có trên sân).');
    cards.push(card('Người đá ' + SP_VI[sp.kind] + ' — ' + sp.label, 'good', items.concat(notes)));
    var cmp = rows.filter(function (r) { return r.footL != null; });
    if (cmp.length >= 6 && (sp.kind === 'corner' || /fk/.test(sp.kind))) {
      var lf = rows.filter(function (r) { return r.footL === 3; }).map(function (r) { return FM.titleCase(r.name); });
      notes = ['Thuận chân trái: ' + (lf.length ? esc(lf.join(', ')) : 'không ai') + ' → nên đá các quả từ cánh PHẢI; người thuận phải đá cánh TRÁI.'];
      cards.push(card('Chân thuận', 'info', notes));
    }
    return cards;
  }

  function parseInstructions(d) {
    var out = [];
    d.lines.forEach(function (l) {
      if (l.cx < 0.6) return;
      var m = l.t.trim().match(/^([A-Z][A-Za-zÀ-ÿ'\- ]+,(?:\s?[A-Z])?)\.?$/);
      if (!m) return;
      var ins = d.lines.filter(function (o) { return o !== l && o.b[1] >= l.b[1] && o.b[1] - l.b[3] < 0.04 && Math.abs(o.b[0] - l.b[0]) < 0.04; })[0];
      var pos = d.leftOf(l, 0.2, function (w) { return /^(GK|D[LRC]|WB[LR]|DMC?|M[LRC]|AM[LRC]|F[LRC]|ST)$/.test(w.t.trim()); })[0];
      var pl = FM.player(m[1].replace(/,$/, ''), true);
      var ps = pos ? pos.t.trim() : (pl.pkd && !/^S\d/.test(pl.pkd) ? pl.pkd : null);
      if (!ps && pl.areas) ps = ['DC', 'DL', 'DR', 'DM', 'MC', 'ML', 'MR', 'AML', 'AMR', 'AMC', 'ST', 'GK'].filter(function (a) { return pl.areas[a]; })[0] || null;
      if (ps === 'ST') ps = 'FC';
      out.push({ name: pl.name || m[1], ins: ins ? ins.t.trim() : '', pos: ps, p: pl });
    });
    return out;
  }
  function aerialOf(p) { return p.attrs && p.attrs.aerial != null ? p.attrs.aerial : null; }
  function headerRank(list) {
    return list.map(function (x) {
      var a = aerialOf(x.p), st = x.p.attrs && x.p.attrs.strength;
      var guess = a == null ? ({ DC: 12, FC: 11, ST: 11, DM: 9, DMC: 9 }[x.pos || ''] || 7) + (st ? (st - 10) * 0.3 : 0) : a + (st ? (st - 10) * 0.2 : 0);
      return { x: x, v: guess, known: a != null };
    }).sort(function (a, b) { return b.v - a.v; });
  }
  function instructionCards(d, sp) {
    var list = parseInstructions(d);
    var dist = ['Far Post', 'Near Post', 'Short', 'Edge of Area', 'Penalty Spot', 'Best Header', 'Long', 'Cross Far', 'Cross Centre', 'Cross Near', 'Shoot', 'Wide Left', 'Wide Right'].filter(function (o) { return d.has(o); });
    var s = FM.load(), opp = s.prematch || {};
    var oppAir = (opp.strengths || []).some(function (x) { return /aerial|height/i.test(x); }), oppWeakAir = (opp.weaknesses || []).some(function (x) { return /aerial|height/i.test(x); });
    var oppPace = (opp.strengths || []).some(function (x) { return /pace/i.test(x); });
    var cards = [];
    var tk = (s.spTakers || {})[sp.kind + sp.side];
    var takerX = tk ? list.filter(function (x) { return x.p && x.p.key === tk; })[0] : null;
    var hr = headerRank(list.filter(function (x) { return x !== takerX; }));
    var known = hr.filter(function (h) { return h.known; }).length;
    var vals = hr.filter(function (h) { return h.known; }).map(function (h) { return h.v; });
    var top3 = vals.slice(0, 3), base = FM.ourPlayers().map(function (p) { return aerialOf(p); }).filter(function (v) { return v != null; });
    var avgTop = top3.length ? top3.reduce(function (a, c) { return a + c; }, 0) / top3.length : null;
    var avgAll = base.length ? base.reduce(function (a, c) { return a + c; }, 0) / base.length : null;
    var strongAir = avgTop != null && avgAll != null ? avgTop >= avgAll + 2 : null;
    if (sp.part === 'attack') {
      var keepBack = oppPace ? 3 : 2;
      var fwd = hr.slice(0, Math.min(4, hr.length - keepBack));
      var backPri = function (h) { var ps = h.x.pos || ''; return /^DM/.test(ps) ? 0 : /^(MC|DL|DR|WB)/.test(ps) ? 1 : /^(ML|MR|AM)/.test(ps) ? 2 : /^DC/.test(ps) ? 3 : 4; };
      var backs = hr.filter(function (h) { return fwd.indexOf(h) < 0; }).sort(function (a, c) { return backPri(a) - backPri(c) || a.v - c.v; }).slice(0, keepBack);
      var items = [];
      items.push('Lên đánh đầu (' + b('Go Forward') + (sp.kind === 'corner' ? ', người giỏi nhất ' + b('Attack Far Post') : '') + '): ' + fwd.map(function (h) { return b(FM.titleCase(h.x.name)) + (h.known ? ' (Aerial ' + aerialOf(h.x.p) + ')' : ''); }).join(', '));
      items.push('Ở lại chống phản công (' + b('Stay Back') + '): ' + backs.map(function (h) { return esc(FM.titleCase(h.x.name)); }).join(', ') + (oppPace ? ' — đối thủ có tốc độ nên giữ 3 người.' : ''));
      items.push('Còn lại: ' + b('Stay Back If Needed') + '.' + (takerX ? ' (' + esc(FM.titleCase(takerX.name)) + ' là người đá nên không tính.)' : ''));
      var wrong = list.filter(function (x) { return fwd.some(function (h) { return h.x === x; }) && /stay back/i.test(x.ins) || backs.some(function (h) { return h.x === x; }) && /go forward|far post|near post/i.test(x.ins); });
      if (wrong.length) items.push('⚠️ Đang cài ngược: ' + wrong.map(function (x) { return esc(FM.titleCase(x.name)) + ' (' + esc(x.ins) + ')'; }).join(', '));
      cards.push(card('Nhiệm vụ khi tấn công — ' + sp.label, 'good', items));
      // distribution
      var pick = null, why = '';
      var has = function (o) { return dist.indexOf(o) >= 0; };
      if (sp.kind === 'corner') {
        if (strongAir === false || (oppAir && !strongAir)) { pick = has('Short') ? 'Short' : 'Edge of Area'; why = 'đội không mạnh không chiến' + (oppAir ? ', đối thủ lại mạnh' : '') + ' → chơi ngắn hoặc cho người sút xa ở rìa vòng cấm.'; }
        else { pick = has('Far Post') ? 'Far Post' : 'Near Post'; why = (strongAir ? 'có người đánh đầu tốt' : 'mặc định an toàn') + (oppWeakAir ? ', đối thủ yếu không chiến' : '') + ' → tạt cột xa cho người đánh đầu giỏi nhất.'; }
      } else if (sp.kind === 'fkcentral') {
        var taker = FM.ourPlayers().filter(function (p) { return p.attrs && p.attrs.shooting != null; }).sort(function (a, c) { return c.attrs.shooting - a.attrs.shooting; })[0];
        var shAvg = FM.ourPlayers().map(function (p) { return p.attrs && p.attrs.shooting; }).filter(function (v) { return v != null; });
        var shM = shAvg.length ? shAvg.reduce(function (a, c) { return a + c; }, 0) / shAvg.length : 10;
        if (taker && taker.attrs.shooting >= shM + 2 && has('Shoot')) { pick = 'Shoot'; why = taker.name + ' có Shooting ' + taker.attrs.shooting + ' → sút thẳng.'; }
        else { pick = has('Best Header') ? 'Best Header' : 'Short'; why = 'không có người sút phạt giỏi → tìm người đánh đầu tốt nhất.'; }
      } else {
        if (strongAir === false) { pick = has('Short') ? 'Short' : 'Cross Near'; why = 'không chiến yếu → chuyền ngắn giữ bóng.'; }
        else { pick = has('Best Header') ? 'Best Header' : has('Cross Far') ? 'Cross Far' : dist[0]; why = 'tạt cho người đánh đầu tốt nhất.'; }
      }
      if (pick) cards.push(card('Cách đá (Distribution)', 'info', ['Chọn ' + b(pick) + ': ' + esc(why), known < 3 ? '<span class="muted">Chưa biết chỉ số Aerial của đa số cầu thủ — mở hồ sơ trung vệ/tiền đạo và bấm 📷 để chính xác hơn.</span>' : null]));
    } else if (sp.part === 'defence') {
      var mm = hr.filter(function (h) { return !/F|ST/.test(h.x.pos || ''); }).slice(0, 3);
      var fwdS = list.filter(function (x) { return /F|ST/.test(x.pos || ''); }).sort(function (a, c) { return ((c.p.attrs || {}).pace || 0) - ((a.p.attrs || {}).pace || 0); })[0];
      var it = ['Kèm người (' + b('Man-Mark') + '): ' + mm.map(function (h) { return b(FM.titleCase(h.x.name)) + (h.known ? ' (Aerial ' + aerialOf(h.x.p) + ')' : ''); }).join(', ') + ' → kèm những người đánh đầu nguy hiểm nhất của đối thủ.'];
      if (fwdS) it.push('Đứng trên chờ phản công (' + b('Stay Forward') + '): ' + b(FM.titleCase(fwdS.name)) + (fwdS.p.attrs && fwdS.p.attrs.pace ? ' (Pace ' + fwdS.p.attrs.pace + ')' : '') + '.');
      it.push('Còn lại: ' + b('No Specific Instructions') + '.' + (oppAir ? ' Đối thủ mạnh không chiến → không để ai Stay Forward ngoài 1 tiền đạo.' : ''));
      cards.push(card('Nhiệm vụ khi phòng ngự — ' + sp.label, 'good', it));
    }
    return cards;
  }

  FM.screens.unshift({
    id: 'setpiece', vi: 'Tình huống cố định (Set Pieces)',
    detect: function (d) {
      if (d.has('tap set piece instruction')) return true;
      var t = d.lines.some(function (l) { return l.b[1] < 0.12 && /\((Takers|Attack|Defence)\)/i.test(l.t) && /kick|corner|throw|penalty/i.test(l.t); });
      return t && (d.has('set pieces') || d.has('distribution') || d.has('instructions') || d.has('takers'));
    },
    run: function (d, ctx) {
      var titleL = d.lines.filter(function (l) { return l.b[1] < 0.12 && /\((Takers|Attack|Defence)\)/i.test(l.t); })[0];
      var sp = spType(titleL ? titleL.t : '');
      if (d.has('tap set piece instruction')) {
        var name = d.lines.filter(function (l) { return l.b[1] < 0.22 && l.b[1] > 0.12 && /^[A-Z][a-z]+ [A-Z]/.test(l.t.trim()); })[0];
        var p = name ? FM.player(name.t.trim(), false) : null;
        var desc = {
          'No Specific Instructions': 'theo vị trí mặc định', 'Stay Back': 'luôn ở lại phía sau', 'Stay Forward': 'đứng trên chờ phản công',
          'Man-Mark': 'kèm một cầu thủ đối phương', 'Stay Back If Needed': 'ở lại nếu đội thiếu người phía sau', 'Go Forward': 'lên vòng cấm tham gia'
        };
        var items = Object.keys(desc).filter(function (k) { return d.has(k); }).map(function (k) { return b(k) + ': ' + desc[k]; });
        if (p) {
          var a = aerialOf(p);
          items.unshift(b(p.name) + (a != null ? ' — Aerial ' + a : '') + (p.attrs && p.attrs.pace ? ', Pace ' + p.attrs.pace : '') + '. Xem đề xuất đầy đủ ở màn danh sách nhiệm vụ (đóng bảng này rồi bấm 📷).');
        }
        return { title: 'Nhiệm vụ set piece', cards: [card('Ý nghĩa các lựa chọn', 'info', items)] };
      }
      if (sp.part === 'takers') return { title: 'Set piece — ' + sp.label, cards: takersCards(parseTakers(d, ctx, sp), sp) };
      if (sp.part) return { title: 'Set piece — ' + sp.label, cards: instructionCards(d, sp) };
      return { title: 'Set Pieces', cards: [card('Set Pieces', 'info', ['Mở Takers, Attack hoặc Defence của từng tình huống rồi bấm 📷.'])] };
    }
  });

  // ================================================================ in-match: score/time slot switching + "being read"
  function matchPlanCards(m) {
    var s = FM.load();
    var out = [];
    if (m.minute == null || m.final) return out;
    var hist = m.hist = m.hist || [];
    if (hist.length && m.minute < hist[hist.length - 1].min) hist.length = 0; // new match
    if (m.stats && (!hist.length || hist[hist.length - 1].min !== m.minute)) hist.push({ min: m.minute, st: m.stats, opp: ((s.tactic.opp || {}).shape || {})['Team Mentality'] || null });
    if (hist.length > 30) hist.splice(0, hist.length - 30);
    var we = m.weAreHome == null ? true : m.weAreHome;
    var gf = we ? m.hg : m.ag, ga = we ? m.ag : m.hg;
    var items = [];
    if (gf != null) {
      var diff = gf - ga;
      if (diff > 0 && m.minute >= 75) items.push('Đang dẫn phút ' + m.minute + ' → chuyển sang ' + b('ô B (giữ kết quả)') + '.');
      else if (diff < 0 && m.minute >= 60) items.push('Đang thua phút ' + m.minute + ' → chuyển sang ' + b('ô C (đuổi tỉ số)') + (m.minute >= 80 ? ', Mentality Overload' : '') + '.');
    }
    // being read: compare the last 15+ minutes with the period before
    var cur = hist[hist.length - 1];
    var pivot = null;
    for (var i = hist.length - 2; i >= 0; i--) { if (cur && cur.min - hist[i].min >= 15) { pivot = hist[i]; break; } }
    if (cur && pivot && pivot.min >= 10) {
      var g = function (h, k, ours) { var v = h.st[k]; return v ? (we === ours ? v[0] : v[1]) : null; };
      var oB = g(pivot, 'Shots', true), tB = g(pivot, 'Shots', false), oN = g(cur, 'Shots', true), tN = g(cur, 'Shots', false);
      if (oB != null && tB != null && oN != null && tN != null) {
        var dO = oN - oB, dT = tN - tB, span = cur.min - pivot.min;
        var before = oB - tB;
        if (before >= 0 && dT >= dO + 3) {
          var changed = pivot.opp && cur.opp && pivot.opp !== cur.opp;
          var slot = (s.plan && s.plan.slots) ? s.plan.slots.filter(function (x) { return x.slot === 'D'; })[0] : null;
          items.push('🔄 ' + b('Có dấu hiệu bị bắt bài') + ': ' + span + ' phút qua đối thủ sút ' + dT + ', bạn ' + dO + ' (trước đó ' + oB + '–' + tB + ')' + (changed ? ', họ đã đổi sang ' + esc(cur.opp) : '') + '. Chuyển sang ' + b('ô D') + (slot ? ' (' + esc(slot.form) + ', ' + esc(slot.title.replace('Phá thế: ', '')) + ')' : '') + '.');
        }
      }
      var pB = g(pivot, 'Possession', true), pN = g(cur, 'Possession', true);
      if (pB != null && pN != null && pB - pN >= 10) items.push('Kiểm soát bóng tụt từ ' + pB + '% xuống ' + pN + '% → đối thủ đã chỉnh chiến thuật; cân nhắc ô D.');
    }
    if (items.length) out.push(card('Đổi ô chiến thuật', 'warn', items));
    FM.save();
    return out;
  }

  // Create Tactic screen: add the squad-based style verdict
  FM.screens.forEach(function (sc) {
    if (sc.id !== 'create') return;
    var run0 = sc.run;
    sc.run = function (d, ctx) {
      var r = run0(d, ctx);
      try {
        var res = analyzeTeam();
        if (res.ranked && res.enough) {
          var it = res.fits.slice(0, 4).map(function (f) { return b(f.style) + ': ' + f.met + '/' + f.known + ' vị trí đạt (' + esc(f.form) + ')'; });
          it.push(res.cleanSlate ? '➡️ Chọn ' + b('Clean Slate') + ' rồi cài theo ô A ở tab Chiến thuật.' : '➡️ Chọn ' + b(res.fits[0].style) + ', sơ đồ ' + esc(res.fits[0].form) + '.');
          r.cards.unshift(card('Theo chỉ số đội bạn', res.cleanSlate ? 'warn' : 'good', it));
        } else if (res.ranked) {
          r.cards.unshift(card('Theo đội hình của bạn', 'info', ['Sơ đồ hợp vị trí nhất: ' + b(res.best.name) + '. Chưa đủ chỉ số để chấm phong cách → mở hồ sơ các cầu thủ chính và bấm 📷.']));
        }
      } catch (e) {}
      return r;
    };
  });

  var AREA_ROLES = { GK: R.GK, DC: R.DC, DL: R.FB, DR: R.FB, WBL: R.WB, WBR: R.WB, DM: R.DM, MC: R.MC, ML: R.WM, MR: R.WM, AML: R.AMW, AMR: R.AMW, AMC: R.AMC, ST: R.ST, FC: R.ST };
  /** value of a player at an area (null if he can't play there); used for substitutions and sale decisions */
  function areaValue(p, area) {
    area = area === 'FC' ? 'ST' : area;
    var roles = AREA_ROLES[area]; if (!roles || !p) return null;
    var v = slotValue(p, S(area, roles));
    return v ? v.v : null;
  }
  function unknownPos() { return FM.ourPlayers().filter(function (p) { return avail(p).ok && !Object.keys(effAreas(p)).length; }); }
  Object.assign(FM, { assignMax: assignMax, areaValue: areaValue, unknownPos: unknownPos, effAreas: effAreas, isKeeper: isKeeper, FORMATIONS: FORMATIONS, bestXI: bestXI, rankFormations: rankFormations, analyzeTeam: analyzeTeam, planCards: planCards, matchPlanCards: matchPlanCards, profile: profile, settingsFor: settingsFor });
})(FM);
