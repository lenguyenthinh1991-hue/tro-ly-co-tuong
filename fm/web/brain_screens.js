/* Trợ lý FM26 — nhận diện màn hình, đọc dữ liệu, tư vấn theo từng màn hình. */
(function (FM) {
  'use strict';
  var norm = FM.norm, esc = FM.esc, money = FM.money, fm$ = FM.fmtMoney, int = FM.int, num = FM.num;

  // ---------------------------------------------------------------- helpers
  function card(title, tone, items, extra) {
    return Object.assign({ h: title, tone: tone || 'info', items: (items || []).filter(Boolean) }, extra || {});
  }
  function b(s) { return '<b>' + esc(s) + '</b>'; }
  function headerClub(doc) {
    var l = doc.lines.filter(function (l) {
      return l.b[1] < 0.06 && l.b[0] > 0.08 && l.b[0] < 0.45 && /[a-z]{3}/.test(l.n) &&
        !/day$|^\d|aug|sep|oct|nov|dec|jan|feb|mar|apr|may|jun|jul/.test(l.n);
    }).sort(function (a, b) { return a.b[0] - b.b[0]; })[0];
    return l ? l.t.replace(/^[^A-Za-z]+/, '').trim() : null;
  }
  function headerTitle(doc) {
    var l = doc.lines.filter(function (l) { return l.b[1] > 0.04 && l.b[1] < 0.1 && l.b[0] > 0.08 && l.b[0] < 0.4; })
      .sort(function (a, b) { return a.b[0] - b.b[0]; });
    return l.map(function (x) { return x.t; }).join(' ');
  }
  function gameDate(doc) {
    var d = doc.lines.filter(function (l) { return l.b[0] > 0.7 && l.b[0] < 0.85 && l.b[1] < 0.1; }).map(function (l) { return l.t; }).join(' ');
    var m = d.match(/(\d{1,2})(?:ST|ND|RD|TH)?\s*([A-Z]{3})[^0-9]*(\d{4})?/i);
    return m ? (m[1] + ' ' + m[2].toUpperCase() + (m[3] ? ' ' + m[3] : '')) : null;
  }
  function isOurClub(name) {
    var s = FM.load();
    if (!name || !s.club) return null;
    var a = norm(name), c = norm(s.club);
    return a === c || a.indexOf(c) === 0 || c.indexOf(a) === 0 || a.split(' ')[0] === c.split(' ')[0];
  }
  var CLUB_FIELDS = ['team', 'medical', 'finance', 'prematch', 'match', 'plan', 'spTakers', 'tactic', 'targets', 'results'];
  function blankField(k) { return k === 'medical' ? { injuries: {}, risk: {}, updated: 0 } : k === 'tactic' ? { our: {}, opp: {} } : k === 'results' ? [] : k === 'plan' ? null : {}; }
  var SLOTS = 10;
  /** keep each club in one of 10 slots; when all are full the least recently used club is dropped */
  function slotFor(s, club) {
    if (!Array.isArray(s.clubSlots)) s.clubSlots = [];
    while (s.clubSlots.length < SLOTS) s.clubSlots.push(null);
    var i = s.clubSlots.findIndex(function (c) { return c && sameClub(c, club); });
    if (i >= 0) { s.clubSlots[i] = club; return null; }
    // adopt clubs saved before slots existed
    i = s.clubSlots.indexOf(null);
    if (i >= 0) { s.clubSlots[i] = club; return null; }
    var lru = -1, lt = Infinity;
    s.clubSlots.forEach(function (c, j) { if (c === s.club) return; var t = (s.saves && s.saves[c] && s.saves[c].at) || 0; if (t < lt) { lt = t; lru = j; } });
    var gone = s.clubSlots[lru];
    if (s.saves) delete s.saves[gone];
    s.clubSlots[lru] = club;
    addLog(s, 'Đủ 10 slot: xoá dữ liệu ' + gone + ' (lâu không dùng nhất) để lưu ' + club);
    return gone;
  }
  function stashClub(s) {
    if (!s.club) return;
    s.saves = s.saves || {};
    slotFor(s, s.club);
    var st = { ours: Object.keys(s.players).filter(function (k) { return s.players[k].ours; }), at: Date.now() };
    CLUB_FIELDS.forEach(function (k) { st[k] = s[k]; });
    s.saves[s.club] = st;
  }
  function switchClub(s, name) {
    var old = s.club;
    stashClub(s);
    Object.keys(s.players).forEach(function (k) { s.players[k].ours = false; });
    var key = s.saves && Object.keys(s.saves).filter(function (c) { return sameClub(c, name); })[0];
    var st = key ? s.saves[key] : null;
    CLUB_FIELDS.forEach(function (k) { s[k] = st && st[k] != null ? st[k] : blankField(k); });
    if (st) st.ours.forEach(function (k) { if (s.players[k]) s.players[k].ours = true; });
    s.club = key || name;
    var dropped = slotFor(s, s.club);
    if (old) { addLog(s, 'Chuyển CLB: ' + old + ' → ' + s.club + (st ? ' (khôi phục dữ liệu cũ)' : ' (CLB mới)')); s.clubChanged = { from: old, to: s.club, restored: !!st, dropped: dropped, at: Date.now() }; }
  }
  /** strong screens (finances, medical, post-match, talk, pre-match) belong to the manager's own club; weak ones (squad, team report) may show any club. Returns 'other' when a weak screen shows a different club. */
  function setClub(name, weak) {
    if (!name) return false;
    name = name.replace(/[^A-Za-zÀ-ÿ'&.\- ]/g, '').replace(/\s+/g, ' ').trim();
    if (name.length < 3 || /hub|report|squad|centre|tactic|finance|set pieces|talking/i.test(name)) return false;
    var s = FM.load();
    if (!s.club) { switchClub(s, name); return false; }
    if (sameClub(s.club, name)) return false;
    if (weak) return 'other';
    switchClub(s, name);
    return true;
  }
  FM.slotList = function () {
    var s = FM.load(); if (!Array.isArray(s.clubSlots)) s.clubSlots = [];
    // move clubs saved before slots existed into free slots
    Object.keys(s.saves || {}).concat(s.club ? [s.club] : []).forEach(function (c) { if (!s.clubSlots.some(function (x) { return x && sameClub(x, c); })) slotFor(s, c); });
    while (s.clubSlots.length < SLOTS) s.clubSlots.push(null);
    return s.clubSlots.map(function (c, i) {
      if (!c) return { i: i, club: null };
      var cur = s.club && sameClub(c, s.club), sv = (s.saves || {})[c] || {};
      var n = cur ? FM.ourPlayers().length : (sv.ours || []).length;
      return { i: i, club: c, current: !!cur, players: n, at: cur ? Date.now() : sv.at, results: ((cur ? s.results : sv.results) || []).length };
    });
  };
  FM.useSlot = function (i) { var s = FM.load(); var c = (s.clubSlots || [])[i]; if (!c || (s.club && sameClub(c, s.club))) return false; switchClub(s, c); FM.save(); return true; };
  FM.clearSlot = function (i) {
    var s = FM.load(); var c = (s.clubSlots || [])[i]; if (!c) return;
    if (s.club && sameClub(c, s.club)) { FM.forgetClub(); s = FM.load(); }
    if (s.saves) delete s.saves[c];
    s.clubSlots[i] = null; addLog(s, 'Xoá slot ' + (i + 1) + ': ' + c); FM.save();
  };
  FM.forgetClub = function () { var s = FM.load(); stashClub(s); Object.keys(s.players).forEach(function (k) { s.players[k].ours = false; }); CLUB_FIELDS.forEach(function (k) { s[k] = blankField(k); }); addLog(s, 'Bỏ CLB ' + s.club + ', chờ nhận CLB mới'); s.club = null; FM.save(); };
  function sameClub(a, b) {
    var x = norm(a).replace(/[^a-z ]/g, '').trim(), y = norm(b).replace(/[^a-z ]/g, '').trim();
    if (!x || !y) return false;
    return x === y || x.indexOf(y) === 0 || y.indexOf(x) === 0;
  }
  /** Does a scoreboard label ("NTH", "Fulham", "Man Utd") denote this club? */
  function labelIsClub(label, club) {
    if (!label || !club) return false;
    var l = norm(label).replace(/[^a-z]/g, ''), c = norm(club).replace(/[^a-z ]/g, '').trim();
    if (!l) return false;
    if (sameClub(label, club)) return true;
    var cc = c.replace(/ /g, '');
    if (l.length <= 4) {
      if (l[0] !== cc[0]) return false;
      var i = 0; for (var j = 0; j < cc.length && i < l.length; j++) if (cc[j] === l[i]) i++;
      if (i === l.length) return true;
      var ini = c.split(' ').map(function (w) { return w[0]; }).join('');
      return ini.indexOf(l) === 0;
    }
    return c.split(' ')[0] === l || cc.indexOf(l) === 0;
  }
  /** Sample colours: rects normalised → [[r,g,b,purple,orange,grey,red,green,white],...] or null */
  function sample(ctx, rects) {
    if (!ctx || !ctx.sample || !rects.length) return null;
    try { var r = ctx.sample(rects); return r && r.length === rects.length ? r : null; } catch (e) { return null; }
  }
  /** Star rating (0–5, halves) in a rect, from orange vs grey star pixels. */
  function stars(ctx, rect) {
    var r = sample(ctx, [rect]);
    if (!r) return null;
    var o = r[0][4], g = r[0][5];
    if (o + g < 15) return null;
    return Math.round(10 * o / (o + g)) / 2;
  }
  function starsBelow(doc, ctx, label) {
    var w = doc.findWords(label)[0];
    if (!w) return null;
    var lw = w.b[2] - w.b[0], h = w.h;
    var cx = w.cx;
    return stars(ctx, [cx - lw * 0.95, w.b[3] + h * 0.15, cx + lw * 0.95, w.b[3] + h * 2.6]);
  }
  function starTxt(v) { return v == null ? '?' : (v + '★'); }

  /** Option groups (purple = selected). groups: [[label, [options]]]; returns {label: selected} */
  function selectedOptions(doc, ctx, groups) {
    var heads = groups.map(function (g) { return { g: g, w: doc.findWords(g[0])[0] }; }).filter(function (x) { return x.w; });
    heads.sort(function (a, b) { return a.w.cy - b.w.cy; });
    var out = {};
    heads.forEach(function (H, i) {
      var top = H.w.b[3], bottom = i + 1 < heads.length ? heads[i + 1].w.b[1] : top + 0.2;
      var x0 = H.w.b[0] - 0.02;
      var found = [];
      H.g[1].forEach(function (opt) {
        var hits = doc.findWords(opt).filter(function (w) { return w.cy > top && w.cy < bottom + 0.005 && w.b[0] >= x0; });
        if (hits.length) found.push({ opt: opt, w: hits[0] });
      });
      var sel = null;
      var rects = found.map(function (f) {
        var pad = f.w.h * 0.9;
        return [f.w.b[0] - pad, f.w.b[1] - pad * 0.6, f.w.b[2] + pad, f.w.b[3] + pad * 0.6];
      });
      var smp = sample(ctx, rects);
      if (smp) {
        var best = -1;
        smp.forEach(function (s, k) { if (s[3] > 220 && s[3] > best) { best = s[3]; sel = found[k].opt; } });
      }
      if (!sel && found.length === H.g[1].length - 1) {
        // fallback: white-on-purple text is sometimes missed; the missing option is the selected one
        sel = H.g[1].filter(function (o) { return !found.some(function (f) { return f.opt === o; }); })[0];
        if (sel) out[H.g[0] + '?'] = true;
      }
      if (sel) out[H.g[0]] = sel;
    });
    return out;
  }
  var SHAPE_GROUPS = [
    ['Team Mentality', ['Contain', 'Defensive', 'Counter', 'Balanced', 'Control', 'Attacking', 'Overload']],
    ['Width', ['Narrow', 'Balanced', 'Wide']],
    ['Passing Tempo', ['Slow', 'Normal', 'Fast']],
    ['Creative Freedom', ['Disciplined', 'Balanced', 'Expressive']]
  ];
  var DEF_GROUPS = [
    ['Defensive Line', ['Deep', 'Balanced', 'High']],
    ['Closing Down', ['Sit Back', 'Own Half', 'All Over']],
    ['Tackling', ['Cautious', 'Normal', 'Committed']],
    ['Offside Trap', ['No', 'Yes']],
    ['Time Wasting', ['No', 'Yes']]
  ];
  var ATT_GROUPS = [
    ['Passing Style', ['Short', 'Mixed', 'Direct', 'Long']],
    ['Passing Focus', ['Left', 'Centre', 'Right', 'Both Flanks', 'Mixed']],
    ['Goalkeeper Distribution', ['Short', 'Mixed', 'Long']]
  ];
  var VI = {
    'Team Mentality': 'Tâm lý (Mentality)', 'Width': 'Độ rộng (Width)', 'Passing Tempo': 'Nhịp chuyền (Passing Tempo)',
    'Creative Freedom': 'Tự do sáng tạo (Creative Freedom)', 'Defensive Line': 'Hàng thủ (Defensive Line)',
    'Closing Down': 'Áp sát (Closing Down)', 'Tackling': 'Vào bóng (Tackling)', 'Offside Trap': 'Bẫy việt vị (Offside Trap)',
    'Time Wasting': 'Câu giờ (Time Wasting)', 'Passing Style': 'Kiểu chuyền (Passing Style)',
    'Passing Focus': 'Hướng tấn công (Passing Focus)', 'Goalkeeper Distribution': 'Thủ môn phát bóng (GK Distribution)',
    'Final Third': '1/3 sân cuối (Final Third)'
  };
  var MENTALITY = ['Contain', 'Defensive', 'Counter', 'Balanced', 'Control', 'Attacking', 'Overload'];
  var STYLES = ['Tiki-Taka', 'Vertical Tiki-Taka', 'Control Possession', 'Gegenpress', 'Wing Play', 'Clean Slate', 'Route One',
    'Fluid Counter-Attack', 'Direct Counter-Attack', 'Catenaccio', 'Low Block'];
  var STYLE_VI = {
    'Tiki-Taka': 'chuyền ngắn kiểm soát', 'Vertical Tiki-Taka': 'chuyền ngắn đánh thẳng', 'Control Possession': 'kiểm soát bóng',
    'Gegenpress': 'pressing tầm cao', 'Wing Play': 'đánh biên tạt cánh', 'Clean Slate': 'tự thiết kế', 'Route One': 'bóng dài',
    'Fluid Counter-Attack': 'phản công linh hoạt', 'Direct Counter-Attack': 'phản công trực diện', 'Catenaccio': 'phòng ngự chặt',
    'Low Block': 'lùi sâu phòng ngự'
  };

  // positions from strings like "D RC, WB R", "AM RL, ST", "DM/MC", "D/WBR"
  function posAreas(pos) {
    var out = {};
    if (!pos) return out;
    String(pos).toUpperCase().replace(/\s+/g, ' ').split(',').forEach(function (part) {
      part = part.trim();
      var m = part.match(/^([A-Z\/ ]+?)\s*([LRC]{1,3})?$/);
      if (!m) return;
      var roles = m[1].trim().split('/'), sides = (m[2] || '').split('');
      roles.forEach(function (r) {
        r = r.trim();
        var rs = r.match(/^([A-Z]+?)([LRC]{1,3})?$/);
        if (!rs) return;
        var base = rs[1], sd = rs[2] ? rs[2].split('') : sides.length ? sides : [];
        if (base === 'GK' || base === 'G') { out.GK = 1; return; }
        if (base === 'ST' || base === 'FC' || base === 'S') { out.ST = 1; return; }
        if (!sd.length) sd = ['C'];
        sd.forEach(function (s) {
          var key = { D: 'D', WB: 'WB', DM: 'DM', M: 'M', MC: 'M', AM: 'AM' }[base] || base;
          if (base === 'MC') s = 'C';
          if (key === 'DM') out.DM = 1;
          else out[key + s] = 1;
        });
      });
    });
    return out;
  }
  var AREA_VI = {
    GK: 'Thủ môn (GK)', DC: 'Trung vệ (DC)', DL: 'Hậu vệ trái (DL)', DR: 'Hậu vệ phải (DR)', WBL: 'Wing-back trái (WBL)',
    WBR: 'Wing-back phải (WBR)', DM: 'Tiền vệ phòng ngự (DM)', MC: 'Tiền vệ trung tâm (MC)', ML: 'Tiền vệ trái (ML)',
    MR: 'Tiền vệ phải (MR)', AMC: 'Tiền vệ tấn công (AMC)', AML: 'Cánh trái (AML)', AMR: 'Cánh phải (AMR)', ST: 'Tiền đạo (ST)'
  };

  function addLog(s, msg) {
    s.log = s.log || [];
    s.log.unshift({ t: Date.now(), m: msg });
    if (s.log.length > 40) s.log.length = 40;
  }

  // name detection helpers
  function popupName(doc, anchorPhrase) {
    var a = doc.find(anchorPhrase);
    if (!a) return null;
    var cand = doc.above(a, 0.1, 0.15).filter(function (l) { return /^[A-Z][A-Za-zÀ-ÿ'\-]+( [A-Z][A-Za-zÀ-ÿ'\-]+)+$/.test(l.t.trim()); });
    return cand.length ? cand[0].t.trim() : null;
  }
  function headerPlayerName(doc) {
    // "12. Name" (with squad number)
    var l = doc.lines.filter(function (l) { return l.b[1] < 0.06 && /\d+\.\s*[A-Z]/.test(l.t); })[0];
    if (l) { var m = l.t.match(/\d+\.\s*(.+)$/); if (m) return m[1].trim(); }
    // no number: the name is the line just above the "Player Profile" subtitle (arrow icons may be read as junk)
    var sub = doc.lines.filter(function (l) { return l.cy < 0.15 && /player profile|profile$/i.test(l.t.trim()); })[0];
    var card = doc.lines.filter(function (l) { return l.cx < 0.3 && l.cy > 0.2 && l.cy < 0.45 && /^[A-ZÀ-Þ][A-ZÀ-Þ'\- ]{2,}$/.test(l.t.trim()); })[0];
    var surname = card ? card.t.trim() : null;
    if (sub) {
      var up = doc.lines.filter(function (x) { return x !== sub && x.cy < sub.cy - 0.01 && x.b[1] < 0.08 && x.b[2] > sub.b[0] && x.b[0] < sub.b[2] + 0.05 && /[A-Za-zÀ-ÿ]{2,}/.test(x.t); })
        .sort(function (a, b) { return b.cy - a.cy; })[0];
      if (up) {
        var t = up.t.replace(/^[^A-Za-zÀ-ÿ]+/, '').replace(/[^A-Za-zÀ-ÿ'.\- ]/g, '').replace(/\s+/g, ' ').trim();
        var w = t.split(' ');
        if (w.length >= 3 && /^[A-Za-z]$/.test(w[0])) { w.shift(); t = w.join(' '); }   // "A Will Hughes": arrow read as a letter
        if (surname) {
          var i = norm(t).lastIndexOf(norm(surname).split(' ')[0]);
          if (i >= 0) return t;
        } else if (/[A-Za-zÀ-ÿ]{3,}/.test(t)) return t;
      }
    }
    return surname ? FM.titleCase(surname) : null;
  }
  function nameRows(doc, region) {
    // "Lastname, I" names
    return doc.lines.filter(function (l) { return (!region || FM.inRegion(l, region)) && /[A-Z][A-Za-zÀ-ÿ'\-]+,\s?[A-Z]\b/.test(l.t); })
      .map(function (l) {
        var m = l.t.match(/([A-Z][A-Za-zÀ-ÿ'\-]+(?: [A-Z][A-Za-zÀ-ÿ'\-]+)?,\s?[A-Z])\b/);
        return { name: m[1], line: l };
      });
  }

  // ================================================================ SCREENS
  var S = [];
  function screen(def) { S.push(def); }

  // ---------------------------------------------------------------- role description popup
  screen({
    id: 'role', vi: 'Chọn vai trò (Role)',
    detect: function (d) { return d.has('primary attributes for this role'); },
    run: function (d, ctx) {
      var s = FM.load();
      var first = d.lines.filter(function (l) { return l.t.length >= 40 && !/tap (the )?tactical role/i.test(l.t); }).sort(function (a, b) { return a.b[1] - b.b[1]; })[0];
      var txt = d.lines.filter(function (l) { return first && l.b[1] >= first.b[1] - 0.005 && l.b[0] < 0.5; })
        .sort(function (a, b) { return a.b[1] - b.b[1]; }).map(function (l) { return l.t; }).join(' ');
      var m = txt.match(/primary attributes for this role are ([^.]+)\./i);
      var attrs = [];
      if (m) m[1].replace(/\band\b/g, ',').split(',').forEach(function (p) { var k = FM.attrKey(p.trim()); if (k) attrs.push(k); });
      // which role is described: earliest role name mentioned in the description
      var desc = norm(txt), best = null, bestPos = 1e9;
      FM.roleList().forEach(function (r) {
        var p = desc.replace(/-/g, ' ').indexOf(norm(r.name).replace(/-/g, ' '));
        if (p >= 0 && (p < bestPos || (p === bestPos && r.name.length > best.name.length))) { best = r; bestPos = p; }
      });
      var learned = false;
      // only learn when the description clearly names the role and mostly agrees with the built-in table
      var overlap = best ? attrs.filter(function (k) { return best.attrs.indexOf(k) >= 0; }).length : 0;
      if (best && attrs.length >= 3 && Math.abs(attrs.length - best.attrs.length) <= 1 && overlap >= Math.min(attrs.length, best.attrs.length) - 1 && bestPos < 120) {
        var cur = best.attrs.join(',');
        if (cur !== attrs.join(',')) { FM.setRoleOverride(best.name, attrs); learned = true; }
      }
      // options listed in the popup (role names)
      var opts = [];
      FM.roleList().forEach(function (r) {
        var hit = d.lines.filter(function (l) { return l.b[1] < 0.5 && norm(l.t).replace(/[^a-z ]/g, '').trim().replace(/-/g, ' ') === norm(r.name).replace(/-/g, ' '); })[0]
          || d.lines.filter(function (l) { return l.b[1] < 0.5 && norm(l.t).replace(/[^a-z\- ]/g, '').trim().indexOf(norm(r.name)) === 0; })[0];
        if (hit) opts.push({ role: r, line: hit, rec: /[*★]/.test(hit.t) });
      });
      var name = popupName(d, 'Top tactical role') || popupName(d, 'tactical role to use in training');
      var p = name ? FM.player(name, false) : null;
      var cards = [];
      if (best) {
        cards.push(card('Vai trò đang xem: ' + FM.roleLabel(best), 'info', [
          'Chỉ số chính: ' + (attrs.length ? attrs : best.attrs).map(function (k) { return FM.ATTR_VI[k]; }).join(', '),
          learned ? '📘 Đã cập nhật bảng vai trò theo mô tả trong game.' : null,
          best.marking ? 'Vai trò này có tuỳ chọn kèm người: Zonal (khu vực) / Player (kèm người).' : null
        ]));
      }
      if (name) {
        if (p && p.attrs && Object.keys(p.attrs).length >= 10) {
          var list = (opts.length ? opts.map(function (o) { return o.role; }) : FM.bestRoles(p.attrs).slice(0, 6).map(function (x) { return x.role; }))
            .map(function (r) { return { r: r, sc: FM.roleScore(p.attrs, r) }; })
            .filter(function (x) { return x.sc != null; })
            .sort(function (a, b) { return b.sc - a.sc; });
          var top = list[0];
          cards.push(card('Điểm vai trò của ' + p.name, 'good', list.map(function (x, i) {
            var o = opts.filter(function (o) { return o.role === x.r; })[0];
            return (i === 0 ? '✅ ' : '• ') + FM.roleLabel(x.r) + ': ' + b(x.sc.toFixed(1)) + (o && o.rec ? ' <span class="muted">(★ game gợi ý)</span>' : '');
          }).concat([top ? 'Hợp nhất theo chỉ số: ' + b(top.r.name) + '. ★ của game chỉ là vai trò sở trường cá nhân, hãy chọn theo hệ thống và đối thủ.' : null])));
          if (s.clubSlots) s.clubSlots[norm(name)] = opts.map(function (o) { return o.role.name; });
        } else {
          cards.push(card('Chưa có chỉ số của ' + name, 'warn', ['Mở hồ sơ cầu thủ (Player Profile) của ' + esc(name) + ' và bấm 📷 để app tính điểm từng vai trò.']));
        }
      }
      FM.save();
      return { title: 'Vai trò' + (name ? ' — ' + name : ''), cards: cards };
    }
  });

  // ---------------------------------------------------------------- training focus attribute popup
  screen({
    id: 'trainattr', vi: 'Chọn chỉ số tập',
    detect: function (d) { return d.has('select training focus attribute') || (d.hasAll('technical', 'mental', 'physical') && Object.keys(FM.parseAttributes(d)).length >= 10); },
    run: function (d, ctx) {
      var name = headerPlayerName(d);
      var attrs = FM.parseAttributes(d);
      var p = name ? FM.player(name, true) : null;
      if (p) { Object.assign(p.attrs, attrs); FM.markOurs(p); p.seen = Date.now(); }
      FM.save();
      var cards = [];
      if (p) cards = cards.concat(trainingAdvice(p));
      cards.unshift(card('Đã đọc ' + Object.keys(attrs).length + ' chỉ số' + (name ? ' của ' + name : ''), 'info', []));
      return { title: 'Chỉ số tập luyện', cards: cards };
    }
  });

  function currentRole(p) {
    return FM.roleByName(p.role) || (p.trainRole && FM.roleByName(p.trainRole)) || (FM.bestRoles(p.attrs)[0] || {}).role;
  }
  function trainingAdvice(p) {
    var s = FM.load();
    var role = currentRole(p);
    var items = [];
    if (role && p.attrs) {
      var wk = FM.weakestAttr(p.attrs, role);
      if (wk) items.push('Chỉ số ưu tiên (Focus Attribute): ' + b(FM.ATTR_VI[wk]) + ' = ' + p.attrs[wk] + ' — thấp nhất trong các chỉ số chính của vai trò ' + esc(role.name) + '.');
    }
    var inten = 'Normal', why = 'bình thường';
    var med = s.medical || {};
    var risk = med.risk && med.risk[p.key];
    var inj = med.injuries && med.injuries[p.key];
    if (inj) { inten = 'Light'; why = 'đang chấn thương (' + esc(inj.ret || inj.injury || '') + ')'; }
    else if (risk && /at risk/i.test(risk.a || '')) { inten = 'Light'; why = 'Medical Centre báo "At risk" (' + esc(risk.t || '') + ')'; }
    else if (p.peaked || (p.age && p.age >= 31)) { inten = 'Normal'; why = p.peaked ? 'đã hết khả năng phát triển (Peaked) nên tập nặng không có lợi' : 'đã ' + p.age + ' tuổi'; }
    else if (p.pa != null && p.ca != null && p.pa > p.ca && (!p.age || p.age <= 23)) { inten = 'Intensive'; why = 'còn tiềm năng (' + p.ca + '★ → ' + p.pa + '★)' + (p.age ? ', ' + p.age + ' tuổi' : ''); }
    else if (p.age && p.age <= 21) { inten = 'Intensive'; why = 'cầu thủ trẻ ' + p.age + ' tuổi, cần tập nặng để phát triển (theo dõi rủi ro chấn thương)'; }
    items.push('Cường độ (Intensity): ' + b(inten) + ' — ' + why + '.');
    if (role) items.push('Vai trò tập (Focus Role): ' + b(role.name) + ' — nên tập đúng vai trò cầu thủ đá trong sơ đồ của bạn, không nhất thiết là ★ của game.');
    return [card('Gợi ý tập luyện cho ' + p.name, 'good', items)];
  }

  // ---------------------------------------------------------------- training report
  screen({
    id: 'training', vi: 'Báo cáo tập luyện',
    detect: function (d) { return d.has('training report') || d.hasAll('focus role', 'focus attribute'); },
    run: function (d, ctx) {
      var name = headerPlayerName(d);
      var p = name ? FM.player(name, true) : null;
      var role = null, inten = null, attrName = null;
      var fr = d.findWords('Focus Role')[0], it = d.findWords('Intensity')[0], fa = d.findWords('Focus Attribute')[0];
      function under(w, dy) { if (!w) return null; var l = d.below(w, dy || 0.22, 0.08).filter(function (l) { return /[a-z]{3}/i.test(l.t); }); return l.length ? l[l.length - 1].t : null; }
      if (fr) { var t = under(fr); if (t) role = FM.roleByName(t.replace(/[^A-Za-z\- ]/g, '').trim()); }
      if (it) { var t2 = under(it); if (t2) { var mm = t2.match(/Intensive|Normal|Light/i); inten = mm ? FM.cap(mm[0].toLowerCase()) : null; } }
      if (fa) { var t3 = under(fa); if (t3) attrName = FM.attrKey(t3.replace(/[^A-Za-z ]/g, '').trim()); }
      var peaked = d.has('peaked') || d.has('unlikely to improve');
      var pos = [], neg = [];
      var posH = d.findWords('Positives')[0], negH = d.findWords('Negatives')[0];
      if (posH) d.below(posH, 0.3, 0.05).forEach(function (l) { if (l.cx < 0.5) pos.push(l.t.replace(/^[^A-Za-z]+/, '')); });
      if (negH) d.below(negH, 0.3, 0.2).forEach(function (l) { if (l.cx > 0.5) neg.push(l.t.replace(/^[^A-Za-z]+/, '')); });
      if (p) {
        FM.markOurs(p);
        if (role) p.trainRole = role.name;
        p.peaked = peaked || p.peaked;
        p.seen = Date.now();
      }
      FM.save();
      var cards = [];
      var now = [];
      if (role) now.push('Vai trò tập: ' + esc(role.name));
      if (inten) now.push('Cường độ: ' + esc(inten));
      if (attrName) now.push('Chỉ số đang tập: ' + FM.ATTR_VI[attrName]);
      if (peaked) now.push('⚠️ Báo cáo ghi ' + b('Peaked / Unlikely to improve') + ': cầu thủ đã hết khả năng phát triển.');
      cards.push(card('Đang cài đặt', 'info', now.concat(neg.length ? ['Điểm yếu: ' + esc(neg.join('; '))] : [])));
      if (p && Object.keys(p.attrs || {}).length >= 10) cards = cards.concat(trainingAdvice(p));
      else if (p) cards.push(card('Cần chỉ số để gợi ý chính xác', 'warn', ['Bấm vào ô Focus Attribute (bảng chọn chỉ số) rồi bấm 📷 — app sẽ đọc toàn bộ chỉ số và chọn chỉ số nên tập.']));
      return { title: 'Tập luyện' + (name ? ' — ' + name : ''), cards: cards };
    }
  });

  screen({
    id: 'intensity', vi: 'Chọn cường độ tập',
    detect: function (d) { return d.has('tap the intensity level'); },
    run: function (d) {
      var name = d.lines.filter(function (l) { return l.b[1] < 0.15 && /^[A-Z][a-z]+ [A-Z]/.test(l.t); })[0];
      var p = name ? FM.player(name.t, false) : null;
      var cards = [card('3 mức cường độ', 'info', [
        b('Intensive') + ': tiến bộ nhanh nhất nhưng dễ chấn thương và mệt — chỉ cho cầu thủ trẻ còn tiềm năng, ít rủi ro.',
        b('Normal') + ': mặc định, an toàn.',
        b('Light') + ': cho người "At risk", vừa khỏi chấn thương, hoặc khi lịch thi đấu dày.'
      ])];
      if (p) cards = trainingAdvice(p).concat(cards);
      return { title: 'Cường độ tập', cards: cards };
    }
  });

  // ---------------------------------------------------------------- coach report
  screen({
    id: 'coach', vi: 'Báo cáo HLV (Coach Report)',
    detect: function (d) { return d.has('coach report') || (d.has('report from') && d.has('current ability') && !d.has('estimated cost')); },
    run: function (d, ctx) {
      var name = headerPlayerName(d);
      var p = name ? FM.player(name, true) : null;
      var ca = starsBelow(d, ctx, 'Current Ability'), pa = starsBelow(d, ctx, 'Potential Ability');
      var txt = d.lines.map(function (l) { return l.t; }).join(' ');
      var wage = (txt.match(/on a (€[\d.,]+[KM]?)\s*\(p\/w\)/i) || [])[1];
      var until = (txt.match(/until (\d{1,2}\/\d{1,2}\/\d{4})/) || [])[1];
      var value = (txt.match(/valued at (€[\d.,]+[KM]?)/i) || [])[1];
      var cmp = d.lines.filter(function (l) { return /better than|worse than|strongest|weaker than|best /i.test(l.t); })[0];
      var banner = d.lines.filter(function (l) { return /out of his depth|dependable|key member|potential to|not good enough|good enough|leading|important|squad player|backup|rotation|first team/i.test(l.t) && l.b[1] > 0.6; })[0];
      var negH = d.findWords('Negatives')[0], posH = d.findWords('Positives')[0];
      var pos = [], neg = [];
      d.lines.forEach(function (l) {
        if (posH && l.b[1] > posH.b[3] && l.b[1] < posH.b[3] + 0.25) { if (l.cx < 0.5) pos.push(l.t.replace(/^[^A-Za-z]+/, '')); else neg.push(l.t.replace(/^[^A-Za-z]+/, '')); }
      });
      if (p) {
        FM.markOurs(p);
        if (ca != null) p.ca = ca;
        if (pa != null) p.pa = pa;
        if (wage) p.wage = money(wage);
        if (value) p.value = money(value);
        if (until) p.contract = until;
        if (banner) p.coachVerdict = banner.t;
        p.seen = Date.now();
      }
      FM.save();
      var items = [
        'Khả năng hiện tại (Current Ability): ' + b(starTxt(ca)) + ' · Tiềm năng (Potential): ' + b(starTxt(pa)),
        (pa != null && ca != null) ? (pa > ca ? '📈 Còn phát triển được ' + (pa - ca) + '★ — nên cho tập Intensive và ra sân đều.' : '⏸ Đã đạt đỉnh — không nên chi nhiều để giữ dài hạn.') : null,
        wage ? 'Lương ' + esc(wage) + '/tuần, hợp đồng đến ' + esc(until || '?') + ', giá trị ' + esc(value || '?') : null,
        cmp ? 'So sánh: ' + esc(cmp.t) : null,
        neg.length ? 'Điểm yếu: ' + esc(neg.join('; ')) : null,
        pos.length ? 'Điểm mạnh: ' + esc(pos.join('; ')) : null
      ];
      var tone = 'info', verdict = [];
      if (banner) {
        verdict.push('Kết luận của HLV: ' + b(banner.t));
        if (/out of his depth|not good enough/i.test(banner.t)) {
          tone = 'bad';
          verdict.push('➡️ Vị trí này ' + b('cần mua người tốt hơn') + '. App đã thêm vào danh sách nhu cầu chuyển nhượng.');
          if (p) p.needUpgrade = true;
        } else if (/key|leading|important/i.test(banner.t)) tone = 'good';
      }
      if (/marginally better/i.test(txt)) verdict.push('Chỉ nhỉnh hơn người dự bị một chút → độ sâu đội hình ở vị trí này yếu.');
      if (neg.some(function (n) { return /commanding presence/i.test(n); })) verdict.push('Thiếu khả năng chỉ huy → khi tìm người thay, yêu cầu Communication (Giao tiếp) ≥ 12.');
      FM.save();
      return { title: 'Báo cáo HLV' + (name ? ' — ' + name : ''), cards: [card('Đánh giá', tone, items.concat(verdict))] };
    }
  });

  // ---------------------------------------------------------------- scout report
  screen({
    id: 'scout', vi: 'Báo cáo tuyển trạch (Scout Report)',
    detect: function (d) { return d.has('scout report') || d.hasAll('estimated cost', 'wage demands'); },
    run: function (d, ctx) {
      var s = FM.load();
      var name = headerPlayerName(d) || '';
      var ca = starsBelow(d, ctx, 'Current Ability'), pa = starsBelow(d, ctx, 'Potential Ability');
      var posW = d.findWords('Position')[0];
      var pos = posW ? (d.below(posW, 0.12, 0.03)[0] || {}).t : null;
      function under(label) { var w = d.findWords(label)[0]; if (!w) return null; var l = d.below(w, 0.1, 0.04)[0]; return l ? l.t : null; }
      var avail = under('Availability'), interest = under('Interest'), cost = under('Estimated Cost'), wd = under('Wage Demands');
      var txt = d.lines.map(function (l) { return l.t; }).join(' ');
      var wage = money((txt.match(/on a (€[\d.,]+[KM]?)\s*\(p\/w\)/i) || [])[1]);
      var until = (txt.match(/until (\d{1,2}\/\d{1,2}\/\d{4})/) || [])[1];
      var value = money((txt.match(/valued at (€[\d.,]+[KM]?)/i) || [])[1]);
      var costR = cost ? cost.split(/[-–]/).map(money).filter(function (x) { return x != null; }) : [];
      var wdR = wd ? wd.split(/[-–]/).map(money).filter(function (x) { return x != null; }) : [];
      var banner = d.lines.filter(function (l) { return l.b[1] > 0.7 && /believes|potential|dependable|not good|out of|could be|key|important/i.test(l.t); })[0];
      var neg = [], posi = [];
      var posH = d.findWords('Positives')[0];
      d.lines.forEach(function (l) { if (posH && l.b[1] > posH.b[3] && l.b[1] < posH.b[3] + 0.25) (l.cx < 0.5 ? posi : neg).push(l.t.replace(/^[^A-Za-z]+/, '')); });
      var p = name ? FM.player(name, true) : null;
      if (p) {
        p.ours = false;
        p.target = true;
        Object.assign(p, { ca: ca, pa: pa, pos: pos || p.pos, wage: wage || p.wage, value: value || p.value, contract: until || p.contract,
          scout: { avail: avail, interest: interest, cost: costR, wd: wdR, banner: banner && banner.t, pos: posi, neg: neg, at: gameDate(d) } });
        s.targets[p.key] = 1;
      }
      FM.save();
      var fin = s.finance || {};
      var items = [
        'Vị trí ' + b(pos || '?') + ' · Hiện tại ' + b(starTxt(ca)) + ' · Tiềm năng ' + b(starTxt(pa)),
        'Giá trị ' + fm$(value) + ', lương hiện tại ' + fm$(wage) + '/tuần, hợp đồng đến ' + esc(until || '?'),
        'Giá ước tính: ' + b(cost || '?') + ' · Lương đòi (scout ước): ' + esc(wd || '?') + ' · Sẵn sàng về: ' + esc(interest || '?'),
        neg.length ? 'Điểm yếu: ' + esc(neg.join('; ')) : null,
        posi.length ? 'Điểm mạnh: ' + esc(posi.join('; ')) : null,
        banner ? 'Nhận định: ' + esc(banner.t) : null
      ];
      var verdict = transferVerdict(p, fin);
      return { title: 'Scout — ' + name, cards: [card('Thông tin', 'info', items), verdict] };
    }
  });

  function transferVerdict(p, fin) {
    if (!p) return card('Đánh giá', 'info', []);
    var sc = p.scout || {};
    var items = [], tone = 'good', score = 0;
    var budget = fin.transferBudget, maxWage = fin.maxWage;
    var costLo = sc.cost && sc.cost[0], costHi = sc.cost && sc.cost[1];
    if (budget && costLo) {
      if (costLo > budget) { items.push('❌ Giá ước tính thấp nhất ' + fm$(costLo) + ' vượt ngân sách ' + fm$(budget) + '.'); tone = 'bad'; score -= 3; }
      else if (costLo > budget * 0.5) { items.push('⚠️ Giá chiếm hơn nửa ngân sách chuyển nhượng (' + fm$(budget) + ').'); score -= 1; }
      else { items.push('✅ Giá nằm trong ngân sách (' + fm$(budget) + ').'); score += 1; }
    }
    if (sc.wd && sc.wd[0] && maxWage && sc.wd[0] > maxWage) {
      items.push('⚠️ Scout ước lương đòi ' + fm$(sc.wd[0]) + ' > trần lương ' + fm$(maxWage) + '. Con số scout thường cao hơn thực tế — kiểm tra khi đàm phán lương.');
    }
    if (p.ca != null && p.pa != null) {
      if (p.pa > p.ca) { items.push('📈 Còn phát triển (' + p.ca + '★ → ' + p.pa + '★).'); score += 1; }
      else items.push('⏸ Đã gần đỉnh (' + p.ca + '★).');
      if (p.ca <= 2.5 && costLo && costLo > 15e6) { items.push('💸 ' + p.ca + '★ mà giá trên ' + fm$(costLo) + ' là đắt.'); score -= 1; }
    }
    if (/none|not interested/i.test(sc.interest || '')) { items.push('Cầu thủ chưa muốn về — đàm phán lương sẽ khó.'); score -= 1; }
    if (/unknown/i.test(sc.avail || '')) items.push('Availability "Unknown": dùng ' + b('Enquiry') + ' (Offer Type) để hỏi giá trước khi trả.');
    if (/dependable|key|important|could be/i.test(sc.banner || '')) score += 1;
    var verdict = score >= 2 ? '👍 Đáng theo đuổi' : score >= 0 ? '🤔 Cân nhắc, so với các lựa chọn khác' : '👎 Không nên';
    if (tone !== 'bad') tone = score >= 1 ? 'good' : score >= 0 ? 'warn' : 'bad';
    items.push('Các bước: ' + b('Enquiry') + ' hỏi giá → trả khoảng 45–50% giá trị để dò → tăng lên gần giá đội bán nói → đàm phán lương.');
    return card('Kết luận: ' + verdict, tone, items);
  }

  // ---------------------------------------------------------------- transfer offer
  screen({
    id: 'transfer', vi: 'Trả giá chuyển nhượng',
    detect: function (d) { return d.has('transfer fee') && (d.has('offer type') || d.has('sell on')); },
    run: function (d, ctx) {
      var s = FM.load();
      var nameL = d.lines.filter(function (l) { return l.b[0] < 0.2 && l.b[1] > 0.2 && l.b[1] < 0.3 && /^[A-Z][A-Z'\- ]{2,}$/.test(l.t.trim()); })[0];
      var p = nameL ? FM.player(nameL.t, false) : null;
      var feeW = d.findWords('Transfer Fee')[0];
      var feeL = feeW ? d.below(feeW, 0.1, 0.03).filter(function (l) { return /€/.test(l.t); })[0] : null;
      var fee = feeL ? money(feeL.t) : null;
      var txt = d.lines.map(function (l) { return l.t; }).join(' ');
      var budget = money((txt.match(/TRANSFER BUDGET\s*(€[\d.,]+[KM]?)/i) || [])[1]);
      var maxWage = money((txt.match(/MAXIMUM WAGE\s*€?\W*([\d.,]+[KM]?)/i) || [])[1]);
      var ask = money((txt.match(/region of (€[\d.,]+[KM]?)/i) || [])[1]);
      var offered = money((txt.match(/offer of (€[\d.,]+[KM]?)/i) || [])[1]);
      var value = (function () { var v = d.findWords('VALUE')[0]; if (!v) return null; var l = d.below(v, 0.08, 0.02)[0]; return l ? money(l.t) : null; })();
      var refuse = /don't want to sell|not for sale|unwilling/i.test(txt);
      var accepted = /accept/i.test(txt) && !/not accept/i.test(txt);
      if (budget) s.finance.transferBudget = budget;
      if (maxWage) s.finance.maxWage = maxWage;
      if (p) { p.neg = p.neg || {}; if (ask) p.neg.ask = ask; if (offered) p.neg.offered = offered; }
      FM.save();
      var items = [];
      var v = value || (p && p.value);
      if (ask) {
        items.push('Đội bán đòi khoảng ' + b(fm$(ask)) + (offered ? ' (bạn đã trả ' + fm$(offered) + ')' : '') + '.');
        var sc = p && p.scout;
        if (sc && sc.cost && sc.cost[0]) items.push(ask < sc.cost[0] ? '✅ Thấp hơn khoảng giá scout ước (' + fm$(sc.cost[0]) + '–' + fm$(sc.cost[1]) + ') → giá tốt.' : '⚠️ Cao hơn/bằng giá scout ước (' + fm$(sc.cost[0]) + '–' + fm$(sc.cost[1]) + ').');
        if (budget) items.push(ask <= budget ? 'Ngân sách còn ' + fm$(budget) + ' → đủ.' : '❌ Vượt ngân sách ' + fm$(budget) + '.');
        items.push('Giảm tiền mặt phải trả: tăng ' + b('Sell-on %') + ' (10–20%), thêm ' + b('Exchange Player') + ' (người dư thừa), hoặc chọn Transfer Date cuối mùa nếu không gấp.');
        items.push('Đừng trả giá thấp thêm lần nữa: tăng thẳng lên gần ' + fm$(ask) + ' để đội bán không bỏ đàm phán.');
      } else if (accepted) {
        items.push('✅ Đội bán đã đồng ý. Bước tiếp: đàm phán lương với cầu thủ.');
      } else {
        if (v) items.push('Giá trị cầu thủ ' + fm$(v) + '. Trả lần đầu khoảng ' + b(fm$(v * 0.47)) + ' (45–50%) để đội bán nói ra giá họ muốn — hoặc dùng ' + b('Enquiry') + ' trong Offer Type để hỏi giá không cần trả.');
        if (/isn't near the end of his contract|unlikely to be sold cheaply/i.test(txt)) items.push('Trợ lý: hợp đồng còn dài nên khó mua rẻ.');
      }
      if (refuse) items.push('Đội bán "không muốn bán" nhưng vẫn nêu giá — trả đúng mức họ nêu thì thường thành công.');
      var cards = [card('Chiến lược trả giá', 'info', items)];
      cards.push(card('Màu ô', 'info', ['Ô viền ' + b('xanh') + ': đội bán chấp nhận · viền ' + b('đỏ') + ': điểm còn vướng (thường là phí chuyển nhượng).', 'Offer Type: Transfer (mua đứt) · Loan (mượn) · Enquiry (hỏi giá).']));
      return { title: 'Trả giá' + (p ? ' — ' + p.name : ''), cards: cards };
    }
  });

  // ---------------------------------------------------------------- contract offer
  screen({
    id: 'contract', vi: 'Đàm phán lương',
    detect: function (d) { return d.has('signing on fee') || d.has('min. fee release') || d.has('relegation release'); },
    run: function (d, ctx) {
      var s = FM.load();
      var nameL = d.lines.filter(function (l) { return l.b[0] < 0.2 && l.b[1] > 0.2 && l.b[1] < 0.3 && /^[A-Z][A-Z'\- ]{2,}$/.test(l.t.trim()); })[0];
      var p = nameL ? FM.player(nameL.t, false) : null;
      var wW = d.findWords('WAGE').filter(function (w) { return w.b[0] > 0.3 && w.b[1] < 0.2; })[0];
      var wageL = wW ? d.below(wW, 0.1, 0.03).filter(function (l) { return /\d/.test(l.t); })[0] : null;
      var wage = wageL ? money(wageL.t) : null;
      var red = false;
      if (wageL) { var sm = sample(ctx, [wageL.b]); if (sm && sm[0][6] > 40) red = true; }
      var txt = d.lines.map(function (l) { return l.t; }).join(' ');
      var maxWage = money((txt.match(/MAXIMUM WAGE\s*[^\d]*([\d.,]+[KM]?)/i) || [])[1]);
      var sof = (function () { var w = d.findWords('Signing On Fee')[0]; if (!w) return null; var l = d.below(w, 0.1, 0.03).filter(function (l) { return /€/.test(l.t); })[0]; return l ? money(l.t) : null; })();
      var len = (txt.match(/(\d)\s*years?/i) || [])[1];
      var status = (function () { var w = d.findWords('Squad Status').filter(function (w) { return w.b[0] > 0.2; })[0]; if (!w) return null; var l = d.below(w, 0.1, 0.03)[0]; return l ? l.t.replace(/[^A-Za-z ]/g, '').trim() : null; })();
      var msg = d.lines.filter(function (l) { return l.b[1] > 0.44 && l.b[1] < 0.6 && l.b[0] > 0.2 && l.t.length > 25; }).map(function (l) { return l.t; }).join(' ');
      if (maxWage) s.finance.maxWage = maxWage;
      FM.save();
      var items = [];
      if (wage) items.push('Lương trong ô: ' + b(fm$(wage)) + '/tuần' + (red ? ' (chữ đỏ = cầu thủ đang đòi, vượt mức bạn được trả)' : '') + (maxWage ? ' · Trần lương mỗi cầu thủ: ' + b(fm$(maxWage)) : ''));
      if (wage && maxWage) {
        var ratio = wage / maxWage;
        if (ratio <= 1) items.push('✅ Trong trần lương → trả thấp hơn đòi một chút rồi chốt.');
        else if (ratio <= 1.3) items.push('⚠️ Vượt trần ' + Math.round((ratio - 1) * 100) + '% → đặt lương = trần (' + fm$(maxWage) + '), bù bằng ' + b('Signing On Fee') + ' (tiền lót tay, lấy từ quỹ chuyển nhượng), thêm ' + b('Relegation Release') + ' và ' + b('Min. Fee Release') + '.');
        else {
          items.push('❌ Vượt trần ' + Math.round((ratio - 1) * 100) + '% → khả năng thất bại cao. Thử một lần với đề nghị tối đa; nếu bị từ chối, chuyển sang người kế tiếp (phí chuyển nhượng chưa bị trừ).');
          var fin = s.finance || {};
          var extraWeek = wage - maxWage;
          items.push('Hoặc nâng trần lương: Club Finances → Adjust Budgets, kéo về phía Wage Budget tới khi Maximum Wage ≥ ' + fm$(wage) + '. Mỗi €1K lương/tuần tốn khoảng €52K tiền chuyển nhượng.' +
            (fin.transferBudget ? ' Hiện còn ' + fm$(fin.transferBudget) + '.' : ''));
        }
      }
      if (len && p && p.age && p.age >= 29 && +len >= 3) items.push('Cầu thủ ' + p.age + ' tuổi: rút hợp đồng xuống 2 năm để đỡ gánh lương về sau.');
      else if (len && p && p.peaked && +len >= 3) items.push('Đã đạt đỉnh: hợp đồng 2–3 năm là đủ.');
      if (status) items.push('Squad Status: ' + esc(status) + ' — hạ xuống thì cầu thủ càng khó đồng ý; nâng lên thì lương đòi cao hơn và phải cho đá chính.');
      if (msg) items.push('Cầu thủ nói: “' + esc(msg) + '”' + (/lucrative/i.test(msg) ? ' → cần đề nghị rất hấp dẫn.' : ''));
      items.push('Theo dõi thanh ' + b('Mood') + ': tụt sau mỗi lần Suggest Terms thì dừng sớm.');
      return { title: 'Đàm phán lương' + (p ? ' — ' + p.name : ''), cards: [card('Chiến lược', red ? 'warn' : 'info', items)] };
    }
  });

  // ---------------------------------------------------------------- part exchange
  screen({
    id: 'exchange', vi: 'Chọn cầu thủ trao đổi',
    detect: function (d) { return d.has('part-exchange') || d.has('suitable for exchange'); },
    run: function (d) {
      var s = FM.load();
      var items = [];
      var lead = (s.team && s.team.hierarchy) || {};
      d.lines.forEach(function (l) {
        var m = l.t.match(/^([A-Z]\.\s?[A-Z][A-Za-z'\-]+)/);
        if (!m || l.b[0] > 0.3) return;
        var p = FM.player(m[1], false);
        var row = d.rightOf(l, 0.9).map(function (w) { return w.t; }).join(' ');
        var val = money((row.match(/€[\d.,]+[KM]?/) || [])[0]);
        var avr = (row.match(/\b\d\.\d{2}\b/) || [])[0];
        var k = FM.pkey(m[1]);
        var isLeader = (lead.leaders || []).indexOf(k) >= 0, isInfl = (lead.influencers || []).indexOf(k) >= 0;
        var v;
        if (isLeader) v = '❌ Thủ lĩnh đội — đổi đi sẽ ảnh hưởng tinh thần cả đội';
        else if (isInfl) v = '⚠️ Người có ảnh hưởng trong phòng thay đồ';
        else if (avr && +avr >= 6.9) v = '❌ Đang đá tốt (' + avr + ')';
        else if (p && p.areas && Object.keys(p.areas).length && onlyCover(p)) v = '⚠️ Là người duy nhất đá được vị trí này — chỉ đổi khi đã có người thay';
        else v = '✅ Có thể đổi (giảm tiền mặt và quỹ lương)';
        items.push(b(m[1]) + (val ? ' (' + fm$(val) + ')' : '') + ': ' + v);
      });
      return { title: 'Trao đổi cầu thủ', cards: [card('Ai nên đưa vào trao đổi', 'info', items.length ? items : ['Không đọc được danh sách.'])] };
    }
  });
  function onlyCover(p) {
    var mine = FM.ourPlayers().filter(function (q) { return q.key !== p.key && !q.loanOut; });
    return Object.keys(p.areas).some(function (a) { return a !== 'GK' && !mine.some(function (q) { return q.areas && q.areas[a]; }); });
  }

  // ---------------------------------------------------------------- talk to player
  var TALK_TOPICS = ['Wants To Leave', 'Wants New Contract', 'Wants First Team Football', 'Red Card', 'Relationships', 'Last Match', 'Current Form', 'Training Level'];
  screen({
    id: 'talk', vi: 'Nói chuyện với cầu thủ',
    detect: function (d) { return d.has('talking to') || d.has('tap to talk to') || (d.has('assistant feedback') && d.has('praise')); },
    run: function (d, ctx) {
      var head = d.find('Talking to');
      var name = head ? head.t.replace(/^.*Talking to\s*/i, '').replace(/[^A-Za-zÀ-ÿ'\-. ]+$/, '').trim() : null;
      if (!name) { var tt = d.find('tap to talk to'); if (tt) { var mm = tt.t.match(/talk to (.+?) about/i); if (mm) name = mm[1].trim(); } }
      var topic = head && /\//.test(head.t) ? head.t.split('/')[0].trim() : '';
      var p = name ? FM.player(name, true) : null;
      var personality = d.valueRight('Personality', 0.3), morale = d.valueRight('Morale', 0.3), hier = d.valueRight('Hierarchy', 0.3);
      var form = d.valueRight('Form', 0.3), status = d.valueRight('Squad Status', 0.3);
      if (p) { FM.markOurs(p); if (personality) p.personality = personality; if (morale) p.morale = morale; if (hier) p.hierarchy = hier; if (form) p.form = form; if (status) p.status = status; }
      var about = d.find('tap to talk to'); var cm = about && about.t.match(/about (.+)$/i);
      if (cm && !/him|his|the |recent|efforts|form|training|wanting/i.test(cm[1])) setClub(cm[1]);
      FM.save();
      var fbL = d.lines.filter(function (l) { return /believes|feels|thinks|suggests|unsure|expects|confident|likely|will react|would react/i.test(l.t) && !/^tap to/i.test(l.t); });
      var fb = fbL.map(function (l) { return l.t; }).join(' ');
      var tough = /ambitious|determined|professional|resolute|model|driven|perfectionist|leader/i.test(personality || '');
      var moraleOk = /good|very good|superb/i.test(morale || '');
      var important = /key player|important|regular starter|star/i.test(status || '') || /leader|influential/i.test(hier || '');
      var items = [], tone = 'info', t = norm(topic);
      var opts = d.lines.filter(function (l) { return l.b[0] < 0.7 && l.b[1] > 0.2 && l.b[1] < 0.6 && l.t.length > 12 && !/^tap to|assistant feedback/i.test(l.t); }).map(function (l) { return l.t.trim(); });
      function opt(re) { return opts.filter(function (o) { return re.test(o); })[0]; }
      var who = esc(p ? p.name : name || '');
      var profile = [status ? 'vai trò ' + esc(status) : null, hier ? esc(hier) + ' trong đội' : null, personality ? 'tính cách ' + esc(personality) : null].filter(Boolean).join(', ');
      if (/wants to leave/.test(t)) {
        tone = 'warn';
        var cover = p && p.areas ? Object.keys(p.areas).filter(function (a) { return a !== 'GK'; }) : [];
        var stay = opt(/persuade/i), coerce = opt(/coerce/i), anyOffer = opt(/any offer|above his valuation/i), endSeason = opt(/end of the season/i);
        if (important) {
          items.push('✅ ' + b(stay || 'Persuade him to stay') + ' — ' + who + ' là trụ cột (' + profile + '). Thuyết phục là cách an toàn nhất để giữ người.');
          items.push('Nếu thuyết phục thất bại và cậu ấy vẫn đòi đi: chọn ' + b(endSeason || 'He will be sold at the end of the season') + ' để giữ đến hết mùa, kịp tìm người thay.');
        } else {
          items.push('✅ ' + b(anyOffer || 'You will accept any offer above his valuation') + ' — không phải trụ cột (' + (profile || '?') + '), bán đúng giá còn có tiền mua người thay và cầu thủ vui vẻ.');
          items.push('Còn cần cho mùa này → ' + b(endSeason || 'He will be sold at the end of the season') + '.');
        }
        items.push('❌ Tránh ' + b(coerce || 'Coerce him into staying') + ': ép ở lại làm tinh thần tụt mạnh' + (/influential|leader/i.test(hier || '') ? ', và vì là người có ảnh hưởng nên cả phòng thay đồ bị kéo theo' : '') + (/ambitious/i.test(personality || '') ? '; người Ambitious thường phản ứng rất xấu' : '') + '.');
        items.push('Đã hứa bán thì phải giữ lời (chấp nhận đề nghị đủ giá), nếu không cả đội mất niềm tin.');
        if (/unsure/i.test(fb)) items.push('Trợ lý chưa đoán được phản ứng → chọn phương án nhẹ nhàng (Persuade), đừng thử Coerce.');
        var posTxt = cover.join('/') || (p && p.pos) || (d.lines.filter(function (l) { return l.cx > 0.7 && /back|keeper|midfielder|winger|forward|striker/i.test(l.t); })[0] || {}).t || '';
        if (important) items.push('Phòng trường hợp mất người: chuẩn bị sẵn người thay' + (posTxt ? ' ở vị trí ' + esc(posTxt) : '') + ' (tab Chuyển nhượng).');
        if (p && important) p.wantsLeave = true;
      } else if (/new contract/.test(t)) {
        items.push(important ? '✅ Trụ cột → đồng ý đàm phán hợp đồng mới (lựa chọn kiểu "We will offer you a new contract"/"Negotiate"). Để lâu cậu ấy sẽ đòi ra đi.' : 'Không phải trụ cột → có thể từ chối nhẹ nhàng hoặc hứa xem xét cuối mùa; tránh hứa rồi không làm.');
        items.push('Khi đàm phán: dùng màn Contract Offer và bấm 📷 để app tính lương theo trần lương.');
      } else if (/first team/.test(t)) {
        items.push(important ? 'Cầu thủ quan trọng mà ít được đá → hứa cho ra sân nhiều hơn VÀ thực hiện (2–3 trận tới).' : 'Nếu không định cho đá chính: thành thật hoặc cho mượn (Loan) để cậu ấy có trận; hứa suông sẽ làm tinh thần tụt khi hết hạn.');
      } else if (/red card/.test(t)) {
        items.push(tough && moraleOk ? 'Tính cách ' + esc(personality) + ', tinh thần tốt → phê bình (Criticise) được để răn đe.' : 'Tinh thần/tính cách không chịu được chê → chỉ nhắc nhẹ hoặc bỏ qua.');
      }
      if (!items.length && fb) {
        var pos = /deserves recognition|great example|played very well|excellent|outstanding|impressed|positive/i.test(fb);
        var neg = /substandard|should be doing better|poor|disappointing|lacklustre|not good enough|below/i.test(fb);
        if (pos) { items.push('👍 ' + b('Praise (Khen)') + ' — trợ lý nhận xét tích cực.'); tone = 'good'; }
        else if (neg) {
          if (tough && moraleOk) { items.push('👎 ' + b('Criticise (Chê)') + ' được — tính cách ' + esc(personality) + ' chịu được lời chê, tinh thần đang ' + esc(morale) + '.'); tone = 'warn'; }
          else items.push('⏭ ' + b('Bỏ qua') + ' — nhận xét tiêu cực nhưng ' + (tough ? 'tinh thần chưa tốt (' + esc(morale || '?') + ')' : 'tính cách ' + esc(personality || '?') + ' dễ phản ứng xấu') + '.');
        } else items.push('⏭ Nhận xét trung lập → bỏ qua, nói chuyện vô ích có thể giảm hiệu quả.');
        items.push('Không khen trận vừa rồi rồi lại chê phong độ trong cùng một buổi — hai lời trái nhau.');
      }
      if (fb) items.push('<span class="muted">Trợ lý: ' + esc(fb) + '</span>');
      if (!items.length) {
        // topic list: bright text = available, grey = not applicable
        var avail = [];
        TALK_TOPICS.forEach(function (tp) {
          var w = d.findWords(tp)[0]; if (!w) return;
          var smp = ctx && ctx.sample ? (function () { try { return ctx.sample([[w.b[0], w.b[1], w.b[2], w.b[3]]]); } catch (e) { return null; } })() : null;
          var bright = smp && smp[0] ? (smp[0][8] > 60 || Math.max(smp[0][0], smp[0][1], smp[0][2]) > 150 && smp[0][8] > 25) : null;
          if (bright !== false) avail.push({ tp: tp, sure: bright === true });
        });
        var urgent = avail.filter(function (x) { return /leave|contract|first team/i.test(x.tp) && x.sure; });
        if (urgent.length) { tone = 'warn'; items.push('⚠️ Xử lý trước: ' + urgent.map(function (x) { return b(x.tp); }).join(', ') + ' — để lâu cầu thủ sẽ mất tinh thần hoặc đòi ra đi.'); }
        var known = avail.filter(function (x) { return x.sure; }).map(function (x) { return x.tp; });
        if (known.length) items.push('Chủ đề nói được: ' + esc(known.join(', ')) + '.');
        else items.push('Chọn chủ đề: Last Match, Current Form, Training Level. Mục xám = chưa xảy ra.');
        items.push('Chọn chủ đề rồi bấm 📷 để app chọn câu trả lời.');
        if (/poor|very poor|bad|abysmal/i.test(morale || '')) { items.push('⚠️ Tinh thần thấp → nên nói chuyện (khen nếu có cơ hội) hoặc cho ra sân.'); tone = 'warn'; }
      }
      return { title: 'Nói chuyện — ' + (name || ''), cards: [card(topic || 'Gợi ý', tone, items)] };
    }
  });

  // ---------------------------------------------------------------- debrief
  screen({
    id: 'debrief', vi: 'Họp sau trận (Debrief)',
    detect: function (d) { return d.has('choose a meeting tone') || d.has('meeting tone') || d.has('extra training tomorrow') || d.has('train light tomorrow') || d.has('keep focused on our goals'); },
    run: function (d) {
      var s = FM.load();
      var txt = d.lines.map(function (l) { return l.t; }).join(' ');
      var opts = d.lines.filter(function (l) { return l.b[1] > 0.55 && l.b[0] < 0.7 && l.t.length > 20; });
      var unlucky = /unlucky|could have turned out|deserved better|on another day/i.test(txt);
      var won = /\bwin\b|won|victory|beat\b|beating/i.test(txt) && !/beaten|lose|lost|defeat/i.test(txt);
      var lost = /lose|lost|defeat|beaten/i.test(txt);
      var med = s.medical || {};
      var atRisk = med.atRiskCount || 0;
      var lacking = Object.keys(med.risk || {}).filter(function (k) { return /sharpness|not fully match fit/i.test(med.risk[k].t || ''); }).length;
      var pick, why;
      if (atRisk >= 8) { pick = 'light'; why = atRisk + ' người đang ở mức rủi ro ở Medical Centre'; }
      else if (lost && !unlucky) { pick = lacking >= 5 ? 'extra' : 'focus'; why = lacking >= 5 ? 'nhiều người thiếu nhịp thi đấu và ít rủi ro' : 'thua nhưng cần giữ tinh thần'; }
      else { pick = 'focus'; why = unlucky ? 'đội đá tốt, thua vì xui' : won ? 'thắng, giữ tinh thần' : 'kết quả bình thường'; }
      if (atRisk >= 5 && pick === 'extra') { pick = 'focus'; why += ', nhưng có ' + atRisk + ' người rủi ro nên không tập thêm'; }
      var items = opts.map(function (l) {
        var t = l.t, k = /extra training|full fitness/i.test(t) ? 'extra' : /train light|tired/i.test(t) ? 'light' : 'focus';
        var vi = { extra: 'Tập thêm: tăng thể lực/độ sung, nhưng mệt và dễ chấn thương hơn', light: 'Tập nhẹ: hồi thể lực nhanh, giảm rủi ro chấn thương', focus: 'Giữ tập trung: giữ tinh thần ổn định, không ảnh hưởng thể lực' }[k];
        return (k === pick ? '✅ ' : '• ') + '<i>' + esc(t) + '</i><br><span class="muted">' + vi + '</span>';
      });
      items.push('Chọn: ' + b({ extra: 'tập thêm', light: 'tập nhẹ', focus: 'giữ tập trung' }[pick]) + ' — ' + why + '.');
      if (!med.updated) items.push('<span class="muted">Mẹo: mở Medical Centre và bấm 📷 để app biết ai đang rủi ro chấn thương.</span>');
      items.push('<span class="muted">Nếu trận kế tiếp cách ≤ 3 ngày, ưu tiên tập nhẹ.</span>');
      return { title: 'Họp sau trận', cards: [card('Nên chọn', 'good', items)] };
    }
  });

  // ---------------------------------------------------------------- news / result
  screen({
    id: 'result', vi: 'Kết quả trận',
    detect: function (d) { return d.has('hold debrief') || (d.has('view report') && d.has('possession')); },
    run: function (d) {
      var txt = d.lines.map(function (l) { return l.t; }).join(' ');
      var items = [];
      var conf = d.lines.filter(function (l) { return /confidence|spirited|agonising|mistake|poor|excellent/i.test(l.t); });
      conf.forEach(function (l) {
        var t = l.t;
        var m = t.match(/([A-Z][a-z]+(?: [A-Z][a-z]+)?) (?:put in|is playing|will be)/) || t.match(/that ([A-Z][a-z]+ [A-Z][a-z]+) will/);
        if (/mistake|agonising/i.test(t)) items.push('😟 ' + esc(t) + ' → theo dõi tinh thần, cân nhắc nói chuyện (khen tập luyện) trước trận sau.');
        else if (/confidence|spirited|excellent/i.test(t)) items.push('😀 ' + esc(t) + ' → nên cho đá chính trận tới.');
      });
      if (/unlucky|another day/i.test(txt)) items.push('Thua do xui → không đổi chiến thuật vì một trận như vậy.');
      items.push('Bấm ' + b('Hold Debrief') + ' rồi 📷 để app chọn tông họp sau trận.');
      return { title: 'Sau trận', cards: [card('Nhận xét', 'info', items)] };
    }
  });

  // ---------------------------------------------------------------- post-match hub
  var NEG_TIPS = [
    [/cross|wide areas|flank/i, 'Bị khai thác biên → hậu vệ cánh thủ chắc hơn (Full-Back/Defensive Full Back), Width Narrow khi phòng ngự.'],
    [/set piece|corner|free kick/i, 'Thủng lưới từ bóng chết → xem lại Set Pieces → Defence: ai Man-Mark người đánh đầu của đối thủ.'],
    [/midfield|overrun|outnumbered/i, 'Thua tuyến giữa → thêm tiền vệ phòng ngự hoặc sơ đồ 3 tiền vệ trung tâm.'],
    [/chance|finishing|wasteful|clinical|shots/i, 'Dứt điểm kém → Final Third Work Into Box thay vì sút xa; cân nhắc đổi tiền đạo.'],
    [/tired|fatigue|fitness|legs/i, 'Thể lực kém → luân phiên đội hình, giảm Closing Down, thay người sớm hơn (phút 55–60).'],
    [/possession|gave the ball|careless|passing/i, 'Mất bóng nhiều → Passing Style ngắn hơn, Tempo chậm lại, Creative Freedom Disciplined.'],
    [/exposed|counter|behind|high line|pace/i, 'Bị phản công/chọc khe → Defensive Line lùi về Balanced/Deep.'],
    [/discipline|card|foul/i, 'Phạm lỗi/thẻ nhiều → Tackling Cautious.'],
    [/aerial|header|air/i, 'Thua không chiến → hạn chế bóng dài, tạt; phòng ngự bóng bổng bằng người cao to.'],
    [/goalkeep|keeper/i, 'Thủ môn mắc lỗi → xem Coach Report vị trí thủ môn, cân nhắc thay người.']
  ];
  screen({
    id: 'postmatch', vi: 'Sau trận (Post-Match Hub)',
    detect: function (d) { return d.has('post-match hub') || (d.has('match stats') && d.has('player analysis')); },
    run: function (d, ctx) {
      var s = FM.load();
      var changed = setClub(headerClub(d));
      var sc = d.lines.filter(function (l) { return /^\d{1,2}\s*[-–]\s*\d{1,2}$/.test(l.t.trim()) && l.cx < 0.55; })[0];
      var hg = null, ag = null, home = null, away = null;
      if (sc) {
        var mm = sc.t.match(/(\d+)\s*[-–]\s*(\d+)/); hg = +mm[1]; ag = +mm[2];
        var near = d.lines.filter(function (l) { return l.b[1] > sc.b[3] && l.b[1] < sc.b[3] + 0.12 && /[A-Za-z]{3}/.test(l.t) && l.cx < 0.55; });
        home = (near.filter(function (l) { return l.cx < sc.cx; }).sort(function (a, b) { return a.b[1] - b.b[1]; })[0] || {}).t || null;
        away = (near.filter(function (l) { return l.cx > sc.cx; }).sort(function (a, b) { return a.b[1] - b.b[1]; })[0] || {}).t || null;
      }
      var we = labelIsClub(away, s.club) && !labelIsClub(home, s.club) ? false : labelIsClub(home, s.club) ? true : null;
      var posH = d.findWords('Positives')[0], negH = d.findWords('Negatives')[0];
      function listBetween(top, bottom) {
        return d.lines.filter(function (l) { return l.cx > 0.55 && l.b[1] > top && l.b[1] < bottom && /[a-z]{3}/.test(l.t) && l.t.length > 8 && !/^["“]/.test(l.t); }).map(function (l) { return l.t.replace(/^[^A-Za-z]+/, '').trim(); });
      }
      var quoteL = d.lines.filter(function (l) { return l.cx > 0.55 && /^["“]/.test(l.t.trim()); })[0];
      var pos = posH ? listBetween(posH.b[3], negH ? negH.b[1] : posH.b[3] + 0.3) : [];
      var neg = negH ? listBetween(negH.b[3], quoteL ? quoteL.b[1] - 0.01 : negH.b[3] + 0.3) : [];
      neg = neg.filter(function (n) { return !/no major concerns/i.test(n); });
      // player analysis
      var pa = d.findWords('Player Analysis')[0];
      var players = [];
      if (pa) d.lines.forEach(function (l) {
        if (l.b[1] <= pa.b[3] || l.cx > 0.55 || !/^[A-ZÀ-Ý][A-ZÀ-Ý'\- ]+,\s?[A-Z]$/.test(l.t.trim())) return;
        var lab = d.lines.filter(function (o) { return o !== l && o.b[1] >= l.b[3] - 0.005 && o.b[1] - l.b[3] < 0.04 && Math.abs(o.b[0] - l.b[0]) < 0.03; })[0];
        var n = d.leftOf(l, 0.12, function (w) { return /^\d{1,2}$/.test(w.t.trim()); })[0];
        players.push({ name: l.t.trim(), what: lab ? lab.t.trim() : '', n: n ? int(n.t) : null });
      });
      function pair(label) {
        var w = d.findWords(label)[0]; if (!w) return null;
        var L = d.leftOf(w, 0.15, function (x) { return /^\d+(\.\d)?%?$/.test(x.t.trim()); })[0], R = d.rightOf(w, 0.15, function (x) { return /^\d+(\.\d)?%?$/.test(x.t.trim()); })[0];
        return L && R ? [num(L.t), num(R.t)] : null;
      }
      var shots = pair('Shots'), poss = pair('Possession'), rating = pair('Team Rating');
      // remember result
      if (hg != null && we != null) {
        s.results = s.results || [];
        var date = gameDate(d), opp = we ? away : home;
        if (!s.results.some(function (r) { return r.date === date && r.opp === opp; })) {
          s.results.push({ date: date, opp: opp, gf: we ? hg : ag, ga: we ? ag : hg, form: (s.tactic.our || {}).formation || null, style: (s.tactic.our || {}).style || null });
          if (s.results.length > 40) s.results.shift();
        }
      }
      s.match = Object.assign(s.match || {}, { final: true });
      FM.save();
      var cards = [];
      var head = [];
      if (hg != null) {
        if (we == null) head.push('Tỉ số ' + b(hg + '-' + ag) + ' (' + esc(home || '?') + ' – ' + esc(away || '?') + '). <span class="muted">Chưa khớp được tên CLB của bạn' + (s.club ? ' (đang nhớ: ' + esc(s.club) + ')' : '') + '.</span>');
        else {
          var gf = we ? hg : ag, ga = we ? ag : hg;
          head.push((gf > ga ? '✅ Thắng ' : gf < ga ? '❌ Thua ' : '➖ Hoà ') + b(gf + '-' + ga) + ' trước ' + esc(we ? away : home) + ' (' + (we ? 'sân nhà' : 'sân khách') + ').');
          if (shots) {
            var so = we ? shots[0] : shots[1], st = we ? shots[1] : shots[0];
            if (gf <= ga && so >= st + 5) head.push('Sút ' + so + '–' + st + ' mà không thắng → đá tốt nhưng thiếu may/thiếu sắc bén, không cần đổi chiến thuật lớn.');
            else if (gf >= ga && st >= so + 5) head.push('Thắng/hoà dù bị sút ' + st + '–' + so + ' → kết quả may mắn, xem lại khâu phòng ngự.');
            else if (gf > ga && so >= st + 5) head.push('Áp đảo (sút ' + so + '–' + st + ') → chiến thuật hiệu quả, giữ nguyên.');
          }
        }
      }

      if (head.length) cards.push(card('Kết quả', 'info', head));
      var tips = [];
      neg.forEach(function (n) { NEG_TIPS.forEach(function (t) { if (t[0].test(n) && tips.indexOf(t[1]) < 0) tips.push(t[1]); }); });
      if (neg.length) cards.push(card('Điểm yếu trận này', 'warn', neg.map(function (n) { return '👎 ' + esc(n); }).concat(tips.map(function (t) { return '➡️ ' + esc(t); }))));
      if (pos.length) cards.push(card('Điểm mạnh — giữ lại', 'good', pos.map(function (n) { return '👍 ' + esc(n) + (/winger/i.test(n) ? ' → tiếp tục khai thác biên.' : /tackl|defen/i.test(n) ? ' → hàng thủ ổn, giữ nguyên cặp trung vệ.' : ''); })));
      var talk = [];
      players.forEach(function (x) {
        var nm = FM.titleCase(x.name);
        if (/mistake/i.test(x.what) && (x.n == null || x.n >= 2)) talk.push('😟 ' + b(nm) + ' mắc ' + (x.n || 'nhiều') + ' lỗi → kiểm tra tinh thần; nếu tinh thần thấp, đừng chê; cân nhắc cho dự bị trận tới.');
        else if (/goal|assist|key pass|tackle|save/i.test(x.what) && (x.n == null || x.n >= 2)) talk.push('😀 ' + b(nm) + ' — ' + (x.n ? x.n + ' ' : '') + esc(x.what) + ' → khen (Talk → Last Match → Praise).');
      });
      if (talk.length) cards.push(card('Cầu thủ đáng chú ý', 'info', talk));
      // rotation: same approach results trending down
      var r = (s.results || []).slice(-4);
      if (r.length >= 4 && r.filter(function (x) { return x.gf <= x.ga; }).length >= 3) cards.push(card('Đổi kiểu đá?', 'warn', ['3/4 trận gần nhất không thắng → đối thủ có thể đã quen lối chơi. Thử ô D (tab Chiến thuật) làm kiểu đá chính vài trận.']));
      cards.push(card('Tiếp theo', 'info', ['Bấm Continue → Hold Debrief rồi 📷 để chọn tông họp đội.']));
      return { title: 'Sau trận', cards: cards };
    }
  });

  // ---------------------------------------------------------------- finances
  screen({
    id: 'adjust', vi: 'Điều chỉnh ngân sách',
    detect: function (d) { return d.has('move cash between budgets'); },
    run: function (d) {
      var s = FM.load();
      var ws = d.lines.filter(function (l) { return /€/.test(l.t); });
      var left = ws.filter(function (l) { return l.cx < 0.4 && !/p\/w|per week/i.test(l.t); })[0];
      var right = ws.filter(function (l) { return l.cx > 0.6; })[0];
      var pw = ws.filter(function (l) { return /p\/w|per week/i.test(l.t); })[0];
      var wageYear = left ? money(left.t) : null, transfer = right ? money(right.t) : null, wageWeek = pw ? money(pw.t) : null;
      var f = s.finance;
      var items = [];
      items.push('Quỹ lương: ' + b(fm$(wageYear)) + '/năm (' + fm$(wageWeek) + '/tuần) · Tiền mua người: ' + b(fm$(transfer)));
      items.push('Tỉ lệ ≈ 1:1 theo năm: thêm €1K lương/tuần tốn khoảng €52K tiền mua người.');
      if (f.wageTotal && wageWeek) {
        var need = f.wageTotal * 1.1;
        if (wageWeek < f.wageTotal) items.push('❌ Quỹ lương thấp hơn tổng lương hiện tại (' + fm$(f.wageTotal) + '/tuần).');
        else if (wageWeek > need * 1.5) items.push('Quỹ lương dư nhiều so với tổng lương ' + fm$(f.wageTotal) + '/tuần. Nếu chưa định mua ai đòi lương cao, kéo thanh về phía Transfer Funds (giữ khoảng ' + fm$(need) + '/tuần).');
        else items.push('✅ Cân bằng hợp lý với tổng lương ' + fm$(f.wageTotal) + '/tuần.');
      }
      items.push('Trần lương mỗi cầu thủ (Maximum Wage) tăng theo quỹ lương: muốn ký người đòi lương cao, kéo từng nấc về phía Wage Budget tới điểm thấp nhất đủ trả, ký xong kéo lại.');
      items.push('Lưu ý: thanh trượt chỉ cho mùa này, còn hợp đồng lương kéo dài nhiều năm.');
      return { title: 'Điều chỉnh ngân sách', cards: [card('Phân tích', 'info', items)] };
    }
  });

  screen({
    id: 'finance', vi: 'Tài chính CLB',
    detect: function (d) { return d.has('club finances') || d.hasAll('wage budget', 'transfer budget'); },
    run: function (d) {
      var s = FM.load();
      setClub(headerClub(d));
      function val(label) {
        var w = d.findWords(label)[0];
        if (!w) return null;
        var r = d.rightOf(w, 0.4, function (x) { return /€|\d|%|compliant|none/i.test(x.t); });
        return r.length ? r.map(function (x) { return x.t; }).join(' ') : null;
      }
      var f = s.finance;
      var m;
      f.wageBudget = money(val('Wage Budget')) || f.wageBudget;
      f.wageTotal = money(val('Current Wage Total')) || f.wageTotal;
      f.maxWage = money(val('Maximum Wage')) || f.maxWage;
      f.highestWage = money(val('Current Highest Wage')) || f.highestWage;
      f.transferBudget = money(val('Transfer Budget')) || f.transferBudget;
      f.spending = money(val('Transfer Spending'));
      f.income = money(val('Transfer Income'));
      f.netSpend = money(val('Net Spend'));
      f.regAllowance = money(val('Regulatory Allowance')) || f.regAllowance;
      f.regSpending = money(val('Regulatory Spending')) || f.regSpending;
      var rp = val('Regulatory Position'); if (rp) f.regPosition = rp.replace(/[^A-Za-z ]/g, '').trim();
      var pr = val('Profit Retention'); if (pr) f.profitRetention = int(pr);
      var allowRem = val('Allowance Remaining'); if (allowRem) f.regRemaining = money(allowRem);
      var cur = val('Current Regulatory Spend'); if (cur) f.regCurrent = money(cur);
      f.updated = Date.now();
      FM.save();
      var items = [];
      if (f.transferBudget != null) items.push('Ngân sách chuyển nhượng (giới hạn chi thật): ' + b(fm$(f.transferBudget)));
      if (f.wageBudget != null) items.push('Quỹ lương ' + fm$(f.wageBudget) + '/tuần, đang trả ' + fm$(f.wageTotal) + '/tuần → dư ' + b(fm$((f.wageBudget || 0) - (f.wageTotal || 0))) + '/tuần.');
      if (f.maxWage) items.push('Trần lương mỗi cầu thủ: ' + b(fm$(f.maxWage)) + '/tuần (cao nhất hiện tại ' + fm$(f.highestWage) + ').');
      if (f.wageBudget && f.wageTotal && f.wageBudget - f.wageTotal > f.wageTotal * 0.5) items.push('💡 Dư quỹ lương nhiều → ' + b('mượn người (Loan)') + ' rất hợp, hoặc kéo bớt sang tiền mua người (Adjust Budgets).');
      if (f.profitRetention === 100) items.push('Profit Retention 100%: bán cầu thủ được giữ toàn bộ tiền → bán người dư thừa để tăng ngân sách.');
      if (f.regPosition) items.push('Luật tài chính: ' + b(f.regPosition) + (f.regAllowance ? ' (allowance ' + fm$(f.regAllowance) + '/năm, đã dùng ' + fm$(f.regSpending) + ')' : '') + '. ' + (/compliant/i.test(f.regPosition) ? 'Cứ tiêu theo ngân sách; nếu dòng này đổi sang cảnh báo thì dừng mua và bán bớt.' : '⚠️ Cần giảm chi.'));
      return { title: 'Tài chính', cards: [card('Tình hình', 'info', items), needsCard()] };
    }
  });

  // ---------------------------------------------------------------- search filters
  screen({
    id: 'search', vi: 'Bộ lọc tìm cầu thủ',
    detect: function (d) { return d.has('search filters') || d.has('search attributes') || d.has('search position') || d.has('select a position to choose a role'); },
    run: function (d) {
      var cards = briefCards();
      var tips = [];
      if (d.has('include injured') || d.has('include own players')) tips.push('Tab General: tắt ' + b('Include Injured') + ' và ' + b('Include Own Players') + ', bật ' + b('Interested Only') + ' để danh sách gọn và đỡ tốn lượt scout.');
      if (d.has('right footed') || d.has('left footed')) tips.push('Tab Positions: chọn vị trí → vai trò, bật Right/Left Footed nếu cần chân thuận.');
      if (d.has('template')) tips.push('Tab Attributes: dùng ' + b('template from own team') + ' (lấy người đang đá chính làm mẫu → game chỉ ra người ngang hoặc giỏi hơn) hoặc ' + b('template from role') + ', rồi thêm chỉ số tối thiểu.');
      if (tips.length) cards.unshift(card('Cách lọc', 'info', tips));
      return { title: 'Tìm cầu thủ', cards: cards };
    }
  });

  // ---------------------------------------------------------------- medical centre
  screen({
    id: 'medical', vi: 'Trung tâm y tế',
    detect: function (d) { return d.has('medical centre'); },
    run: function (d) {
      var s = FM.load();
      setClub(headerClub(d));
      var med = s.medical;
      var cards = [];
      if (d.has('expected return')) {
        med.injuries = {};
        nameRows(d).forEach(function (r) {
          var row = d.lines.filter(function (l) { return FM.sameRow(l, r.line, 0.9) && l !== r.line; });
          var inj = row.filter(function (l) { return l.cx > 0.25 && l.cx < 0.5; }).map(function (l) { return l.t.replace(/^[^A-Za-z]+/, ''); })[0];
          var ret = row.filter(function (l) { return /about|week|month|day/i.test(l.t); }).map(function (l) { return l.t; })[0];
          var p = FM.player(r.name, true); FM.markOurs(p);
          med.injuries[p.key] = { injury: inj, ret: ret };
        });
      } else if (d.has('tiredness')) {
        nameRows(d).forEach(function (r) {
          var row = d.lines.filter(function (l) { return FM.sameRow(l, r.line, 1.2) && l !== r.line; });
          var a = row.filter(function (l) { return /risk/i.test(l.t); }).map(function (l) { return /low/i.test(l.t) ? 'Low risk' : /high/i.test(l.t) ? 'High risk' : 'At risk'; })[0];
          var t = row.filter(function (l) { return /fit|sharp|aging|ageing|injury|coping|tired|fatigue|jaded|rest/i.test(l.t); }).map(function (l) { return l.t; })[0];
          var mp = row.filter(function (l) { return /^\d+%$/.test(l.t.trim()); }).map(function (l) { return int(l.t); })[0];
          var p = FM.player(r.name, true); FM.markOurs(p);
          med.risk[p.key] = { a: a, t: t, mp: mp };
        });
      } else {
        var m = d.text.match(/(\d+) injur/); if (m) med.injuryCount = +m[1];
        var m2 = d.text.match(/(\d+) at risk/); if (m2) med.atRiskCount = +m2[1];
        var c = d.valueRight('AV. CONDITION', 0.2) || ((d.below(d.findWords('AV. CONDITION')[0] || { b: [0, 0, 0, 0] }, 0.1)[0]) || {}).t;
        if (c) med.avgCond = int(c);
        var ti = d.findWords('TRAINING INT.')[0] || d.findWords('TRAINING INT')[0];
        if (ti) { var tl = d.below(ti, 0.1)[0]; if (tl) med.trainingInt = tl.t.trim(); }
        nameRows(d).forEach(function (r) {
          var p = FM.player(r.name, true); FM.markOurs(p);
          if (r.line.cx < 0.6) {
            var ret = d.lines.filter(function (l) { return FM.sameRow(l, r.line) && /about|week|month|day/i.test(l.t); })[0];
            med.injuries[p.key] = Object.assign(med.injuries[p.key] || {}, { ret: ret ? ret.t : '' });
          } else {
            med.risk[p.key] = med.risk[p.key] || { a: 'At risk' };
          }
        });
      }
      med.updated = Date.now();
      FM.save();
      var inj = Object.keys(med.injuries).map(function (k) { var p = s.players[k]; var i = med.injuries[k]; return b(p ? p.name : k) + (i.injury ? ' — ' + esc(i.injury) : '') + (i.ret ? ' (' + esc(i.ret) + ')' : ''); });
      if (inj.length) cards.push(card('Chấn thương (' + inj.length + ')', 'bad', inj.concat(Object.keys(med.injuries).some(function (k) { return /month/i.test(med.injuries[k].ret || ''); }) ? ['Nghỉ ≥ 1 tháng → cân nhắc mượn người thay (xem tab Chuyển nhượng).'] : [])));
      var rest = [], sharp = [], rot = [];
      Object.keys(med.risk).forEach(function (k) {
        var r = med.risk[k], p = s.players[k], n = p ? p.name : k;
        if (/at risk|high/i.test(r.a || '')) rest.push(b(n) + (r.t ? ' — ' + esc(r.t) : ''));
        else if (/sharp/i.test(r.t || '')) sharp.push(esc(n));
        else if (/coping/i.test(r.t || '') && r.mp >= 30) rot.push(esc(n) + ' (' + r.mp + '%)');
      });
      if (rest.length) cards.push(card('Không nên đá chính / tập nhẹ', 'warn', rest));
      if (sharp.length) cards.push(card('Thiếu nhịp thi đấu → cho đá cúp hoặc vào sân từ ghế dự bị', 'info', [sharp.join(', ')]));
      if (rot.length) cards.push(card('Đá nhiều → nên luân phiên', 'info', [rot.join(', ')]));
      var gen = [];
      if (med.atRiskCount) gen.push(med.atRiskCount + ' người ở mức rủi ro' + (med.trainingInt ? ', cường độ tập ' + esc(med.trainingInt) : '') + (med.atRiskCount >= 8 ? ' → khi lịch dày, giảm cường độ tập (Light).' : '.'));
      if (med.avgCond) gen.push('Thể lực trung bình ' + med.avgCond + '%.');
      if (!d.has('tiredness')) gen.push('Mở tab ' + b('Assessment') + ' và ' + b('Injuries') + ' rồi bấm 📷 để có chi tiết.');
      if (gen.length) cards.push(card('Tổng quan', 'info', gen));
      return { title: 'Y tế', cards: cards };
    }
  });

  // ---------------------------------------------------------------- team report
  var NEG_MAP = [
    [/pace/i, 'pace', 'Thiếu tốc độ → ưu tiên mua người có Pace (Tốc độ) cao; tránh hàng thủ dâng cao (High line).'],
    [/passing|incisive|comfortable on the ball/i, 'passing', 'Chuyền bóng kém → tránh Tiki-Taka/Control Possession; mua tiền vệ chuyền tốt (Passing, Creativity).'],
    [/oldest|old/i, 'young', 'Đội già → ưu tiên người trẻ (≤ 24 tuổi) còn tiềm năng.'],
    [/depth/i, 'depth', 'Thiếu chiều sâu → cần thêm người dự bị ở các vị trí chính (mượn là rẻ nhất).'],
    [/aerial|height/i, 'aerial', 'Không chiến yếu → tránh tạt cánh/bóng dài, mua người có Aerial Ability.'],
    [/training facilities/i, 'facilities', 'Cơ sở tập luyện kém → cầu thủ trẻ phát triển chậm hơn, nên mua người đã sẵn sàng.'],
    [/leader|leadership/i, 'leader', 'Thiếu thủ lĩnh → tìm người có Leadership cao.'],
    [/goal|finishing|striker/i, 'finishing', 'Hàng công dứt điểm kém → mua tiền đạo có Shooting cao.']
  ];
  screen({
    id: 'teamreport', vi: 'Báo cáo đội (Team Report)',
    detect: function (d) { var t = norm(headerTitle(d)); if (/tactics/.test(t) || d.has('create tactic')) return false; return d.has('team report'); },
    run: function (d, ctx) {
      var s = FM.load();
      if (setClub(headerClub(d), true) === 'other') return { title: 'Báo cáo đội khác', cards: [card('Team Report của ' + esc(headerClub(d) || 'đội khác'), 'info', ['Không phải đội bạn (' + esc(s.club) + ') nên app không ghi nhớ. Nếu bạn đã đổi CLB: mở Club Finances rồi bấm 📷.'])] };
      var t = s.team;
      var title = headerTitle(d);
      var cards = [];
      if (d.hasAll('positives', 'negatives') && /summary/i.test(title + d.text)) {
        var posH = d.findWords('Positives')[0], negH = d.findWords('Negatives')[0];
        t.positives = d.lines.filter(function (l) { return posH && l.b[1] > posH.b[3] && l.cx < 0.47; }).map(function (l) { return l.t.replace(/^[^A-Za-z]+/, ''); });
        t.negatives = d.lines.filter(function (l) { return negH && l.b[1] > negH.b[3] && l.cx > 0.5; }).map(function (l) { return l.t.replace(/^[^A-Za-z]+/, ''); });
        // join wrapped lines (start with lowercase)
        ['positives', 'negatives'].forEach(function (k) {
          var out = []; t[k].forEach(function (x) { if (out.length && /^[a-z]/.test(x)) out[out.length - 1] += ' ' + x; else out.push(x); }); t[k] = out;
        });
        var flags = {};
        var acts = [];
        t.negatives.forEach(function (n) { NEG_MAP.forEach(function (m) { if (m[0].test(n) && !flags[m[1]]) { flags[m[1]] = 1; acts.push(m[2]); } }); });
        var strong = t.positives.join(' ');
        var style = [];
        if (/physically strong/i.test(strong)) style.push('thể lực/sức mạnh tốt');
        if (/energetic|work hard/i.test(strong)) style.push('chăm chỉ, năng nổ → pressing được');
        if (/determined/i.test(strong)) style.push('quyết tâm cao');
        t.flags = flags;
        FM.save();
        cards.push(card('Điểm yếu → việc cần làm', 'warn', acts));
        if (style.length) cards.push(card('Phong cách hợp với đội', 'good', ['Điểm mạnh: ' + style.join(', ') + '.',
          'Gợi ý: lối chơi ' + b('trực diện, thể lực, pressing') + ' — Gegenpress hoặc Direct Counter-Attack; Passing Style Direct/Mixed' + (flags.pace ? ', Defensive Line Balanced/Deep (thiếu tốc độ)' : '') + '.']));
        if (/excess transfer funds/i.test(strong)) cards.push(card('Tài chính', 'info', ['Ban lãnh đạo nói còn dư tiền chuyển nhượng → nên dùng để vá điểm yếu ở trên.']));
      } else if (d.has('team leaders') || d.has('influencers')) {
        var heads = ['Team Leaders', 'Influencers', 'Others'].map(function (h) { return { h: h, w: d.findWords(h)[0] }; }).filter(function (x) { return x.w; });
        var groups = { leaders: [], influencers: [], others: [] };
        var caps = d.lines.filter(function (l) { return /^[A-Z][A-Z'\-]{2,}( [A-Z][A-Z'\-]+)?$/.test(l.t.trim()) && l.b[0] > 0.25 && !/OVERVIEW|HIERARCHY/.test(l.t); });
        caps.forEach(function (l) {
          var g = null;
          heads.forEach(function (H) { if (l.cy > H.w.cy - 0.02) g = H.h; });
          if (!g) return;
          var key = FM.pkey(l.t), arr = g === 'Team Leaders' ? groups.leaders : g === 'Influencers' ? groups.influencers : groups.others;
          arr.push(key);
          var p = FM.player(l.t, true); FM.markOurs(p);
          var pers = d.below(l, 0.07, 0.02)[0];
          if (pers && /^[A-Z][a-z]/.test(pers.t)) p.personality = pers.t.trim();
        });
        t.hierarchy = groups;
        FM.save();
        var nm = function (k) { var p = s.players[k]; return p ? p.name : k; };
        var items = [];
        if (groups.leaders.length) items.push('Thủ lĩnh (Team Leaders): ' + b(groups.leaders.map(nm).join(', ')));
        if (groups.influencers.length) items.push('Có ảnh hưởng (Influencers): ' + esc(groups.influencers.map(nm).join(', ')));
        var capKey = Object.keys(s.players).filter(function (k) { return /\(C\)/.test(s.players[k].matchTag || ''); })[0];
        items.push('Thủ lĩnh và người có ảnh hưởng nên được ra sân đều; để họ dự bị lâu sẽ kéo tinh thần cả đội xuống.');
        items.push('Đội trưởng nên là người trong nhóm Team Leaders.');
        cards.push(card('Phòng thay đồ', 'info', items));
      } else if (d.has('suggested xi') && /suggested/i.test(title)) {
        cards.push(card('Đội hình gợi ý của game', 'info', ['Game chỉ xếp theo sao khả năng (Ability), không tính vai trò, phong độ hay thể lực. App tính theo điểm vai trò — mở tab Đội hình để xem.']));
      } else if (/depth/i.test(title)) {
        cards.push(card('Độ sâu đội hình', 'info', ['Chạm vào từng vị trí để xem danh sách, vị trí nào chỉ có 1 người đá được thì cần bổ sung.']));
      } else if (/stats/i.test(title)) {
        var age = d.valueRight('Squad Average Age', 0.3);
        if (age) { t.avgAge = num(age); FM.save(); }
        cards.push(card('Thống kê đội', 'info', [age ? 'Tuổi trung bình ' + esc(age) + (t.avgAge >= 27 ? ' → đội già, ưu tiên người trẻ.' : '') : null]));
      } else {
        cards.push(card('Team Report', 'info', ['Mở tab Team Summary và Dynamics → Hierarchy rồi bấm 📷 để app ghi nhớ.']));
      }
      return { title: 'Báo cáo đội', cards: cards };
    }
  });

  // ---------------------------------------------------------------- club squad list
  screen({
    id: 'squad', vi: 'Danh sách đội',
    detect: function (d) { return d.has('club squad'); },
    run: function (d, ctx) {
      var s = FM.load();
      var otherClub = setClub(headerClub(d), true) === 'other';
      var shownClub = headerClub(d);
      var hName = d.findWords('Name')[0], hPos = d.findWords('Pos')[0], hAv = d.findWords('Av R')[0] || d.findWords('AvR')[0], hVal = d.findWords('Value')[0];
      var got = 0;
      if (hName && hPos) {
        var nameLines = d.lines.filter(function (l) { return l.b[1] > hName.b[3] && l.b[0] >= hName.b[0] - 0.02 && l.b[2] < hPos.b[0] + 0.01 && /^[A-Z][a-zÀ-ÿ'\-]+( [A-Z][A-Za-zÀ-ÿ'\-]+)+/.test(l.t.replace(/[*★]/g, '').trim()); });
        nameLines.forEach(function (l) {
          var nm = l.t.replace(/[*★✩]/g, '').trim();
          var row = d.lines.filter(function (o) { return o !== l && FM.sameRow(o, l, 0.9); });
          var pos = row.filter(function (o) { return o.cx > hPos.b[0] - 0.04 && o.cx < hPos.b[2] + 0.12 && /^[A-Z\/ ,]+$/.test(o.t.trim()); }).map(function (o) { return o.t.trim(); })[0];
          var av = hAv ? row.filter(function (o) { return Math.abs(o.cx - hAv.cx) < 0.05 && /\d\.\d/.test(o.t); }).map(function (o) { return num(o.t); })[0] : null;
          var val = hVal ? row.filter(function (o) { return /€/.test(o.t) && o.cx > hVal.b[0] - 0.05; }).map(function (o) { return money(o.t); })[0] : null;
          var pk = row.filter(function (o) { return o.b[2] < hName.b[0] + 0.005 && /^(GK|D[LRC]|WB[LR]|DMC?|M[LRC]|AM[LRC]|F[LRC]|ST|S\d)$/.test(o.t.trim()); }).map(function (o) { return o.t.trim(); })[0];
          var p = FM.player(nm, true);
          p.ours = !otherClub;
          p.club = otherClub ? shownClub : (s.club || p.club);
          if (pos) { p.pos = pos; p.areas = posAreas(pos); }
          if (av != null) p.avr = av;
          if (val != null) p.value = val;
          p.pkd = pk || null;
          if (/★|\*/.test(l.t)) p.star = true;
          got++;
        });
      }
      FM.save();
      if (otherClub) return { title: 'Đội ' + (shownClub || 'khác'), cards: [card('Đây là đội ' + esc(shownClub || '?') + ', không phải đội bạn (' + esc(s.club) + ')', 'info', ['App ghi nhớ ' + got + ' cầu thủ này như cầu thủ đội khác (dùng khi tìm người, trao đổi).', 'Nếu bạn vừa bắt đầu save mới với ' + esc(shownClub || '') + ': mở Club Finances hoặc Medical Centre rồi bấm 📷, app sẽ tự chuyển sang CLB mới. Hoặc vào tab Dữ liệu → "Đổi CLB".'])] };
      var cards = [card('Đã ghi nhớ ' + got + ' cầu thủ', 'info', ['Kéo danh sách xuống và bấm 📷 tiếp để app nhớ cả đội. Mở hồ sơ từng người để app có chỉ số tính điểm vai trò.'])];
      cards.push(squadCoverageCard());
      return { title: 'Danh sách đội', cards: cards };
    }
  });

  function squadCoverageCard() {
    var s = FM.load();
    var mine = FM.ourPlayers().filter(function (p) { return p.areas && !p.loanOut; });
    if (mine.length < 8) return card('Độ phủ vị trí', 'info', ['Mới biết vị trí của ' + mine.length + ' cầu thủ, cần ít nhất 8. Mở Squad → danh sách đội (có cột Pos), hoặc Tactics → Formation (danh sách bên phải), cuộn hết và bấm 📷 ở mỗi trang.']);
    var inj = (s.medical || {}).injuries || {};
    var groups = { GK: ['GK'], DC: ['DC'], DL: ['DL', 'WBL'], DR: ['DR', 'WBR'], DM: ['DM'], MC: ['MC'], 'AML/ML': ['AML', 'ML'], 'AMR/MR': ['AMR', 'MR'], AMC: ['AMC'], ST: ['ST'] };
    var items = [], thin = [];
    Object.keys(groups).forEach(function (g) {
      var who = mine.filter(function (p) { return groups[g].some(function (a) { return p.areas[a]; }); });
      var ok = who.filter(function (p) { return !inj[p.key]; });
      var need = g === 'DC' ? 3 : g === 'GK' ? 2 : 2;
      var line = b(g) + ': ' + (ok.length ? ok.map(function (p) { return esc(p.name.split(' ').slice(-1)[0]); }).join(', ') : '—') + (who.length > ok.length ? ' <span class="muted">(+' + (who.length - ok.length) + ' chấn thương)</span>' : '');
      if (ok.length < need) { thin.push(g); line = '⚠️ ' + line; }
      items.push(line);
    });
    if (thin.length) items.push('Vị trí mỏng: ' + b(thin.join(', ')) + ' → ưu tiên bổ sung (mượn hoặc mua).');
    return card('Độ phủ vị trí', thin.length ? 'warn' : 'good', items);
  }

  // ---------------------------------------------------------------- player profile
  screen({
    id: 'profile', vi: 'Hồ sơ cầu thủ',
    detect: function (d) {
      if (d.has('player profile')) return true;
      var a = FM.parseAttributes(d);
      return Object.keys(a).length >= 12 && d.has('morale');
    },
    run: function (d, ctx) {
      var s = FM.load();
      var name = headerPlayerName(d);
      var attrs = FM.parseAttributes(d);
      if (!name) return { title: 'Hồ sơ', cards: [card('Không đọc được tên cầu thủ', 'warn', [])] };
      var p = FM.player(name, true);
      Object.assign(p.attrs, attrs);
      var age = d.text.match(/(\d{2}) yrs/); if (age) p.age = +age[1];
      // position word on the player card under the surname ("Midfielder", "Centre-back", "Goalkeeper")
      var cpos = d.lines.filter(function (l) { return l.cx < 0.3 && l.cy > 0.3 && l.cy < 0.48 && /^(goalkeeper|(left |right |centre[- ]|full[- ]|wing[- ])?back|(central |centre[- ])?defender|centre-back|(defensive |attacking |central |wide |left |right )?midfielder|(left |right )?winger|striker|(centre[- ])?forward|wing-back)$/i.test(l.t.replace(/[^A-Za-z\- ]/g, '').trim()); })[0];
      if (cpos) p.cardPos = cpos.t.replace(/[^A-Za-z\- ]/g, '').trim();
      function above(label) { var w = d.findWords(label)[0]; if (!w) return null; var l = d.above(w, 0.07, 0.03)[0]; return l ? l.t : null; }
      var v = above('Value'); if (v && /€/.test(v)) p.value = money(v);
      var wg = above('Wage'); if (wg && /€/.test(wg)) p.wage = money(wg);
      var ce = above('Contract Expiry'); if (ce && /\d\/\d/.test(ce)) p.contract = ce.trim();
      var st = above('Squad Status'); if (st) p.status = st.replace(/^[^A-Za-z]+/, '').trim();
      var cond = d.valueRight('Condition', 0.32); if (cond) p.cond = int(cond);
      var mor = d.valueRight('Morale', 0.32); if (mor) p.morale = mor.replace(/[^A-Za-z ]/g, '').trim();
      var form = d.valueRight('Form', 0.32); if (form && /\d-\d/.test(form)) p.form = form.replace(/[^0-9\-]/g, '');
      var avr = d.valueRight('Av. Rating', 0.32) || d.valueRight('Av Rating', 0.32); if (avr) p.avr = num(avr);
      // role (left) and position (right) just above the attribute grid
      var firstAttr = d.findWords('Aerial')[0] || d.findWords('Crossing')[0] || d.findWords('Agility')[0];
      if (firstAttr) {
        var band = d.lines.filter(function (l) { return l.b[3] < firstAttr.b[1] + 0.005 && firstAttr.b[1] - l.b[3] < 0.09 && /[a-z]{3}/i.test(l.t); });
        band.sort(function (a, b) { return a.b[0] - b.b[0]; });
        if (band.length) {
          var r = FM.roleByName(band[0].t.replace(/[^A-Za-z\- ]/g, '').trim());
          if (r) p.role = r.name;
          var last = band[band.length - 1];
          if (last !== band[0] && last.cx > 0.6) p.posName = last.t.trim();
        }
      }
      var loanLine = d.find('loan from');
      var clubLine = d.lines.filter(function (l) { return l.cx > 0.3 && l.cx < 0.6 && l.b[1] > 0.25 && l.b[1] < 0.36 && /^[A-Z][a-z]+/.test(l.t); })[0];
      if (loanLine) { p.loanOut = true; p.loanClub = clubLine ? clubLine.t.trim() : null; FM.markOurs(p); }
      else if (clubLine && s.club) { p.club = clubLine.t.trim(); p.ours = !!isOurClub(p.club); }
      else if (clubLine && !s.club) { p.club = clubLine.t.trim(); }
      p.seen = Date.now();
      FM.save();
      return { title: p.name, cards: profileCards(p) };
    }
  });

  function profileCards(p) {
    var cards = [];
    var info = [];
    if (p.age) info.push(p.age + ' tuổi');
    if (p.value) info.push('giá trị ' + fm$(p.value));
    if (p.wage) info.push('lương ' + fm$(p.wage) + '/tuần');
    if (p.contract) info.push('HĐ đến ' + esc(p.contract));
    var flags = [];
    if (p.loanOut) flags.push('🔁 Đang cho mượn' + (p.loanClub ? ' ở ' + esc(p.loanClub) : '') + ' → không dùng được.');
    if (p.cond != null && p.cond < 80) flags.push('🔋 Thể lực ' + p.cond + '% → chưa nên đá chính.');
    if (/poor|very poor|abysmal/i.test(p.morale || '')) flags.push('😟 Tinh thần ' + esc(p.morale) + ' → cân nhắc nói chuyện hoặc cho ra sân.');
    if (p.contract) {
      var y = int((p.contract.match(/(\d{4})$/) || [])[1]);
      if (y && y <= 2026) flags.push('📝 Hợp đồng sắp hết (' + y + ') → gia hạn sớm nếu là trụ cột.');
    }
    var s = FM.load(), inj = s.medical && s.medical.injuries && s.medical.injuries[p.key];
    if (inj) flags.push('🩹 Chấn thương: ' + esc(inj.injury || '') + ' ' + esc(inj.ret || ''));
    cards.push(card(p.name + (p.role ? ' — ' + p.role : ''), flags.length ? 'warn' : 'info', [info.join(' · ')].concat(flags)));
    var br = FM.bestRoles(p.attrs);
    if (br.length) {
      var cur = FM.roleByName(p.role);
      var curSc = cur ? FM.roleScore(p.attrs, cur) : null;
      var items = br.slice(0, 5).map(function (x, i) {
        return (i === 0 ? '🥇 ' : '• ') + FM.roleLabel(x.role) + ': ' + b(x.score.toFixed(1)) + (cur && x.role.name === cur.name ? ' ← đang dùng' : '');
      });
      if (cur && curSc != null && br[0].score - curSc >= 0.8) items.push('💡 Vai trò hiện tại (' + esc(cur.name) + ' ' + curSc.toFixed(1) + ') thấp hơn vai trò tốt nhất ' + (br[0].score - curSc).toFixed(1) + ' điểm.');
      items.push('<span class="muted">Điểm vai trò = trung bình các chỉ số chính (thang 1–20). Chọn vai trò theo cả hệ thống và đối thủ, không chỉ theo ★.</span>');
      cards.push(card('Vai trò phù hợp nhất', 'good', items));
      var lows = Object.keys(p.attrs).filter(function (k) { return p.attrs[k] <= 9; }).map(function (k) { return FM.attrShort(k) + ' ' + p.attrs[k]; });
      var highs = Object.keys(p.attrs).filter(function (k) { return p.attrs[k] >= 15; }).map(function (k) { return FM.attrShort(k) + ' ' + p.attrs[k]; });
      cards.push(card('Chỉ số', 'info', [highs.length ? '💪 Mạnh: ' + esc(highs.join(', ')) : null, lows.length ? '⚠️ Yếu: ' + esc(lows.join(', ')) : null]));
      if (p.ours !== false) cards = cards.concat(trainingAdvice(p));
    } else {
      var nA = Object.keys(p.attrs || {}).length;
      cards.push(card(nA ? 'Mới đọc được ' + nA + '/23 chỉ số' : 'Chưa đọc được chỉ số', 'warn', [nA ? 'Đã lưu: ' + esc(Object.keys(p.attrs).map(function (k) { return FM.attrShort(k) + ' ' + p.attrs[k]; }).join(', ')) + '.' : null,
        'Bảng trợ lý đang che phần chỉ số bên phải → bấm — để thu nhỏ (Tự đọc vẫn chạy) hoặc kéo bảng sang trái, app sẽ ghép thêm các chỉ số còn lại.']));
    }
    return cards;
  }

  // ---------------------------------------------------------------- pre-match hub
  var WEAK_ADV = {
    pace: 'Đối thủ chậm → chơi bóng ra sau lưng hàng thủ: Passing Style Direct, Final Third chọn Through Balls / Run At Defence, mentality Counter để có khoảng trống.',
    passing: 'Đối thủ chuyền kém → áp sát mạnh: Closing Down All Over, Tackling Committed để ép họ mất bóng.',
    decisions: 'Đối thủ ra quyết định kém → pressing tầm cao, ép họ phải xử lý nhanh.',
    morale: 'Tinh thần đối thủ thấp → vào trận mạnh (Attacking) 20 phút đầu.',
    aerial: 'Đối thủ không chiến kém → tăng tạt bóng (Early Crosses), dùng Target Forward.',
    stamina: 'Đối thủ thể lực kém → pressing cả trận, tăng Passing Tempo Fast, tấn công mạnh cuối trận.',
    strength: 'Đối thủ yếu sức → đá trực diện, tranh chấp tay đôi.',
    defending: 'Đối thủ phòng ngự kém → Attacking, Work Into Box.',
    creativity: 'Đối thủ thiếu sáng tạo → có thể đá cao hơn (Defensive Line High) vì họ ít đường chuyền xuyên tuyến.'
  };
  var STRONG_ADV = {
    pace: 'Đối thủ nhanh → đừng dâng hàng thủ cao (Defensive Line Deep/Balanced).',
    passing: 'Đối thủ chuyền tốt → áp sát (Closing Down Own Half/All Over) để cắt nhịp.',
    aerial: 'Đối thủ mạnh không chiến → hạn chế tạt bóng, chơi bóng sệt.',
    morale: 'Đối thủ đang hưng phấn → giữ chặt 15 phút đầu.',
    stamina: 'Đối thủ thể lực tốt → không đua thể lực, giữ bóng nhiều hơn.',
    creativity: 'Đối thủ sáng tạo → kèm người (Player marking) cầu thủ kiến thiết của họ.',
    technique: 'Đối thủ kỹ thuật tốt → Tackling Cautious, tránh lao vào tắc.',
    strength: 'Đối thủ mạnh về sức → tránh bóng dài, chơi bóng ngắn.',
    dribbling: 'Đối thủ rê dắt giỏi → Tackling Cautious, giữ cự ly đội hình.'
  };
  screen({
    id: 'prematch', vi: 'Trước trận',
    detect: function (d) { return d.has('pre-match hub') || d.hasAll('match tactics', 'key player'); },
    run: function (d) {
      var s = FM.load();
      setClub(headerClub(d));
      var pm = s.prematch = {};
      s.match = {};   // a new match is coming: forget the last one's score and lineup
      var sw = d.findWords('Strengths')[0], ww = d.findWords('Weaknesses')[0];
      function listUnder(w) {
        if (!w) return [];
        return d.lines.filter(function (l) { return l.b[1] > w.b[3] && l.b[1] < w.b[3] + 0.3 && Math.abs(l.cx - w.cx) < 0.1 && /^[^a-z]*[A-Z][a-z]+/.test(l.t); })
          .map(function (l) { return l.t.replace(/^[^A-Za-z]+/, '').trim(); });
      }
      pm.strengths = listUnder(sw); pm.weaknesses = listUnder(ww);
      var fms = d.lines.filter(function (l) { return /^\d-\d(-\d){1,3}$/.test(l.t.trim()); });
      fms.sort(function (a, b) { return b.cx - a.cx; });
      if (fms.length) pm.oppFormation = fms[0].t.trim();
      if (fms.length > 1) pm.ourFormation = fms[fms.length - 1].t.trim();
      var kp = d.findWords('Key Player')[0];
      if (kp) { var kl = d.below(kp, 0.08, 0.03)[0]; if (kl) pm.keyPlayer = kl.t.trim(); }
      var styleW = d.findWords('Style').filter(function (w) { return w.cx < 0.3; })[0];
      if (styleW) { var sl = d.below(styleW, 0.08, 0.03)[0]; if (sl) pm.ourStyle = sl.t.trim(); }
      var oppStyle = d.findWords('STYLE').filter(function (w) { return w.cx > 0.5; })[0];
      if (oppStyle) { var ol = d.below(oppStyle, 0.08, 0.03)[0]; if (ol) pm.oppStyle = ol.t.trim(); }
      var oppName = d.lines.filter(function (l) { return l.b[1] > 0.1 && l.b[1] < 0.22 && l.cx > 0.5 && /^[A-Z ]{4,}$/.test(l.t.trim()) && !/DAY$/.test(l.t.trim()); })[0];
      if (oppName) pm.opp = FM.titleCase(oppName.t.trim());
      var odds = d.lines.filter(function (l) { return /underdog|favourite|favorite|expected/i.test(l.t); }).map(function (l) { return l.t; }).join(' ');
      pm.odds = odds;
      if (pm.ourStyle) s.tactic.our.style = pm.ourStyle;
      if (pm.ourFormation) s.tactic.our.formation = pm.ourFormation;
      FM.save();
      var items = [];
      if (pm.opp) items.push('Đối thủ: ' + b(pm.opp) + (pm.oppFormation ? ' · sơ đồ ' + esc(pm.oppFormation) : '') + (pm.oppStyle ? ' · phong cách ' + esc(pm.oppStyle) : ''));
      if (pm.keyPlayer) items.push('Cầu thủ nguy hiểm nhất: ' + b(pm.keyPlayer) + ' → giao một tiền vệ phòng ngự / trung vệ kèm người (Marking: Player).');
      if (odds) items.push('<span class="muted">' + esc(odds.replace(/["“”]/g, '')) + '</span>');
      var adv = [];
      pm.weaknesses.forEach(function (w) { var k = norm(w); if (WEAK_ADV[k]) adv.push('🎯 Yếu ' + esc(w) + ': ' + WEAK_ADV[k]); });
      pm.strengths.forEach(function (w) { var k = norm(w); if (STRONG_ADV[k]) adv.push('🛡 Mạnh ' + esc(w) + ': ' + STRONG_ADV[k]); });
      var mis = styleFormationMismatch(pm.ourStyle, pm.ourFormation);
      var cards = [card('Thông tin đối thủ', 'info', items)];
      if (adv.length) cards.push(card('Cách đánh đối thủ', 'good', adv));
      if (mis) cards.push(card('Kiểm tra chiến thuật của bạn', 'warn', [mis]));
      if (FM.analyzeTeam) {
        try {
          var res = FM.analyzeTeam();
          if (res.plans) {
            var E = res.plans[3], A = res.plans[0];
            cards.push(card('Ô D cho trận này: ' + E.title.replace('Phá thế: ', ''), 'good', ['<i>' + esc(E.why || '') + '</i>', 'Sơ đồ ' + b(E.xi.name) + ' · Clean Slate. Chi tiết từng mục ở tab Chiến thuật → Ô D. Lưu đè vào ô 4 trước trận.', 'Ô A (đá chính): ' + esc(A.style) + ' ' + esc(A.xi.name) + ' — đã chỉnh theo điểm yếu đối thủ.']));
          }
        } catch (e) {}
      }
      cards.push(card('Trước khi vào trận', 'info', [
        'Kiểm tra Medical Centre: không xếp người "At risk", thể lực < 85%.',
        'Nên mở màn Tactics → Opposition (đội hình đối thủ) và bấm 📷 để app chỉ ra cánh nào họ dồn quân.'
      ]));
      return { title: 'Trước trận' + (pm.opp ? ' vs ' + pm.opp : ''), cards: cards };
    }
  });
  function styleFormationMismatch(style, formation) {
    if (!style || !formation) return null;
    var f = formation.replace(/[^0-9\-]/g, '');
    var narrow = /^4-1-2-1-2$|^4-3-1-2$|^4-4-2 ?diamond|^3-5-2$|^4-1-3-2$/.test(f) || /diamond/i.test(formation);
    if (/wing play/i.test(style) && narrow) return '⚠️ Phong cách ' + b('Wing Play') + ' (đánh biên) nhưng sơ đồ ' + esc(formation) + ' không có cầu thủ chạy cánh → sẽ rất ít quả tạt. Đổi sang sơ đồ có W/AML/AMR (4-3-3, 4-2-3-1, 3-4-3) hoặc đổi phong cách.';
    if (/tiki|possession/i.test(style)) {
      var t = FM.load().team || {};
      if (t.flags && t.flags.passing) return '⚠️ ' + esc(style) + ' cần chuyền bóng tốt, nhưng Team Report nói đội chuyền kém.';
    }
    return null;
  }

  // ---------------------------------------------------------------- create tactic (style list / formations)
  screen({
    id: 'create', vi: 'Tạo chiến thuật',
    detect: function (d) { return d.has('create tactic') && (d.has('proactive') || d.has('formations') || d.has('recommended')); },
    run: function (d, ctx) {
      var s = FM.load();
      var t = s.team || {};
      var cards = [];
      var pros = [], cons = [];
      d.lines.forEach(function (l) { if (l.cx > 0.35 && l.t.length > 25 && /^[^a-z]*[A-Z]/.test(l.t)) { if (/lack|not|struggle|poor|weak/i.test(l.t)) cons.push(l.t.replace(/^[^A-Za-z]+/, '')); else if (/have|squad|our|players|suited|fantastic|physical/i.test(l.t)) pros.push(l.t.replace(/^[^A-Za-z]+/, '')); } });
      if (d.has('proactive')) {
        var rec = STYLES.filter(function (st) { var l = d.find(st, { exact: false }); return l && /[*★]/.test(l.t); });
        var items = [];
        var flags = t.flags || {};
        var strong = (t.positives || []).join(' ');
        var pick = [];
        if (/energetic|work hard/i.test(strong) && !flags.pace) pick.push('Gegenpress');
        if (/physically strong/i.test(strong)) pick.push('Direct Counter-Attack');
        if (flags.passing) items.push('Đội chuyền kém → tránh Tiki-Taka, Vertical Tiki-Taka, Control Possession.');
        if (flags.pace) items.push('Đội chậm → tránh Gegenpress với hàng thủ dâng cao; phản công cần người nhanh ở hàng công.');
        if (pick.length) items.push('Hợp với đội (theo Team Report): ' + b(pick.join(', ')) + '.');
        if (rec.length) items.push('Game gợi ý (★): ' + esc(rec.join(', ')) + '.');
        items.push('Wing Play cần cầu thủ chạy cánh nhanh và biết tạt (Crossing, Pace) + hậu vệ cánh lên tốt.');
        if (!t.positives) items.push('<span class="muted">Mở Team Report → Team Summary và bấm 📷 để app gợi ý chính xác hơn.</span>');
        cards.push(card('Chọn phong cách', 'info', items));
      } else {
        cards.push(card('Chọn sơ đồ', 'info', [
          'Sơ đồ nên khớp phong cách: Wing Play cần W/AML/AMR hoặc wing-back; Gegenpress hợp 4-3-3 / 4-2-3-1; phản công hợp 4-4-2 / 4-2-3-1 với tiền đạo nhanh.',
          'Ưu tiên sơ đồ có vị trí mà đội bạn có người tốt nhất (xem tab Đội hình).'
        ]));
      }
      if (pros.length || cons.length) cards.push(card('Game nhận xét', cons.length ? 'warn' : 'good', pros.map(function (x) { return '👍 ' + esc(x); }).concat(cons.map(function (x) { return '👎 ' + esc(x); }))));
      return { title: 'Tạo chiến thuật', cards: cards };
    }
  });

  // ---------------------------------------------------------------- tactics (ours / opponent)
  function readPitchRoles(d) {
    // role abbreviations on the pitch (left ~58% of screen)
    var out = [];
    d.words.forEach(function (w) {
      if (w.cx > 0.6 || w.cy < 0.15) return;
      var t = w.t.replace(/[^A-Z]/g, '');
      if (!t || t !== w.t.trim().replace(/[^A-Za-z]/g, '')) return;
      var r = FM.roleByAbbr(t);
      if (r && t.length >= 1 && (t.length >= 2 || t === 'W' || t === 'G' || t === 'A' || t === 'T' || t === 'P')) out.push({ abbr: t, role: r, x: w.cx, y: w.cy });
    });
    return out;
  }
  function flankAnalysis(roles, pitchX0, pitchX1) {
    var mid = (pitchX0 + pitchX1) / 2, wide = (pitchX1 - pitchX0) * 0.22;
    var L = [], R = [];
    roles.forEach(function (r) {
      if (r.role.group === 'GK') return;
      if (r.x < mid - wide) L.push(r); else if (r.x > mid + wide) R.push(r);
    });
    var att = function (arr) { return arr.filter(function (r) { return /^(W|IF|IW|WB|IWB|AP|AF|CF|PF|T)$/.test(r.abbr); }).length; };
    return { L: L, R: R, attL: att(L), attR: att(R) };
  }
  function tacticCards(sel, isOpp) {
    var s = FM.load();
    var items = [];
    Object.keys(sel).forEach(function (k) { if (!/\?$/.test(k)) items.push((VI[k] || k) + ': ' + b(sel[k]) + (sel[k + '?'] ? ' <span class="muted">(suy ra)</span>' : '')); });
    var adv = [];
    if (isOpp) {
      var m = sel['Team Mentality'];
      if (/attacking|overload/i.test(m || '')) adv.push('Họ đá ' + esc(m) + ' → chọn ' + b('Counter') + ', Defensive Line Deep/Balanced, Passing Style Direct để khai thác khoảng trống sau lưng.');
      if (/contain|defensive/i.test(m || '')) adv.push('Họ lùi sâu (' + esc(m) + ') → ' + b('Control/Attacking') + ', Final Third Work Into Box, Width Wide để kéo giãn.');
      if (/control/i.test(m || '') && /slow/i.test(sel['Passing Tempo'] || '')) adv.push('Họ cầm bóng chậm (Control + Slow) → hoặc áp sát mạnh (Closing Down All Over) nếu đội bạn khoẻ, hoặc nhường bóng và ' + b('phản công nhanh') + '.');
      if (/wide/i.test(sel['Width'] || '')) adv.push('Họ đá rộng → hậu vệ cánh của bạn nên thủ chắc (Full-Back / Defensive Full Back), cân nhắc kèm người (Player) cầu thủ chạy cánh của họ.');
      if (/narrow/i.test(sel['Width'] || '')) adv.push('Họ đá hẹp → tấn công qua biên: Passing Focus ' + b('Both Flanks') + ', Width Wide.');
      if (/expressive/i.test(sel['Creative Freedom'] || '')) adv.push('Họ cho tự do sáng tạo → giữ đội hình kỷ luật, Tackling Cautious.');
      s.tactic.opp = Object.assign(s.tactic.opp || {}, { shape: sel, at: Date.now() });
    } else {
      var t = s.team && s.team.flags || {};
      if (/high/i.test(sel['Defensive Line'] || '') && t.pace) adv.push('⚠️ Hàng thủ dâng cao nhưng Team Report nói đội thiếu tốc độ → dễ bị chọc khe. Chọn Balanced/Deep.');
      if (/all over/i.test(sel['Closing Down'] || '') && (s.medical || {}).atRiskCount >= 8) adv.push('⚠️ Áp sát toàn sân trong khi nhiều người đang rủi ro chấn thương/mệt.');
      if (/short/i.test(sel['Passing Style'] || '') && t.passing) adv.push('⚠️ Chuyền ngắn nhưng đội chuyền kém → Mixed/Direct an toàn hơn.');
      if (/wide/i.test(sel['Width'] || '') && /4-1-2-1-2|diamond/i.test(s.tactic.our.formation || '')) adv.push('⚠️ Width Wide với sơ đồ kim cương không có cầu thủ chạy cánh.');
      if (sel['Time Wasting'] === 'Yes') adv.push('Câu giờ chỉ nên bật khi đang dẫn ở cuối trận.');
      s.tactic.our = Object.assign(s.tactic.our || {}, sel);
    }
    FM.save();
    var cards = [card(isOpp ? 'Chiến thuật đối thủ' : 'Chiến thuật của bạn', 'info', items.length ? items : ['Không xác định được lựa chọn đang chọn.'])];
    if (adv.length) cards.push(card(isOpp ? 'Cách khắc chế' : 'Lưu ý', isOpp ? 'good' : 'warn', adv));
    return cards;
  }
  screen({
    id: 'tactics', vi: 'Chiến thuật',
    detect: function (d) {
      var t = norm(headerTitle(d));
      return d.has('team instructions') || /tactics/.test(t) || d.has('formation & substitutions') || d.has('formation substitutions') || (d.has('team mentality') && d.has('passing tempo'));
    },
    run: function (d, ctx) {
      var s = FM.load();
      var club = headerClub(d);
      var opp = d.has('opposition') || (club && isOurClub(club) === false);
      var cards = [];
      var groups = [];
      if (d.has('team mentality')) groups = groups.concat(SHAPE_GROUPS);
      if (d.has('defensive line')) groups = groups.concat(DEF_GROUPS);
      if (d.has('passing style') || d.has('final third')) groups = groups.concat(ATT_GROUPS);
      var sel = groups.length ? selectedOptions(d, ctx, groups) : {};
      if (d.has('final third')) {
        var ft = [['Early Crosses', 'Look For Overlap'], ['Shoot On Sight', 'Work Into Box'], ['Run At Defence', 'Through Balls']];
        var chosen = [];
        ft.forEach(function (pair) {
          var ws = pair.map(function (p) { return d.findWords(p)[0]; });
          var rects = ws.filter(Boolean).map(function (w) { return [w.b[0] - w.h, w.b[1] - w.h * 0.5, w.b[2] + w.h, w.b[3] + w.h * 0.5]; });
          var smp = sample(ctx, rects);
          var k = 0;
          pair.forEach(function (p, i) {
            if (!ws[i]) { if (ws[1 - i] && !smp) chosen.push(p + ' (suy ra)'); return; }
            if (smp && smp[k] && smp[k][3] > 220) chosen.push(p);
            k++;
          });
        });
        if (chosen.length) sel['Final Third'] = chosen.join(', ');
      }
      if (groups.length) cards = cards.concat(tacticCards(sel, opp));
      // squad list beside the pitch: "Ramsay, K" with positions "DRC, WBR" on the line below
      if (!opp) {
        var got = 0;
        nameRows(d).forEach(function (r) {
          if (r.line.cx < 0.5) return;
          var pl = d.lines.filter(function (l) { return l !== r.line && l.b[1] >= r.line.b[1] && l.b[1] - r.line.b[3] < 0.05 && Math.abs(l.b[0] - r.line.b[0]) < 0.06 && /^(GK|[DMSAFW][A-Z\/ ,]*)$/.test(l.t.trim()); })[0];
          var p = FM.player(r.name, true); FM.markOurs(p);
          if (pl) { p.pos = pl.t.trim(); p.areas = posAreas(p.pos); }
          got++;
        });
        if (got) { FM.save(); cards.push(card('Đã ghi nhớ ' + got + ' cầu thủ ở danh sách bên phải', 'info', ['Cuộn danh sách xuống và bấm 📷 tiếp để app nhớ cả đội.'])); }
      }
      // pitch roles (formation / opposition formation tab)
      var roles = readPitchRoles(d);
      if (!opp && roles.length >= 7) {
        var gkr = roles.filter(function (r) { return r.role.group === 'GK'; })[0];
        var midX = gkr ? gkr.x : roles.reduce(function (a, r) { return a + r.x; }, 0) / roles.length;
        roles.forEach(function (r) {
          var nm = d.lines.filter(function (l) { return l.cy > r.y + 0.02 && l.cy < r.y + 0.09 && Math.abs(l.cx - r.x) < 0.06 && /^[A-ZÀ-Þ][a-zà-ÿ'\-]{2,}/.test(l.t.trim()); })[0];
          var p = nm ? FM.player(nm.t.trim(), false) : null;
          if (p) {
            var g = r.role.group, side = r.x < midX - 0.03 ? 'L' : r.x > midX + 0.03 ? 'R' : 'C';
            p.pitchGk = g === 'GK';
            p.pitchArea = { GK: 'GK', CD: 'DC', DM: 'DM', CM: 'MC', AM: 'AMC', ST: 'ST', FB: side === 'R' ? 'DR' : 'DL', W: side === 'R' ? 'AMR' : 'AML' }[g];
          }
        });
        FM.save();
      }
      if (roles.length >= 7) {
        var xs = roles.map(function (r) { return r.x; });
        var fa = flankAnalysis(roles, Math.min.apply(null, xs), Math.max.apply(null, xs));
        var items = ['Vai trò trên sân: ' + roles.map(function (r) { return r.abbr; }).join(', ')];
        if (opp) {
          var gk = roles.filter(function (r) { return r.role.group === 'GK'; })[0];
          var gkBottom = gk ? gk.y > 0.6 : true;
          // opponent attacks upward when their GK is at the bottom: image-left = their left
          var theirL = gkBottom ? fa.L : fa.R, theirR = gkBottom ? fa.R : fa.L;
          var aL = gkBottom ? fa.attL : fa.attR, aR = gkBottom ? fa.attR : fa.attL;
          items.push('Cánh trái của họ: ' + (theirL.map(function (r) { return r.abbr; }).join(' + ') || '—') + ' · cánh phải: ' + (theirR.map(function (r) { return r.abbr; }).join(' + ') || '—'));
          if (aR >= 2 && aR > aL) items.push('⚠️ Họ dồn quân ' + b('cánh phải') + ' (đánh vào cánh TRÁI của bạn) → hậu vệ trái nên là Defensive Full Back, cân nhắc kèm người (Player) cầu thủ chạy cánh của họ; có khoảng trống sau lưng hậu vệ phải của họ để phản công bên đó.');
          else if (aL >= 2 && aL > aR) items.push('⚠️ Họ dồn quân ' + b('cánh trái') + ' (đánh vào cánh PHẢI của bạn) → hậu vệ phải nên là Defensive Full Back, phản công vào khoảng trống bên cánh trái của họ.');
          var iwb = roles.filter(function (r) { return r.abbr === 'IWB' || r.abbr === 'IFB'; });
          if (iwb.length) items.push('Họ có ' + iwb.map(function (r) { return r.abbr; }).join('/') + ' (bó vào giữa) → cánh đó của họ trống khi họ tấn công: đặt cầu thủ chạy cánh nhanh bên đó.');
          var ap = roles.filter(function (r) { return /^(AP|DLP|RP)$/.test(r.abbr); });
          if (ap.length) items.push('Cầu thủ kiến thiết ' + ap.map(function (r) { return r.abbr; }).join('/') + ' → giao tiền vệ phòng ngự kèm người (Marking: Player).');
          s.tactic.opp.roles = roles.map(function (r) { return r.abbr; });
        } else {
          s.tactic.our.roles = roles.map(function (r) { return r.abbr; });
          var wide = fa.L.length + fa.R.length;
          if (/wing play/i.test(s.tactic.our.style || '') && fa.L.concat(fa.R).filter(function (r) { return /^(W|WB|IF|IW)$/.test(r.abbr); }).length < 2) items.push('⚠️ Phong cách Wing Play nhưng ít vai trò chạy cánh trên sân.');
          var sym = ['W', 'WB', 'FB', 'IF', 'IW', 'IWB', 'DFB', 'IFB'].some(function (a) {
            var l = fa.L.some(function (r) { return r.abbr === a; }), r = fa.R.some(function (r) { return r.abbr === a; });
            return l && r;
          });
          if (sym) items.push('💡 Hai cánh đang giống hệt nhau. Không bắt buộc đối xứng: ví dụ một bên Winger tạt bóng, bên kia Inside Forward bó vào; một hậu vệ dâng (WB), một hậu vệ thủ (FB/DFB) để giữ cân bằng.');
          var cds = roles.filter(function (r) { return r.role.group === 'CD'; });
          if (cds.length === 2 && cds[0].abbr === cds[1].abbr) items.push('💡 Hai trung vệ cùng vai trò: cân nhắc một Central Defender (thủ, không chiến) + một Ball Playing Defender (chuyền) nếu có người hợp.');
        }
        FM.save();
        cards.push(card(opp ? 'Đội hình đối thủ' : 'Đội hình của bạn', 'info', items));
      }
      if (!cards.length) cards.push(card('Chiến thuật', 'info', ['Mở tab Shape, Defence, Attack hoặc Formation rồi bấm 📷.']));
      return { title: opp ? 'Chiến thuật đối thủ' : 'Chiến thuật của bạn', cards: cards };
    }
  });

  // ---------------------------------------------------------------- substitutions screen
  screen({
    id: 'subs', vi: 'Thay người',
    detect: function (d) { return d.has('substitutions') && (d.has('confirm') || d.has('cancel') || d.lines.some(function (l) { return l.cy < 0.16 && l.cx < 0.3 && /^substitutions$/i.test(l.t.trim()); })); },
    run: function (d, ctx) { return matchRun(d, 'subs', ctx); }
  });

  // ---------------------------------------------------------------- in-match (any panel)
  function isMatch(d) {
    var t = d.words.filter(function (w) { return w.cy < 0.07 && w.cx < 0.2 && (/^\d{1,3}:\d{2}$/.test(w.t.trim()) || /^(FT|HT|AET)$/.test(w.t.trim())); })[0];
    if (!t) return false;
    if (d.has('post-match hub')) return false;
    var nm = d.words.filter(function (w) { return w.cy < 0.07 && w.cx < 0.5 && w.cx > t.cx && /[A-Za-z]{3,}/.test(w.t); });
    var dg = d.words.filter(function (w) { return w.cy < 0.07 && w.cx < 0.5 && /^\d{1,2}$/.test(w.t.trim()); });
    return nm.length >= 1 && (dg.length >= 2 || /\d\/\d|balanced|counter|attacking|defensive|control|contain|overload/.test(d.text));
  }
  screen({
    id: 'match', vi: 'Trong trận',
    detect: function (d) { return isMatch(d); },
    run: function (d, ctx) { return matchRun(d, 'match', ctx); }
  });

  var STAT_LABELS = ['Team Rating', 'Possession', 'Shots on Target', 'Shots', 'Passes Completed', 'Passes Attempted', 'Shots Blocked',
    'Crosses Completed', 'Crosses Attempted', 'Long Range Shots', 'Clear Cut Chances', 'Headers Won', 'Dribbles', 'Tackles Won',
    'Interceptions', 'Mistakes', 'Fouls', 'Corners', 'Offsides'];

  function teamDiff(a, b) {
    if (!a || !b || a === '?' || b === '?') return false;
    return !(sameClub(a, b) || labelIsClub(a, b) || labelIsClub(b, a));
  }
  function matchRun(d, kind, ctx) {
    var s = FM.load();
    var m = s.match = s.match || {};
    var top = d.words.filter(function (w) { return w.cy < 0.07 && w.cx < 0.5; }).sort(function (a, b) { return a.b[0] - b.b[0]; });
    var tm = top.filter(function (w) { return /^\d{1,3}:\d{2}$/.test(w.t.trim()) || /^(FT|HT|AET)$/i.test(w.t.trim()); })[0];
    var tt = tm ? tm.t.trim().toUpperCase() : null;
    var newMin = tt === 'FT' ? 90 : tt === 'AET' ? 120 : tt === 'HT' ? 45 : tt ? int(tt.split(':')[0]) : null;
    // scoreboard: <home> <hg> <ag> <away>, read by position so a misread label or "+2" (added time) can't shift it
    var tmR = tm ? tm.b[2] : 0.05;
    var zone = top.filter(function (w) { return w !== tm && w.cx > tmR && w.cx < 0.47; });
    var hg = null, ag = null, mid = null;
    // a digit token, tolerating stray marks from styled scoreboards ("1/", "-1"); "+2" is added time, not a score
    var dnum = function (w) { var t = w.t.trim(); if (/^\+/.test(t) || t.length > 3) return null; var c = t.replace(/[^0-9]/g, ''); return /^\d{1,2}$/.test(c) && /^[^A-Za-z]*$/.test(t) ? int(c) : null; };
    var digs = zone.filter(function (w) { return dnum(w) != null; }).sort(function (a, b) { return a.cx - b.cx; });
    var alpha = zone.filter(function (w) { return /[A-Za-zÀ-ÿ]{3,}/.test(w.t); }).sort(function (a, b) { return a.cx - b.cx; });
    var pair = zone.filter(function (w) { return /^\d{1,2}\s*[-–:]\s*\d{1,2}$|^\d{1,2}\s+\d{1,2}$/.test(w.t.trim()); })[0];
    if (pair) { var pn = pair.t.match(/\d+/g); hg = int(pn[0]); ag = int(pn[1]); mid = pair.cx; }
    else {
      // the score is the digit right after the home label and the digit right before the away label;
      // anything in between (a competition logo misread as a digit) is ignored
      var L = alpha[0], Rr = alpha.length > 1 ? alpha[alpha.length - 1] : null;
      var inner = digs.filter(function (w) { return (!L || w.cx > L.cx) && (!Rr || w.cx < Rr.cx); });
      if (L && Rr && L !== Rr && inner.length >= 2) { var a1 = inner[0], a2 = inner[inner.length - 1]; hg = dnum(a1); ag = dnum(a2); mid = (a1.cx + a2.cx) / 2; }
      else if (digs.length >= 2) {
        var d1 = digs[0], d2 = digs[digs.length - 1];   // outer two: a logo between them is not a score
        hg = dnum(d1); ag = dnum(d2); mid = (d1.cx + d2.cx) / 2;
      } else if (digs.length === 1 && digs[0].t.trim().length === 2 && /^\d\d$/.test(digs[0].t.trim())) { var dd = digs[0].t.trim(); hg = int(dd[0]); ag = int(dd[1]); mid = digs[0].cx; }
      else if (!digs.length) {
        // "1@1" / "131": both scores glued to a logo read as one token
        var gl = zone.filter(function (w) { return /^\d[^A-Za-z0-9]?\d?[^A-Za-z0-9]?\d$/.test(w.t.trim()) && w.t.trim().length === 3; })[0];
        if (gl) { var gt = gl.t.trim(); hg = int(gt[0]); ag = int(gt[2]); mid = gl.cx; }
      }
    }
    if (mid == null) mid = (tmR + 0.47) / 2;
    var label = function (side) {
      return zone.filter(function (w) { return (side ? w.cx > mid : w.cx < mid) && /[A-Za-zÀ-ÿ]{3,}/.test(w.t); })
        .map(function (w) { return w.t.replace(/[^A-Za-zÀ-ÿ'.\- ]/g, '').trim(); }).filter(Boolean).join(' ') || null;
    };
    var home = label(false), away = label(true);
    // a new match: clock went backwards, the previous one ended, teams changed, or it is hours old
    var isEnd = tt === 'FT' || tt === 'AET';
    var fresh = (m.at && Date.now() - m.at > 3 * 3600e3) ||
      (newMin != null && m.minute != null && !isEnd && newMin < m.minute - 5) ||
      (m.final && newMin != null && !isEnd && newMin < 80) ||
      teamDiff(home, m.home) || teamDiff(away, m.away);
    if (fresh) m = s.match = {};
    if (tt) {
      if (isEnd) m.final = true;
      else m.final = false;
      m.minute = newMin;
    }
    if (home) m.home = home;
    if (away) m.away = away;
    if (hg != null) { m.ocrHg = hg; m.ocrAg = ag; }
    // a hand-fixed score holds only while the app keeps reading the same (wrong) score it read when you fixed it;
    // as soon as the reading changes (a goal), the app follows its own reading again
    if (m.manual && hg != null && (m.manual.from == null || hg !== m.manual.from[0] || ag !== m.manual.from[1])) delete m.manual;
    if (m.manual) { m.hg = m.manual.hg; m.ag = m.manual.ag; }
    else if (hg != null) { m.hg = hg; m.ag = ag; m.scoreMin = m.minute; }
    var opp = s.prematch && s.prematch.opp;
    var hc = labelIsClub(m.home || '', s.club), ac = labelIsClub(m.away || '', s.club);
    if (hc && !ac) m.weAreHome = true;
    else if (ac && !hc) m.weAreHome = false;
    else if (opp && m.home && labelIsClub(m.home, opp)) m.weAreHome = false;
    else if (opp && m.away && labelIsClub(m.away, opp)) m.weAreHome = true;
    var subs = d.text.match(/(\d{1,2})\/(\d{1,2})/);
    if (subs) m.subs = subs[1] + '/' + subs[2];
    var ment = d.lines.filter(function (l) { return l.b[1] > 0.9 && /contain|defensive|counter|balanced|control|attacking|overload/i.test(l.t); })[0];
    if (ment) m.mentality = (ment.t.match(/contain|defensive|counter|balanced|control|attacking|overload/i) || [])[0];
    // team stats
    var stats = {};
    STAT_LABELS.forEach(function (lab) {
      d.findWords(lab).forEach(function (w) {
        if (lab === 'Shots' && d.findWords('Shots on Target').some(function (o) { return o.line === w.line; })) return;
        if (lab === 'Shots' && /blocked|long range/i.test(w.line.t)) return;
        if (lab === 'Mistakes' && /lead to/i.test(w.line.t)) return;
        var L = d.leftOf(w, 0.2, function (x) { return /^\d+(\.\d)?%?$/.test(x.t.trim()); })[0];
        var R = d.rightOf(w, 0.2, function (x) { return /^\d+(\.\d)?%?$/.test(x.t.trim()); })[0];
        if (L && R) stats[lab] = [num(L.t), num(R.t)];
      });
    });
    if (kind !== 'subs' && Object.keys(stats).length >= 2) m.stats = stats;
    // player rows: Substitutions screen = our XI (left) + our bench (right); otherwise a table with Con header or lineups
    var sub = kind === 'subs' ? readSubs(d, ctx) : null;
    if (sub && sub.pitch.length >= 6) { m.ourXI = sub.pitch; if (sub.bench.length >= 3 || !m.bench) m.bench = sub.bench; m.benchHidden = sub.bench.length < 3; m.xiMin = m.minute; }
    var players = sub ? [] : readMatchPlayers(d);
    if (players.length) {
      var ours = players.filter(function (r) { return ourName(r.name); });
      if (ours.length >= Math.min(3, players.length) * 0.5) m.ourXI = ours;
      else if (players.length >= 5) m.oppXI = players;
    }
    m.at = Date.now();
    FM.save();
    return { title: 'Trong trận' + (m.minute != null ? ' ' + m.minute + "'" : ''), cards: matchAdvice(m, d, kind) };
  }
  function s0club() { return FM.load().club || null; }
  var SUB_POS = /^(GK|D[LRC]|WB[LR]|DMC?|M[LRC]|AM[LRC]|F[LRC]|ST|MCC)$/i;
  /** Substitutions screen: left column = our players on the pitch, right column = our bench. */
  function readSubs(d, ctx) {
    var asp = d.raw && d.raw.w && d.raw.h ? d.raw.w / d.raw.h : 2.17;
    var rows = [];
    d.words.filter(function (w) { return w.cy > 0.15 && w.cy < 0.97 && SUB_POS.test(w.t.trim()); }).forEach(function (pw) {
      var pos = pw.t.trim().toUpperCase(); if (pos === 'MCC') pos = 'MC';
      // name: rest of the same OCR line, or the next line to the right on the same row
      var rest = pw.line && pw.line.w ? pw.line.w.filter(function (w) { return w.b[0] > pw.b[2]; }).map(function (w) { return w.t; }).join(' ') : '';
      var nm = /[A-Z]{3,}/.test(rest) ? rest : null;
      if (!nm) {
        var nl = d.lines.filter(function (l) { return l !== pw.line && FM.sameRow(l, pw, 0.8) && l.b[0] > pw.b[2] && l.b[0] < pw.b[2] + 0.12 && /[A-Z]{3,}/.test(l.t); })
          .sort(function (a, b) { return a.b[0] - b.b[0]; })[0];
        if (nl) nm = nl.t;
      }
      if (!nm) return;
      nm = nm.replace(/\|/g, 'I').replace(/[^A-Za-zÀ-ÿ,'\- .]/g, '').replace(/\s+/g, ' ').trim();
      if (!/[A-Za-z]{3,}/.test(nm)) return;
      rows.push({ name: nm, pos: pos, pw: pw, side: pw.cx < 0.5 ? 0 : 1 });
    });
    var off = function (pw, hUnits) { return pw.cx + hUnits / asp; };
    var rects = [];
    rows.forEach(function (r) {
      var pw = r.pw, y0 = pw.cy - 0.022, y1 = pw.cy + 0.022;
      rects.push([pw.b[0] - 0.03, y0, pw.b[0] - 0.004, y1]);                 // yellow/red card
      rects.push([off(pw, 0.588), y0 - 0.006, off(pw, 0.628), y1 + 0.006]);     // condition ring
      rects.push([off(pw, 0.665), y0, off(pw, 0.695), y1]);                      // rating box
    });
    var smp = null;
    if (ctx && ctx.sample && rects.length) { try { smp = ctx.sample(rects); } catch (e) { smp = null; } }
    var pitch = [], bench = [];
    rows.forEach(function (r, i) {
      var pw = r.pw, o = { name: FM.titleCase(r.name.indexOf(',') > 0 ? r.name.split(',')[0] : r.name), raw: r.name, pos: r.pos, key: FM.pkey(r.name) };
      var dg = d.words.filter(function (w) { return FM.sameRow(w, pw, 0.8) && w.cx > off(pw, 0.58) && w.cx < off(pw, 0.8) && /^\d{1,2}$/.test(w.t.trim()) && int(w.t) >= 1 && int(w.t) <= 10; })[0];
      if (dg && r.side === 0) o.rating = int(dg.t);
      if (smp && smp[i * 3]) {
        var c = smp[i * 3], ring = smp[i * 3 + 1], rb = smp[i * 3 + 2];
        if (c[0] - c[2] > 55 && c[1] - c[2] > 45) o.yellow = true;
        else if (c[6] > 250) o.red = true;
        o.fresh = ring[7] > 80 || ring[1] - ring[0] >= 20;
        if (r.side === 0 && rb[7] > 400) o.good = true;   // bright green box = rating 8+
        if (o.good && o.rating != null && o.rating < 8) o.rating = null;
      }
      var p = FM.player(r.name, true);
      if (p) { FM.markOurs(p); p.club = s0club(); if (!p.pos) p.pos = r.pos; if (!p.areas || !Object.keys(p.areas).length) p.areas = posAreas(r.pos === 'FC' ? 'ST' : r.pos); }
      (r.side === 0 ? pitch : bench).push(o);
    });
    FM.save();
    return { pitch: pitch, bench: bench };
  }
  function ourName(n) {
    var k = FM.pkey(n), s = FM.load();
    var p = s.players[k];
    return p && p.ours !== false && !p.target;
  }
  function readMatchPlayers(d) {
    var out = [];
    var con = d.findWords('Con')[0];
    var nameWords = d.lines.filter(function (l) { return /^[A-Z][A-Z'\-]{2,}(\s[A-Z][A-Z'\-]+)*(\s\(C\))?\.?\.?$/.test(l.t.trim().replace(/\.\.$/, '')) && l.b[1] > 0.08 && l.b[1] < 0.93; });
    nameWords.forEach(function (l) {
      var nm = l.t.replace(/\(C\)|\.\./g, '').trim();
      if (/^(GK|DR|DL|DC|DMC|MC|AML|AMR|AMC|FR|FL|FC|ST|PLAY|SWA|CHA|PAUSE|RESUME)$/.test(nm)) return;
      var nums = d.rightOf(l, 0.9, function (w) { return /^\d{1,3}$/.test(w.t.trim()); });
      var cond = null, rating = null;
      if (con) {
        var c = nums.filter(function (w) { return Math.abs(w.cx - con.cx) < 0.04; })[0];
        if (c) cond = int(c.t);
      } else {
        var c2 = nums.filter(function (w) { var v = int(w.t); return v >= 30 && v <= 100; })[0];
        if (c2) cond = int(c2.t);
      }
      var mood = d.lines.filter(function (o) { return FM.sameRow(o, l, 1.2) && /lacking confidence|nervous|frustrated|composed|motivated|focused|determined|fired up|switched off|complacent|angry/i.test(o.t); })[0];
      var pos = d.leftOf(l, 0.12, function (w) { return /^(GK|D[LRC]|WB[LR]|DMC?|M[LRC]|AM[LRC]|F[LRC]|ST)$/.test(w.t.trim()); })[0];
      out.push({ name: nm, cond: cond, mood: mood ? (mood.t.match(/lacking confidence|nervous|frustrated|composed|motivated|focused|determined|fired up|switched off|complacent|angry/i) || [])[0] : null, pos: pos ? pos.t.trim() : null, x: l.cx });
    });
    // lineup screen lists both teams side by side: keep the side that has our players
    var left = out.filter(function (r) { return r.x < 0.45; }), right = out.filter(function (r) { return r.x >= 0.45; });
    if (left.length >= 5 && right.length >= 5) {
      var lo = left.filter(function (r) { return ourName(r.name); }).length, ro = right.filter(function (r) { return ourName(r.name); }).length;
      var ours = ro >= lo ? right : left, theirs = ro >= lo ? left : right;
      var s = FM.load(); s.match.oppXI = theirs;
      return ours;
    }
    return out;
  }
  function benchFor(pos) {
    var s = FM.load();
    var inXI = ((s.match || {}).ourXI || []).map(function (r) { return FM.pkey(r.name); });
    var inj = (s.medical || {}).injuries || {};
    var want = posAreas(pos || '');
    return FM.ourPlayers().filter(function (p) {
      if (inXI.indexOf(p.key) >= 0 || inj[p.key] || p.loanOut || !p.areas) return false;
      return Object.keys(want).some(function (a) { return p.areas[a]; });
    });
  }
  var GRP = { GK: 'G', DC: 'D', DL: 'D', DR: 'D', WBL: 'D', WBR: 'D', DM: 'M', DMC: 'M', MC: 'M', ML: 'W', MR: 'W', AML: 'W', AMR: 'W', AMC: 'A', FC: 'A', ST: 'A', FL: 'A', FR: 'A' };
  function areaOf(pos) { pos = (pos || '').toUpperCase(); return pos === 'DMC' ? 'DM' : pos === 'FC' || pos === 'FL' || pos === 'FR' ? 'ST' : pos; }
  /** who to take off (left column) and who to bring on (bench, right column) */
  function subsPlan(m, xi, risk, min, gf, ga) {
    var s = FM.load(), out = [];
    var diff = gf != null ? gf - ga : 0, lead = gf != null && diff > 0 && min >= 65, chase = gf != null && diff < 0 && min >= 55;
    var left = m.subs ? int(String(m.subs).split('/')[0]) : 5;
    var cand = xi.map(function (r) {
      var g = GRP[r.pos] || '?', why = [], sc = 0;
      if (g === 'G') return null;
      if (r.red) return null;
      if (r.yellow) { sc += (g === 'D' || g === 'M') ? 2.5 : 1.5; why.push('đã có thẻ vàng'); }
      if (r.rating != null && r.rating <= 6) { sc += 2; why.push('điểm ' + r.rating); }
      else if (r.rating === 7) sc += 0.4;
      if (r.good) sc -= 1.5;
      if (!r.fresh && min >= 60) { sc += 0.6; }
      var rk = risk[r.key];
      if (rk && /at risk|high/i.test(rk.a || '')) { sc += 2.5; why.push('"At risk" chấn thương'); }
      if (lead && (g === 'A' || g === 'W')) { sc += 0.6; }
      if (chase && g === 'D') { sc += 0.6; }
      if (min < 55 && !r.yellow && !(rk && /at risk/i.test(rk.a || ''))) sc -= 1;
      if (!why.length && !r.fresh && min >= 60) why.push('đã xuống sức');
      return { r: r, g: g, sc: sc, why: why };
    }).filter(function (c) { return c && c.sc >= 1.8; }).sort(function (a, b) { return b.sc - a.sc; });
    var used = {};
    var pick = function (c) {
      var want = areaOf(c.r.pos), g = c.g;
      // chasing: swap a defender for an attacker; leading: swap an attacker for a holding player
      var alt = chase && g === 'D' ? 'A' : lead && g === 'A' ? 'M' : null;
      var opts = m.bench.filter(function (b) { return !used[b.key] && GRP[b.pos] !== 'G'; }).map(function (b) {
        var bg = GRP[b.pos], v = 0;
        var p = s.players[b.key];
        var av = p && FM.areaValue ? FM.areaValue(p, want) : null;
        if (areaOf(b.pos) === want) v += 3; else if (bg === g) v += 2; else if (alt && bg === alt) v += 2.2; else v -= 2;
        if (b.fresh) v += 1; else v -= 0.5;
        if (av != null) v += av / 10;
        var rk = risk[b.key]; if (rk && /at risk|high/i.test(rk.a || '')) v -= 3;
        return { b: b, v: v, alt: alt && bg === alt && bg !== g, off: areaOf(b.pos) !== want && !(alt && bg === alt) };
      }).sort(function (a, b) { return b.v - a.v; });
      return opts[0] && opts[0].v > 0 ? opts[0] : null;
    };
    cand.slice(0, Math.max(1, Math.min(3, left))).forEach(function (c) {
      var o = pick(c);
      var line = '🔄 Rút ' + b(c.r.name) + ' (' + esc(c.r.pos) + (c.why.length ? ', ' + c.why.join(', ') : '') + ')';
      if (o) { used[o.b.key] = 1; line += ' → vào ' + b(o.b.name) + ' (' + esc(o.b.pos) + ')' + (o.alt ? (chase ? ' để đẩy thêm người lên tấn công' : ' để giữ chặt giữa sân') : o.off ? ' <span class="muted">(lệch vị trí, kéo người khác về ' + esc(c.r.pos) + ' nếu được)</span>' : '') + (o.b.fresh ? '' : ' <span class="muted">(vòng thể lực chưa đầy)</span>') + '.'; }
      else if (m.bench.length) line += ' → dự bị không có người cùng vị trí còn sung sức; đổi vị trí trong đội hình hoặc giữ nguyên.';
      else line += '.';
      out.push(line);
    });
    var stale = m.bench.filter(function (b) { return !b.fresh && b.fresh != null; }).map(function (b) { return b.name; });
    if (stale.length && stale.length < m.bench.length) out.push('<span class="muted">Dự bị có vòng thể lực chưa đầy (thiếu thể lực hoặc nhịp thi đấu): ' + esc(stale.join(', ')) + ', hạn chế tung vào.</span>');
    if (!cand.length) out.push('Chưa ai cần rút: không có thẻ vàng hay điểm thấp' + (min < 60 ? ', chưa tới phút 60' : '') + '. Thay theo kế hoạch tỉ số hoặc người đuối sức.');
    return out;
  }
  function matchAdvice(m, d, kind) {
    var s = FM.load();
    var cards = [];
    var we = m.weAreHome == null ? true : m.weAreHome;
    var gf = we ? m.hg : m.ag, ga = we ? m.ag : m.hg;
    var min = m.minute;
    var head = [];
    if (m.final && gf != null) {
      var res = gf > ga ? 'Thắng' : gf < ga ? 'Thua' : 'Hoà';
      cards.push(card('Hết trận: ' + res + ' ' + gf + '-' + ga, gf >= ga ? 'good' : 'warn', [
        (m.weAreHome == null ? '<span class="muted">(Chưa rõ bạn là đội nào — mở một màn của đội bạn, ví dụ Squad hay Club Finances, rồi bấm 📷 để app biết tên CLB.)</span>' : 'Bạn là đội ' + (we ? 'nhà' : 'khách') + ' (' + esc(s.club || (we ? m.home : m.away)) + ').'),
        'Bấm 📷 ở Post-Match Hub để app phân tích, rồi ở màn Hold Debrief để chọn tông họp đội.'
      ]));
      return cards;
    }
    if (min != null) {
      var sc = gf != null ? ' · tỉ số ' + b(gf + '-' + ga) + (m.scoreMin != null && min - m.scoreMin >= 3 ? ' <span class="muted">(đọc lúc phút ' + m.scoreMin + ')</span>' : '') +
        (m.weAreHome == null ? ' <span class="muted">(chưa rõ bạn là đội nào: mở Club Finances hoặc Pre-Match Hub rồi bấm 📷)</span>' : '') :
        ' · <span class="muted">chưa đọc được tỉ số (chờ lần đọc sau)</span>';
      head.push('Phút ' + b(min) + sc + (m.subs ? ' · thay người ' + m.subs : '') + (m.mentality ? ' · đang ' + esc(m.mentality) : ''));
    }
    // score/time plan
    var plan = [];
    if (min != null && gf != null) {
      var diff = gf - ga;
      if (diff < 0 && min >= 60) plan.push('Đang thua ' + Math.abs(diff) + ' bàn sau phút 60 → tăng lên ' + b(min >= 75 ? 'Overload/Attacking' : 'Attacking') + ', Passing Tempo Fast, Final Third Work Into Box/Early Crosses; thay tiền đạo tươi.');
      else if (diff < 0) plan.push('Đang thua → chưa cần hoảng: thử ' + b('Attacking') + ' nếu đội đang lép vế, giữ cấu trúc nếu chỉ số trận vẫn tốt.');
      else if (diff > 0 && min >= 75) plan.push('Đang dẫn cuối trận → ' + b('Defensive/Contain') + ', Time Wasting Yes, Defensive Line Deep, thay người thủ chắc vào.');
      else if (diff > 0 && min >= 60) plan.push('Đang dẫn → ' + b('Balanced/Counter') + ', đừng dâng quá cao; giữ sức người chủ chốt.');
      else if (diff === 0 && min >= 70) plan.push('Đang hoà phút ' + min + ' → nếu cần thắng, ' + b('Attacking') + ' 15 phút cuối; nếu hoà là đủ, giữ Balanced.');
    }
    if (head.length || plan.length) cards.push(card('Tình hình', 'info', head.concat(plan)));
    if (FM.matchPlanCards) { try { cards = cards.concat(FM.matchPlanCards(m)); } catch (e) {} }
    // stats
    var st = m.stats;
    if (st) {
      var o = function (k) { return st[k] ? (we ? st[k][0] : st[k][1]) : null; }, t = function (k) { return st[k] ? (we ? st[k][1] : st[k][0]) : null; };
      var sa = [];
      if (o('Possession') != null) sa.push('Kiểm soát bóng ' + o('Possession') + '% – ' + t('Possession') + '%, sút ' + (o('Shots') != null ? o('Shots') + '–' + t('Shots') : '?') + ', trúng đích ' + (o('Shots on Target') != null ? o('Shots on Target') + '–' + t('Shots on Target') : '?'));
      if (/wing play/i.test(s.tactic.our.style || '') && o('Crosses Attempted') === 0 && min >= 15) sa.push('⚠️ Wing Play mà chưa có quả tạt nào → sơ đồ thiếu người chạy cánh hoặc Passing Focus chưa chọn Both Flanks.');
      if (t('Shots') != null && t('Shots') >= o('Shots') + 5) sa.push('⚠️ Đối thủ sút nhiều hơn hẳn → lùi Defensive Line, Closing Down Own Half, thêm một tiền vệ phòng ngự.');
      if (o('Possession') != null && o('Possession') < 38) sa.push('Ít bóng → chơi ' + b('Counter') + ', Passing Style Direct để tận dụng ít cơ hội.');
      if (o('Possession') != null && o('Possession') > 62 && o('Shots on Target') != null && o('Shots on Target') <= 1 && min >= 30) sa.push('Cầm bóng nhiều nhưng không tạo cơ hội → Final Third Work Into Box hoặc Through Balls, tăng Passing Tempo.');
      if (t('Clear Cut Chances') >= 2 && t('Clear Cut Chances') > o('Clear Cut Chances')) sa.push('⚠️ Đối thủ có ' + t('Clear Cut Chances') + ' cơ hội rõ rệt → siết hàng thủ.');
      if (sa.length) cards.push(card('Chỉ số trận', 'info', sa));
    }
    // fatigue & mood
    var xi = m.ourXI || [];
    var sub = [];
    var med = s.medical || {}, medFresh = med.updated && Date.now() - med.updated < 24 * 3600e3;
    var risk = medFresh ? (med.risk || {}) : {};
    if (kind === 'subs' && m.bench && xi.length) { sub = subsPlan(m, xi, risk, min, gf, ga); if (m.benchHidden) sub.push('<span class="muted">' + (m.bench.length ? 'Danh sách dự bị bị bảng trợ lý che, app dùng danh sách đọc lần trước.' : 'Bảng trợ lý đang che danh sách dự bị bên phải → kéo bảng sang trái hoặc thu nhỏ rồi bấm 📷 lại để app chọn người vào thay.') + '</span>'); }
    else {
      var tired = xi.filter(function (r) { return r.cond != null && r.cond < (min >= 60 ? 70 : 65); }).sort(function (a, b) { return a.cond - b.cond; });
      tired.forEach(function (r) {
        var bench = benchFor(r.pos || (s.players[FM.pkey(r.name)] || {}).pos);
        sub.push('🔋 ' + b(FM.titleCase(r.name)) + ' thể lực ' + r.cond + '%' + (bench.length ? ' → thay bằng ' + bench.slice(0, 2).map(function (p) { return esc(p.name); }).join(' hoặc ') : '') + '.');
      });
      var lowMood = xi.filter(function (r) { return /lacking confidence|nervous|switched off|frustrated|angry/i.test(r.mood || ''); });
      lowMood.forEach(function (r) { sub.push('😟 ' + b(FM.titleCase(r.name)) + ' đang "' + esc(r.mood) + '" → dễ mắc lỗi; nếu đã có thẻ hoặc chơi kém thì thay.'); });
      xi.forEach(function (r) { var k = FM.pkey(r.name); if (risk[k] && /at risk|high/i.test(risk[k].a || '') && min >= 55) sub.push('⚠️ ' + esc(FM.titleCase(r.name)) + ' đang "At risk" chấn thương (theo Medical Centre hôm nay) → nên thay sớm.'); });
      if (xi.length && min != null && min < 20) {
        var lowStart = xi.filter(function (r) { return r.cond != null && r.cond < 85; });
        if (lowStart.length >= 3) sub.push('Thể lực tụt nhanh từ đầu trận (' + lowStart.length + ' người < 85%) → trời nóng/pressing nhiều: cân nhắc giảm Closing Down, chuẩn bị thay người sớm (phút 55–60).');
      }
    }
    if (sub.length) cards.push(card(kind === 'subs' ? 'Gợi ý thay người' : 'Thay người / thể lực', 'warn', sub));
    // opponent shape from store
    var opp = s.tactic.opp || {};
    if (opp.shape && opp.at && Date.now() - opp.at < 3 * 3600e3) {
      var om = opp.shape['Team Mentality'];
      if (om) cards.push(card('Đối thủ đang đá ' + esc(om), 'info', [
        /control|slow/i.test(om + (opp.shape['Passing Tempo'] || '')) && (s.prematch.weaknesses || []).some(function (w) { return /pace/i.test(w); }) ? 'Họ cầm bóng chậm và yếu tốc độ → nhường bóng, ' + b('Counter') + ' với Passing Style Direct.' : 'Xem tab Chiến thuật đối thủ để có cách khắc chế chi tiết.'
      ]));
    }
    if (kind === 'subs' && !sub.length) cards.push(card('Thay người', 'info', ['Chưa cần thay ai. Thay người khi: thể lực < 70%, tinh thần "Lacking Confidence", đã có thẻ vàng mà hay vào bóng, hoặc cần đổi kế hoạch theo tỉ số.']));
    if (!cards.length) cards.push(card('Trong trận', 'info', ['Mở bảng chỉ số (Stats), đội hình hai đội, hoặc chiến thuật đối thủ rồi bấm 📷 để app phân tích.']));
    return cards;
  }

  // ---------------------------------------------------------------- cross-screen advice (transfer needs)
  function needs() {
    var s = FM.load();
    var out = [];
    var t = s.team || {}, f = t.flags || {};
    FM.ourPlayers().forEach(function (p) {
      if (p.needUpgrade) out.push({ area: (p.areas && Object.keys(p.areas)[0]) || p.pos || '?', why: p.name + ' (' + (p.coachVerdict || 'HLV đánh giá chưa đủ trình độ') + ')', pri: 3, from: p });
    });
    var mine = FM.ourPlayers().filter(function (p) { return p.areas && !p.loanOut; });
    var inj = (s.medical || {}).injuries || {};
    if (mine.length >= 8) {
      var groups = { 'AML/ML': ['AML', 'ML'], 'AMR/MR': ['AMR', 'MR'], DL: ['DL', 'WBL'], DR: ['DR', 'WBR'], DM: ['DM'], MC: ['MC'], ST: ['ST'], GK: ['GK'], DC: ['DC'] };
      Object.keys(groups).forEach(function (g) {
        var ok = mine.filter(function (p) { return !inj[p.key] && groups[g].some(function (a) { return p.areas[a]; }); });
        var need = g === 'DC' ? 3 : 2;
        if (ok.length < need) out.push({ area: g, why: 'chỉ có ' + ok.length + ' người đá được', pri: ok.length === 0 ? 3 : 2 });
      });
    }
    Object.keys(inj).forEach(function (k) {
      if (/month/i.test(inj[k].ret || '')) { var p = s.players[k]; out.push({ area: (p && p.pos) || '?', why: (p ? p.name : k) + ' nghỉ ' + inj[k].ret + ' → mượn người thay', pri: 2, loan: true }); }
    });
    out.sort(function (a, b) { return b.pri - a.pri; });
    return { list: out, flags: f };
  }
  var AREA_ROLE = { GK: 'Goalkeeper', DC: 'Central Defender', DL: 'Full-Back', DR: 'Full-Back', 'AML/ML': 'Winger', 'AMR/MR': 'Winger', AML: 'Winger', AMR: 'Winger', DM: 'Defensive Midfielder', MC: 'Box To Box Midfielder', ST: 'Advanced Forward', AMC: 'Advanced Playmaker' };
  function needsCard() {
    var n = needs();
    if (!n.list.length) return card('Nhu cầu chuyển nhượng', 'info', ['Chưa đủ dữ liệu. Đọc danh sách đội (Club Squad), Team Report, Medical Centre và vài Coach Report để app xác định vị trí cần mua.']);
    return card('Nhu cầu chuyển nhượng', 'warn', n.list.slice(0, 6).map(function (x) { return (x.pri >= 3 ? '🔴 ' : '🟠 ') + b(x.area) + ': ' + esc(x.why); }));
  }
  function briefCards() {
    var s = FM.load(), n = needs(), f = s.finance || {};
    var cards = [needsCard()];
    var flags = n.flags || {};
    var seen = {};
    n.list.slice(0, 3).forEach(function (x) {
      if (seen[x.area]) return; seen[x.area] = 1;
      var role = FM.roleByName(AREA_ROLE[x.area] || '') || null;
      var mins = [];
      if (role) role.attrs.slice(0, 3).forEach(function (k) { mins.push(FM.attrShort(k) + ' ≥ 13'); });
      if (flags.pace && mins.join(' ').indexOf('Pace') < 0 && x.area !== 'GK') mins.push('Pace ≥ 14');
      if (x.area === 'GK') mins = ['Reflexes ≥ 15', 'Communication ≥ 12', 'Handling ≥ 13'];
      var maxVal = f.transferBudget ? Math.min(f.transferBudget * 0.35, 30e6) : null;
      var lines = [
        'Positions: ' + b(x.area.replace('/', ' hoặc ')) + (role ? ' → vai trò ' + b(role.name) : ''),
        'Attributes: ' + esc(mins.join(', ')) + ' (hoặc template from own team)',
        'General: Age ' + (flags.young ? '19–24' : '20–27') + (maxVal ? ' · Value ≤ ' + fm$(maxVal) : '') + (f.maxWage ? ' · Wage ≤ ' + fm$(f.maxWage) : '') + ' · ' + (x.loan ? 'Transfer Status: cho mượn' : 'Interested Only'),
        '<span class="muted">Lý do: ' + esc(x.why) + '</span>'
      ];
      cards.push(card('Yêu cầu tìm: ' + x.area + (x.loan ? ' (mượn)' : ''), 'info', lines));
    });
    return cards;
  }


  // ---------------------------------------------------------------- clubs bidding for one of our players
  function saleRepl(p, areas) {
    var s = FM.load(), inj = (s.medical || {}).injuries || {};
    var mine = areas && Object.keys(areas).length ? areas : (p && p.areas) || {};
    var mineV = null;
    Object.keys(mine).forEach(function (a) { var v = p && FM.areaValue ? FM.areaValue(p, a) : null; if (v != null && (mineV == null || v > mineV)) mineV = v; });
    var list = FM.ourPlayers().filter(function (q) { return q !== p && (!p || q.key !== p.key) && !inj[q.key] && !q.loanOut && q.areas && Object.keys(mine).some(function (a) { return q.areas[a]; }); })
      .map(function (q) {
        var v = null; Object.keys(mine).forEach(function (a) { var x = FM.areaValue ? FM.areaValue(q, a) : null; if (x != null && (v == null || x > v)) v = x; });
        return { q: q, v: v };
      }).sort(function (a, b) { return (b.v || 0) - (a.v || 0); });
    return { list: list, mineV: mineV, areas: mine };
  }
  var POS_WORD = { 'centre-back': 'DC', 'central defender': 'DC', 'left back': 'DL', 'left-back': 'DL', 'right back': 'DR', 'right-back': 'DR', goalkeeper: 'GK',
    'defensive midfielder': 'DM', 'central midfielder': 'MC', 'attacking midfielder': 'AMC', 'left winger': 'AML', 'right winger': 'AMR', winger: 'AML', striker: 'ST', 'centre forward': 'ST', 'centre-forward': 'ST' };
  function posFromWord(t) { t = norm(t || ''); for (var k in POS_WORD) if (t.indexOf(k) >= 0) { var o = {}; o[POS_WORD[k]] = 1; return o; } return {}; }
  function saleFind(name) { var s = FM.load(); s.sales = s.sales || {}; var k = FM.pkey(name); return k ? (s.sales[k] = s.sales[k] || { name: name }) : null; }

  screen({
    id: 'bidnews', vi: 'Có đội hỏi mua cầu thủ',
    detect: function (d) { return /competing bids|bid for|offer for|made an offer|consider any approaches|transfer offer/.test(d.text) && (d.has('respond') || d.has('response needed')); },
    run: function (d) {
      var s = FM.load(), raw = d.lines.map(function (l) { return l.t; }).join(' ');
      var m = raw.match(/for ([A-Z][\wÀ-ÿ.'\- ]+?)'s ([A-Z][\wÀ-ÿ'\-]+(?: [A-Z][\wÀ-ÿ'\-]+)*)/) || raw.match(/(?:bid|offer) for ([A-Z][\wÀ-ÿ'\-]+(?: [A-Z][\wÀ-ÿ'\-]+)*)/);
      var name = m ? (m[2] || m[1]) : ((d.lines.filter(function (l) { return l.cx > 0.7 && /^[A-Z][A-Z'\-]{2,}$/.test(l.t.trim()); })[0] || {}).t || '?');
      var fav = (raw.match(/favours joining ([A-Z][^.]+?)\./) || [])[1];
      var wants = /would like the opportunity to consider|wants to (leave|move|join)|unsettled|eager to/i.test(raw);
      var nb = (raw.match(/(two|three|four|five|\d+) competing bids/i) || [])[1];
      if (nb) nb = { two: 2, three: 3, four: 4, five: 5 }[nb.toLowerCase()] || nb;
      var value = money(d.valueRight('Value', 0.3) || ''), wage = d.valueRight('Wage', 0.3), exp = d.valueRight('Contract Expiry', 0.3);
      var sl = saleFind(name);
      if (sl) Object.assign(sl, { fav: fav || sl.fav, wants: wants || sl.wants, value: value || sl.value, wage: wage || sl.wage, exp: exp || sl.exp, at: Date.now() });
      var gy = d.lines.filter(function (l) { return l.b[0] > 0.65 && l.b[1] < 0.12 && /^20\d\d$/.test(l.t.trim()); })[0]; if (gy) s.gameYear = +gy.t.trim();
      var p = FM.player(name, false) || FM.player(FM.titleCase(String(name).split(' ').pop()), false);
      FM.save();
      var items = [b(name) + (value ? ' (định giá ' + fm$(value) + ')' : '') + ': ' + (nb ? nb + ' đội đang trả giá' : 'có đội trả giá') + (fav ? '; anh ấy thích sang ' + b(fav) : '') + '.'];
      if (wants) items.push('⚠️ Cầu thủ muốn được cân nhắc lời mời → nếu từ chối thẳng, anh ấy có thể buồn và đòi nói chuyện ("Wants to leave"). Khi đó vào nói chuyện, đừng chọn Coerce.');
      if (p && p.status) items.push('Vai trò trong đội: ' + b(p.status) + '.');
      items.push('Bấm ' + b('Respond') + ' để mở màn các lời đề nghị, rồi bấm 📷 để app khuyên bán hay giữ và ra giá bao nhiêu.');
      return { title: 'Có đội hỏi mua ' + name, cards: [card('Có đội hỏi mua ' + name, 'warn', items)] };
    }
  });
  screen({
    id: 'sale', vi: 'Đàm phán bán cầu thủ',
    detect: function (d) { return d.has('reject all offers') || (d.has('offer type') && d.has('status') && d.has('accept') && d.has('team')); },
    run: function (d) {
      var s = FM.load(), raw = d.lines.map(function (l) { return l.t; }).join(' ');
      var below = function (lab) { var w = d.findWords(lab)[0]; if (!w) return null; var l = d.lines.filter(function (x) { return x.b[1] > w.b[1] + 0.01 && x.b[1] < w.b[3] + 0.08 && x.b[0] >= w.b[0] - 0.03 && x.b[0] < w.b[0] + 0.1; }).sort(function (a, b) { return a.b[1] - b.b[1]; })[0]; return l ? l.t.trim() : null; };
      var name = (raw.match(/purchasing ([A-Z][\wÀ-ÿ'\-]+(?: [A-Z][\wÀ-ÿ'\-]+)*)/) || [])[1] ||
        ((d.lines.filter(function (l) { return l.cx < 0.2 && l.cy < 0.35 && /^[A-Z][A-Z'\-]{2,}$/.test(l.t.trim()); })[0] || {}).t || '?');
      var value = money(below('VALUE') || ''), wage = below('WAGE'), exp = below('CONTRACT ENDS'), status = below('SQUAD STATUS'), interest = below('INTEREST');
      var otype = below('OFFER TYPE'), ask = money(below('TRANSFER FEE') || '');
      var pers = d.lines.filter(function (l) { return l.cx < 0.2 && /^(ambitious|determined|professional|loyal|resolute|balanced|fairly \w+|driven|perfectionist|unambitious|temperamental|mercenary|leader|model citizen|casual|light-hearted|spineless|low self-belief|volatile|very ambitious)$/i.test(l.t.trim()); })[0];
      var posw = d.lines.filter(function (l) { return l.cx < 0.2 && /back|keeper|midfield|winger|striker|forward|defender/i.test(l.t); })[0];
      // offer rows under the TEAM header
      var th = d.findWords('TEAM').filter(function (w) { return w.cx > 0.15 && w.cy < 0.4 && /^team$/i.test(w.t.trim()); })[0], box = d.findWords('There are')[0] || d.findWords('interested in')[0];
      var yEnd = box ? box.b[1] : 0.6;
      var offers = [];
      if (th) d.lines.filter(function (l) { return l.b[1] > th.b[3] && l.b[1] < yEnd && l.b[0] > th.b[0] - 0.05 && l.b[0] < th.b[0] + 0.1 && /[A-Za-z]{3,}/.test(l.t) && l.t.length < 40 && !/[.!?]$/.test(l.t.trim()); }).forEach(function (l) {
        var fee = d.lines.filter(function (x) { return FM.sameRow(x, l, 0.8) && /€|£|\$|\d+(\.\d+)?[MK]/.test(x.t) && x.cx > l.cx; })[0];
        var st = d.lines.filter(function (x) { return FM.sameRow(x, l, 0.8) && /active|final offer|withdrawn|rejected|accepted|negotiat|waiting/i.test(x.t); })[0];
        offers.push({ team: l.t.replace(/^[^A-Za-zÀ-ÿ]+/, '').replace(/^[a-z] /, '').trim(), fee: fee ? money(fee.t) : null, st: st ? st.t.trim() : '' });
      });
      var sl = saleFind(name) || {};
      Object.assign(sl, { value: value || sl.value, status: status || sl.status, exp: exp || sl.exp, at: Date.now() });
      var p = FM.player(name, false) || FM.player(String(name).split(' ').pop(), false);
      if (p && status) p.status = status;
      if (p && pers) p.personality = pers.t.trim();
      FM.save();
      var cards = [];
      var best = offers.reduce(function (a, o) { return o.fee && (!a || o.fee > a.fee) ? o : a; }, null);
      var val = value || sl.value;
      var ratio = best && val ? best.fee / val : null;
      var important = /key player|important|first team/i.test(status || '');
      var yearsLeft = exp && s.gameYear ? (+((exp.match(/(\d{4})/) || [])[1]) - s.gameYear) : null;
      var rp = saleRepl(p, p && p.areas && Object.keys(p.areas).length ? p.areas : posFromWord(posw && posw.t));
      var good = rp.list.filter(function (x) { return rp.mineV == null || x.v == null || x.v >= rp.mineV - 1; });
      var fav = sl.fav, favOffer = fav ? offers.filter(function (o) { return labelIsClub(o.team, fav) || sameClub(o.team, fav) || norm(o.team).indexOf(norm(fav).split(' ')[0]) >= 0; })[0] : null;
      var active = offers.filter(function (o) { return /active|negotiat/i.test(o.st); });
      var info = [];
      info.push(b(name) + (status ? ' · ' + esc(status) : '') + (pers ? ' · ' + esc(pers.t.trim()) : '') + (val ? ' · định giá ' + fm$(val) : '') + (wage ? ' · lương ' + esc(wage) : '') + (exp ? ' · hợp đồng tới ' + esc(exp) + (yearsLeft != null ? ' (còn ~' + yearsLeft + ' năm)' : '') : ''));
      offers.forEach(function (o) { info.push('• ' + esc(o.team) + ': ' + (o.fee ? fm$(o.fee) : '?') + (o.st ? ' — ' + esc(o.st) + (/final/i.test(o.st) ? ' (không trả thêm nữa)' : /active/i.test(o.st) ? ' (còn có thể nâng giá)' : '') : '') + (favOffer === o ? ' ⭐ cầu thủ thích đội này' : '')); });
      if (ratio != null) info.push('Giá cao nhất bằng ' + b(Math.round(ratio * 100) + '%') + ' định giá' + (ratio < 1.05 ? ' → chưa có lãi.' : ratio >= 1.4 ? ' → giá rất tốt.' : '.'));
      cards.push(card('Lời đề nghị mua ' + name, 'info', info));
      var rpl = [];
      if (rp.list.length) rpl.push('Người thay cùng vị trí: ' + rp.list.slice(0, 3).map(function (x) { return esc(x.q.name) + (x.v != null && rp.mineV != null ? (x.v >= rp.mineV - 1 ? ' (ngang trình)' : ' (kém hơn)') : ''); }).join(', ') + '.');
      else rpl.push('Chưa thấy ai cùng vị trí trong dữ liệu đội (đọc Tactics → Formation hoặc Club Squad để app biết).');
      // decision
      var adv = [], tone = 'warn';
      var keep = important && good.length < 1 && (ratio == null || ratio < 1.5);
      var target = val ? Math.ceil(val * (important ? 1.35 : 1.2) / 250000) * 250000 : null;
      if (keep) {
        adv.push('👉 ' + b('Giữ lại') + ': là ' + esc(status) + ' mà đội chưa có người thay ngang trình, giá chỉ ' + (ratio ? Math.round(ratio * 100) + '%' : '?') + ' định giá → bấm ' + b('Reject All Offers') + '.');
        adv.push('Sau đó nói chuyện với anh ấy (Talk → hứa vai trò / ' + b('Persuade him to stay') + '), cân nhắc gia hạn hợp đồng. Tránh Coerce' + (/ambitious/i.test(pers ? pers.t : '') ? ' (người Ambitious phản ứng rất xấu)' : '') + '.');
        adv.push('Hoặc nếu vẫn muốn bán: dùng nút ' + b('+') + ' nâng giá lên khoảng ' + b(fm$(target)) + ' và chờ, rồi mua người thay trước.');
      } else if (/auction/i.test(otype || '') && active.length && target) {
        adv.push('👉 ' + b('Đừng bấm Accept vội') + ': đang Auction và ' + esc(active.map(function (o) { return o.team; }).join(', ')) + ' còn Active → bấm ' + b('+') + ' nâng giá lên khoảng ' + b(fm$(target)) + ' để các đội đua nhau.');
        if (favOffer && /final/i.test(favOffer.st)) adv.push('Nếu họ không theo: bán cho ' + b(favOffer.team) + ' (đội cầu thủ thích, ' + fm$(favOffer.fee) + ') → đàm phán cá nhân nhanh, cầu thủ vui.');
        if (important) adv.push('Là ' + esc(status) + ' → chỉ bán khi đã có người thay' + (good.length ? ' (' + esc(good[0].q.name) + ' đá được)' : '') + '.');
      } else if (ratio != null && ratio >= 1.15) {
        adv.push('👉 ' + b('Có thể bán') + ': giá ' + Math.round(ratio * 100) + '% định giá' + (good.length ? ', đã có ' + esc(good[0].q.name) + ' thay' : '') + ' → Accept' + (favOffer ? ' lời của ' + b(favOffer.team) : '') + '.');
        tone = 'good';
      } else {
        adv.push('👉 Giá chưa cao' + (target ? ' → nâng lên khoảng ' + b(fm$(target)) + ' bằng nút +' : '') + '. Nếu chỉ còn Final Offer và cầu thủ muốn đi, bán cho ' + (favOffer ? b(favOffer.team) : 'đội anh ấy thích') + ' để tránh mâu thuẫn.');
      }
      if (sl.wants) adv.push('<span class="muted">Cầu thủ đã nói muốn cân nhắc lời mời: giữ lại thì tinh thần có thể giảm vài tuần.</span>');
      if (yearsLeft != null && yearsLeft <= 1) adv.push('Hợp đồng còn ≤ 1 năm → giá trị sẽ tụt, mùa sau có thể ra đi tự do: nên bán bây giờ hoặc gia hạn ngay.');
      cards.push(card('Nên làm gì', tone, adv.concat(rpl)));
      return { title: 'Bán ' + name + '?', cards: cards };
    }
  });
  // must win over the buy-side 'transfer' screen, which also has Offer Type / Transfer Fee
  (function () { var a = S.pop(), bn = S.pop(); S.unshift(a); S.unshift(bn); })();


  // ---------------------------------------------------------------- squad refresh (players sold / released / new)
  /** hand-corrected score (ours, theirs) for the current match; null clears it */
  FM.setScore = function (gf, ga) {
    var s = FM.load(), m = s.match = s.match || {};
    if (gf == null) { delete m.manual; if (m.ocrHg != null) { m.hg = m.ocrHg; m.ag = m.ocrAg; } FM.save(); return; }
    gf = Math.max(0, Math.min(30, gf | 0)); ga = Math.max(0, Math.min(30, ga | 0));
    var we = m.weAreHome !== false;
    m.manual = { hg: we ? gf : ga, ag: we ? ga : gf, at: Date.now(), from: m.ocrHg != null ? [m.ocrHg, m.ocrAg] : null };
    m.hg = m.manual.hg; m.ag = m.manual.ag; m.scoreMin = m.minute; m.at = Date.now();
    FM.save();
  };
  FM.scoreState = function () {
    var m = FM.load().match || {}; if (m.hg == null && m.minute == null) return null;
    var we = m.weAreHome !== false;
    return { gf: m.hg == null ? 0 : (we ? m.hg : m.ag), ga: m.ag == null ? 0 : (we ? m.ag : m.hg), manual: !!m.manual, known: m.hg != null, weKnown: m.weAreHome != null,
      ocr: m.ocrHg != null ? (we ? m.ocrHg + '-' + m.ocrAg : m.ocrAg + '-' + m.ocrHg) : null };
  };
  FM.rosterStart = function () { var s = FM.load(); s.roster = { at: Date.now(), seen: {} }; FM.save(); };
  FM.rosterCancel = function () { var s = FM.load(); delete s.roster; FM.save(); };
  FM.rosterState = function () {
    var s = FM.load(); if (!s.roster || !s.roster.at) return null;
    var ours = FM.ourPlayers().filter(function (p) { return !p.loanOut; });
    var seen = ours.filter(function (p) { return s.roster.seen[p.key]; });
    return { since: s.roster.at, seen: seen, unseen: ours.filter(function (p) { return !s.roster.seen[p.key]; }) };
  };
  FM.rosterFinish = function () {
    var st = FM.rosterState(); if (!st) return [];
    var s = FM.load();
    if (st.seen.length < 11) return null;   // too few read to trust
    st.unseen.forEach(function (p) { p.ours = false; p.club = null; p.leftAt = Date.now(); });
    delete s.roster;
    addLog(s, 'Cập nhật đội: ' + st.seen.length + ' người còn trong đội' + (st.unseen.length ? ', bỏ ' + st.unseen.map(function (p) { return p.name; }).join(', ') : ''));
    FM.save();
    return st.unseen;
  };
  /** "X has completed his move to Y" / "X has joined Y": one of ours left */
  function departures(d) {
    var s = FM.load(), raw = d.lines.map(function (l) { return l.t; }).join(' ');
    var re = /([A-Z][\wÀ-ÿ'\-]+(?: [A-Z][\wÀ-ÿ'\-]+){0,2}) (?:has )?(?:completed (?:his|a) (?:permanent )?(?:move|transfer) to|joined|signed for|moved to) ([A-Z][\wÀ-ÿ'\-]+(?: [A-Z][\wÀ-ÿ'\-&]+){0,3})/g, m, out = [];
    while ((m = re.exec(raw))) {
      var p = FM.player(m[1], false) || FM.player(m[1].split(' ').pop(), false);
      if (p && p.ours && s.club && !sameClub(m[2], s.club) && !labelIsClub(m[2], s.club) && !/loan/i.test(raw.slice(Math.max(0, m.index - 30), m.index + m[0].length + 30))) {
        p.ours = false; p.club = m[2]; p.leftAt = Date.now(); out.push(p.name + ' → ' + m[2]);
      }
    }
    if (out.length) { addLog(s, 'Rời đội: ' + out.join(', ')); FM.save(); }
    return out;
  }

  // ================================================================ dispatcher
  function analyze(ocr, ctx) {
    var d = new FM.Doc(ocr);
    if (!d.lines.length) return { id: 'none', title: 'Không đọc được chữ', cards: [card('Không thấy chữ trên màn hình', 'warn', ['Thử lại khi màn hình game đã hiện đầy đủ.'])] };
    var left = [];
    try { left = departures(d); } catch (e) { left = []; }
    var extra = function (r) {
      if (left.length) r.cards.unshift(card('👋 Rời đội', 'warn', [esc(left.join(', ')) + ' → đã bỏ khỏi đội bạn; tab Chiến thuật tự xếp lại đội hình.']));
      var rs = FM.rosterState();
      if (rs) r.cards.unshift(card('🔄 Đang cập nhật đội', 'info', ['Đã thấy ' + rs.seen.length + ' cầu thủ' + (rs.unseen.length ? ', chưa thấy ' + rs.unseen.length + ': ' + esc(rs.unseen.slice(0, 8).map(function (p) { return p.name; }).join(', ')) + (rs.unseen.length > 8 ? '…' : '') : '') + '.', 'Lướt tiếp danh sách và bấm 📷; xong thì vào tab Chiến thuật bấm "Xong cập nhật".']));
      return r;
    };
    for (var i = 0; i < S.length; i++) {
      var sc = S[i];
      var ok = false;
      try { ok = sc.detect(d); } catch (e) { ok = false; }
      if (!ok) continue;
      try {
        var r = sc.run(d, ctx || {});
        r.id = sc.id; r.screen = sc.vi;
        var s0 = FM.load();
        if (s0.clubChanged && Date.now() - s0.clubChanged.at < 15000 ) {
          r.cards.unshift(card('🔁 Đã chuyển sang ' + s0.clubChanged.to, 'warn', s0.clubChanged.restored ?
            ['Bạn quay lại save ' + esc(s0.clubChanged.to) + ' → app khôi phục dữ liệu đã lưu của đội này. Dữ liệu ' + esc(s0.clubChanged.from) + ' vẫn được giữ riêng.'] :
            ['App thấy bạn đang dẫn ' + esc(s0.clubChanged.to) + ' (trước đó: ' + esc(s0.clubChanged.from) + '). Dữ liệu đội cũ được cất riêng, quay lại save cũ sẽ tự khôi phục.', 'Đọc lại cho đội mới: Tactics → Formation (danh sách cầu thủ), Set Pieces → Takers, Club Finances, Medical Centre.', 'Nhận nhầm? Vào tab Save/Load.'].concat(s0.clubChanged.dropped ? ['Đủ 10 slot nên dữ liệu ' + esc(s0.clubChanged.dropped) + ' (lâu không dùng nhất) đã bị thay.'] : [])));
          s0.clubChanged = null; FM.save();
        }
        var s = FM.load(); addLog(s, sc.vi + (r.title ? ': ' + r.title : '')); FM.save();
        return extra(r);
      } catch (e) {
        return { id: sc.id, screen: sc.vi, title: sc.vi, cards: [card('Lỗi khi phân tích', 'bad', [esc(String(e && e.stack || e))])] };
      }
    }
    // unknown: still learn the club name and attributes if present
    var a = FM.parseAttributes(d);
    if (left.length) return extra({ id: 'departure', screen: 'Tin chuyển nhượng', title: 'Rời đội', cards: [] });
    return { id: 'unknown', title: 'Chưa nhận ra màn hình này', cards: [card('Màn hình chưa hỗ trợ', 'info', [
      'App nhận ra: hồ sơ cầu thủ, danh sách đội, Team Report, Medical Centre, trước trận, trong trận, chiến thuật hai đội, thay người, họp sau trận, nói chuyện, tập luyện, Coach/Scout Report, trả giá, đàm phán lương, tài chính, bộ lọc tìm người.',
      Object.keys(a).length ? 'Đọc được ' + Object.keys(a).length + ' chỉ số nhưng không rõ của ai.' : null
    ])] };
  }

  Object.assign(FM, {
    analyze: analyze, screens: S, profileCards: profileCards, squadCoverageCard: squadCoverageCard, needsCard: needsCard,
    briefCards: briefCards, transferVerdict: transferVerdict, trainingAdvice: trainingAdvice, posAreas: posAreas, card: card,
    styleFormationMismatch: styleFormationMismatch, needs: needs
  });
})(FM);
