/* Trợ lý FM26 — lõi: tiện ích văn bản, tài liệu OCR, bảng vai trò, kho dữ liệu.
   Chạy được cả trong WebView lẫn node (để kiểm thử). */
var FM = (typeof module !== 'undefined' && module.exports) ? module.exports : (window.FM = {});

(function (FM) {
  'use strict';

  // ---------------------------------------------------------------- text utils
  function norm(s) {
    return String(s == null ? '' : s)
      .normalize('NFD').replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[’`´]/g, "'")
      .replace(/[^a-z0-9€%'.,:/+\- ]+/g, ' ')
      .replace(/\s+/g, ' ').trim();
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }
  function cap(s) { s = String(s || ''); return s.charAt(0).toUpperCase() + s.slice(1); }
  function titleCase(s) {
    return String(s || '').toLowerCase().replace(/(^|[\s\-'])([a-zÀ-ɏ])/g, function (m, a, b) { return a + b.toUpperCase(); });
  }

  /** "€1.9M" → 1900000, "€17.25K" → 17250, "€100,958,000" → 100958000, "€600K (p/w)" → 600000 */
  function money(s) {
    if (s == null) return null;
    var t = String(s).replace(/\s/g, '').replace(/[Oo](?=\d)/g, '0');
    var m = t.match(/(-?)€?(\d[\d,]*(?:\.\d+)?)([kKmMbB]?)/);
    if (!m) return null;
    var v = parseFloat(m[2].replace(/,/g, ''));
    if (isNaN(v)) return null;
    var u = m[3].toLowerCase();
    if (u === 'k') v *= 1e3; else if (u === 'm') v *= 1e6; else if (u === 'b') v *= 1e9;
    return m[1] ? -v : v;
  }
  function fmtMoney(v) {
    if (v == null || isNaN(v)) return '?';
    var a = Math.abs(v), s = v < 0 ? '-' : '';
    if (a >= 1e6) return s + '€' + (+(a / 1e6).toFixed(a >= 1e7 ? 1 : 2)) + 'M';
    if (a >= 1e3) return s + '€' + (+(a / 1e3).toFixed(a >= 1e5 ? 0 : 1)) + 'K';
    return s + '€' + Math.round(a);
  }
  function int(s) {
    var m = String(s == null ? '' : s).replace(/[Oo]/g, '0').replace(/[lI|]/g, '1').match(/-?\d+/);
    return m ? parseInt(m[0], 10) : null;
  }
  function num(s) {
    var m = String(s == null ? '' : s).replace(',', '.').match(/-?\d+(?:\.\d+)?/);
    return m ? parseFloat(m[0]) : null;
  }

  // ---------------------------------------------------------------- OCR document
  function Doc(ocr) {
    this.raw = ocr || { lines: [] };
    var lines = (this.raw.lines || []).filter(function (l) { return l && l.t && l.b; });
    lines.forEach(function (l, i) {
      l.n = norm(l.t);
      l.i = i;
      l.cx = (l.b[0] + l.b[2]) / 2;
      l.cy = (l.b[1] + l.b[3]) / 2;
      l.h = Math.max(0.01, l.b[3] - l.b[1]);
      if (!l.w || !l.w.length) l.w = [{ t: l.t, b: l.b }];
    });
    this.lines = lines;
    var words = [];
    lines.forEach(function (l) {
      l.w.forEach(function (w) {
        if (!w.b || !w.t) return;
        words.push({ t: w.t, n: norm(w.t), b: w.b, cx: (w.b[0] + w.b[2]) / 2, cy: (w.b[1] + w.b[3]) / 2,
          h: Math.max(0.01, w.b[3] - w.b[1]), line: l });
      });
    });
    this.words = words;
    this.text = ' ' + lines.map(function (l) { return l.n; }).join(' | ') + ' ';
  }
  Doc.prototype.has = function () {
    for (var i = 0; i < arguments.length; i++) if (this.text.indexOf(norm(arguments[i])) >= 0) return true;
    return false;
  };
  Doc.prototype.hasAll = function () {
    for (var i = 0; i < arguments.length; i++) if (this.text.indexOf(norm(arguments[i])) < 0) return false;
    return true;
  };
  /** First line containing the phrase (normalised); opts: exact, region [x0,y0,x1,y1] */
  Doc.prototype.find = function (phrase, opts) {
    var all = this.findAll(phrase, opts);
    return all.length ? all[0] : null;
  };
  Doc.prototype.findAll = function (phrase, opts) {
    var p = norm(phrase), o = opts || {};
    return this.lines.filter(function (l) {
      if (o.region && !inRegion(l, o.region)) return false;
      if (o.exact) return l.n === p || l.n.replace(/[^a-z0-9 ]/g, '').trim() === p.replace(/[^a-z0-9 ]/g, '').trim();
      return l.n.indexOf(p) >= 0;
    });
  };
  /** Words (single or multi-word phrase) matching; returns pseudo-word boxes. */
  Doc.prototype.findWords = function (phrase, opts) {
    var parts = norm(phrase).split(' '), o = opts || {}, out = [];
    var ws = this.words;
    for (var i = 0; i < ws.length; i++) {
      if (!wordEq(ws[i].n, parts[0])) continue;
      var ok = true, last = ws[i];
      for (var k = 1; k < parts.length; k++) {
        var nx = ws[i + k];
        if (!nx || nx.line !== ws[i].line || !wordEq(nx.n, parts[k])) { ok = false; break; }
        last = nx;
      }
      if (!ok) continue;
      var b = [ws[i].b[0], Math.min(ws[i].b[1], last.b[1]), last.b[2], Math.max(ws[i].b[3], last.b[3])];
      var w = { t: phrase, n: norm(phrase), b: b, cx: (b[0] + b[2]) / 2, cy: (b[1] + b[3]) / 2, h: b[3] - b[1], line: ws[i].line };
      if (o.region && !inRegion(w, o.region)) continue;
      out.push(w);
    }
    return out;
  };
  function wordEq(a, b) {
    if (a === b) return true;
    a = a.replace(/[^a-z0-9%]/g, ''); b = b.replace(/[^a-z0-9%]/g, '');
    return a.length > 0 && a === b;
  }
  function inRegion(o, r) { return o.cx >= r[0] && o.cx <= r[2] && o.cy >= r[1] && o.cy <= r[3]; }
  function sameRow(a, b, k) { return Math.abs(a.cy - b.cy) < Math.max(a.h, b.h) * (k || 0.7); }
  /** Words on the same row to the right of box, nearest first, within dx. */
  Doc.prototype.rightOf = function (o, dx, filter) {
    return this.words.filter(function (w) {
      return w.line !== undefined && w.b[0] >= o.b[2] - 0.004 && w.b[0] - o.b[2] < (dx || 0.3) && sameRow(o, w) && (!filter || filter(w));
    }).sort(function (a, b) { return a.b[0] - b.b[0]; });
  };
  Doc.prototype.leftOf = function (o, dx, filter) {
    return this.words.filter(function (w) {
      return w.b[2] <= o.b[0] + 0.004 && o.b[0] - w.b[2] < (dx || 0.3) && sameRow(o, w) && (!filter || filter(w));
    }).sort(function (a, b) { return b.b[2] - a.b[2]; });
  };
  /** Lines below box (overlapping horizontally), nearest first. */
  Doc.prototype.below = function (o, dy, xTol) {
    var tol = xTol == null ? 0.06 : xTol;
    return this.lines.filter(function (l) {
      return l.b[1] >= o.b[3] - 0.005 && l.b[1] - o.b[3] < (dy || 0.12) &&
        l.b[0] < o.b[2] + tol && l.b[2] > o.b[0] - tol;
    }).sort(function (a, b) { return a.b[1] - b.b[1]; });
  };
  Doc.prototype.above = function (o, dy, xTol) {
    var tol = xTol == null ? 0.06 : xTol;
    return this.lines.filter(function (l) {
      return l.b[3] <= o.b[1] + 0.005 && o.b[1] - l.b[3] < (dy || 0.12) &&
        l.b[0] < o.b[2] + tol && l.b[2] > o.b[0] - tol;
    }).sort(function (a, b) { return b.b[3] - a.b[3]; });
  };
  /** Text of the row to the right of a label (joined words). */
  Doc.prototype.valueRight = function (label, dx, opts) {
    var hits = this.findWords(label, opts);
    for (var i = 0; i < hits.length; i++) {
      var r = this.rightOf(hits[i], dx || 0.3);
      if (r.length) return r.map(function (w) { return w.t; }).join(' ');
    }
    return null;
  };
  Doc.prototype.linesIn = function (r) {
    return this.lines.filter(function (l) { return inRegion(l, r); });
  };
  Doc.prototype.wordsIn = function (r) {
    return this.words.filter(function (w) { return inRegion(w, r); });
  };
  /** Group lines into rows by vertical centre. */
  function rows(items, tol) {
    var sorted = items.slice().sort(function (a, b) { return a.cy - b.cy; });
    var out = [];
    sorted.forEach(function (it) {
      var r = out[out.length - 1];
      if (r && Math.abs(r.cy - it.cy) < (tol || Math.max(r.h, it.h) * 0.6)) {
        r.items.push(it);
        r.cy = (r.cy * (r.items.length - 1) + it.cy) / r.items.length;
      } else out.push({ cy: it.cy, h: it.h, items: [it] });
    });
    out.forEach(function (r) { r.items.sort(function (a, b) { return a.b[0] - b.b[0]; }); });
    return out;
  }

  // ---------------------------------------------------------------- attributes
  // key: [label variants as shown in game]
  var ATTRS = {
    aerial: ['Aerial Ability', 'Aerial'], crossing: ['Crossing'], dribbling: ['Dribbling'], passing: ['Passing'],
    shooting: ['Shooting'], tackling: ['Tackling'], technique: ['Technique'],
    aggression: ['Aggression'], creativity: ['Creativity'], decisions: ['Decisions'], leadership: ['Leadership'],
    movement: ['Movement'], positioning: ['Positioning'], teamwork: ['Teamwork'],
    pace: ['Pace'], stamina: ['Stamina'], strength: ['Strength'],
    agility: ['Agility'], communication: ['Communication'], handling: ['Handling'], kicking: ['Kicking'],
    reflexes: ['Reflexes'], throwing: ['Throwing']
  };
  var ATTR_VI = {
    aerial: 'Không chiến (Aerial Ability)', crossing: 'Tạt bóng (Crossing)', dribbling: 'Rê bóng (Dribbling)',
    passing: 'Chuyền bóng (Passing)', shooting: 'Dứt điểm (Shooting)', tackling: 'Tắc bóng (Tackling)',
    technique: 'Kỹ thuật (Technique)', aggression: 'Quyết liệt (Aggression)', creativity: 'Sáng tạo (Creativity)',
    decisions: 'Quyết định (Decisions)', leadership: 'Thủ lĩnh (Leadership)', movement: 'Di chuyển (Movement)',
    positioning: 'Chọn vị trí (Positioning)', teamwork: 'Đồng đội (Teamwork)', pace: 'Tốc độ (Pace)',
    stamina: 'Thể lực (Stamina)', strength: 'Sức mạnh (Strength)', agility: 'Nhanh nhẹn (Agility)',
    communication: 'Giao tiếp (Communication)', handling: 'Bắt bóng (Handling)', kicking: 'Phát bóng (Kicking)',
    reflexes: 'Phản xạ (Reflexes)', throwing: 'Ném bóng (Throwing)'
  };
  function attrKey(label) {
    var n = norm(label).replace(/\.$/, '');
    for (var k in ATTRS) {
      for (var i = 0; i < ATTRS[k].length; i++) if (norm(ATTRS[k][i]) === n) return k;
    }
    return null;
  }
  function attrShort(k) { var s = ATTR_VI[k] || k; var m = s.match(/\(([^)]+)\)/); return m ? m[1] : s; }

  /** Reads "Label  12" pairs anywhere on screen. Returns {key: value}. */
  function parseAttributes(doc) {
    var labels = [];
    Object.keys(ATTRS).forEach(function (k) {
      ATTRS[k].forEach(function (v) {
        doc.findWords(v).forEach(function (w) {
          // "Aerial" inside "Aerial Ability": keep the longer one only
          if (labels.some(function (o) { return o.w.line === w.line && Math.abs(o.w.b[0] - w.b[0]) < 0.003; })) return;
          labels.push({ k: k, w: w });
        });
      });
    });
    var out = {};
    labels.forEach(function (L) {
      // next label to the right on the same row bounds the search
      var limit = 0.34;
      labels.forEach(function (o) {
        if (o !== L && sameRow(o.w, L.w) && o.w.b[0] > L.w.b[2]) limit = Math.min(limit, o.w.b[0] - L.w.b[2]);
      });
      var cand = doc.rightOf(L.w, limit + 0.002, function (w) { return /^\d{1,2}$/.test(w.n.replace(/[^0-9]/g, '')) && /^[^a-z]*\d{1,2}[^a-z]*$/.test(w.n); });
      if (!cand.length) return;
      var v = int(cand[0].n);
      if (v >= 1 && v <= 20) {
        if (out[L.k] == null || (L.w.n.indexOf(' ') > 0)) out[L.k] = v;
      }
    });
    return out;
  }

  // ---------------------------------------------------------------- roles (mobile FM26, no duties)
  var ROLES = [
    // name, abbreviations, primary attributes, group, marking option, Vietnamese
    ['Goalkeeper', ['GK', 'G'], ['handling', 'aerial', 'throwing', 'reflexes', 'kicking'], 'GK', 0, 'Thủ môn'],
    ['Sweeper Keeper', ['SK'], ['handling', 'aerial', 'throwing', 'reflexes', 'technique', 'pace'], 'GK', 0, 'Thủ môn quét'],
    ['Central Defender', ['CD'], ['tackling', 'positioning', 'decisions', 'strength', 'aerial'], 'CD', 1, 'Trung vệ'],
    ['Ball Playing Defender', ['BPD'], ['tackling', 'positioning', 'decisions', 'passing', 'dribbling'], 'CD', 1, 'Trung vệ chơi bóng'],
    ['No-Nonsense Centre-Back', ['NCB'], ['tackling', 'positioning', 'decisions', 'strength', 'aerial'], 'CD', 1, 'Trung vệ phá bóng'],
    ['Wide Centre Back', ['WCB'], ['tackling', 'positioning', 'decisions', 'passing'], 'CD', 0, 'Trung vệ dạt cánh'],
    ['Sweeper', ['SW'], ['tackling', 'positioning', 'decisions'], 'CD', 0, 'Hậu vệ quét'],
    ['Libero', ['LIB', 'L'], ['movement', 'decisions', 'creativity', 'shooting', 'pace'], 'CD', 0, 'Libero'],
    ['Full-Back', ['FB'], ['tackling', 'positioning', 'pace', 'decisions', 'passing'], 'FB', 1, 'Hậu vệ cánh'],
    ['Defensive Full Back', ['DFB'], ['tackling', 'positioning', 'pace', 'decisions'], 'FB', 1, 'Hậu vệ cánh phòng ngự'],
    ['Inverted Full Back', ['IFB'], ['tackling', 'positioning', 'passing', 'decisions'], 'FB', 0, 'Hậu vệ cánh bó vào'],
    ['Wing-Back', ['WB'], ['stamina', 'positioning', 'pace', 'crossing', 'dribbling'], 'FB', 1, 'Hậu vệ cánh tấn công'],
    ['Inverted Wing Back', ['IWB'], ['tackling', 'positioning', 'pace', 'passing', 'decisions'], 'FB', 0, 'Hậu vệ cánh tấn công bó vào'],
    ['Defensive Midfielder', ['DM'], ['tackling', 'positioning', 'strength', 'decisions'], 'DM', 1, 'Tiền vệ phòng ngự'],
    ['Anchor', ['A', 'ANC'], ['tackling', 'positioning', 'strength', 'decisions'], 'DM', 1, 'Tiền vệ mỏ neo'],
    ['Deep Lying Playmaker', ['DLP'], ['passing', 'creativity', 'movement', 'decisions'], 'CM', 0, 'Tiền vệ kiến thiết lùi sâu'],
    ['Ball Winning Midfielder', ['BWM'], ['tackling', 'positioning', 'aerial', 'strength', 'decisions'], 'CM', 1, 'Tiền vệ đánh chặn'],
    ['Roaming Playmaker', ['RP', 'RPM'], ['movement', 'decisions', 'creativity', 'shooting', 'passing', 'teamwork'], 'CM', 0, 'Tiền vệ kiến thiết tự do'],
    ['Box To Box Midfielder', ['BBM', 'B2B'], ['movement', 'positioning', 'stamina', 'decisions', 'tackling', 'passing'], 'CM', 0, 'Tiền vệ box-to-box'],
    ['Central Midfielder', ['CM'], ['aerial', 'passing', 'movement', 'decisions', 'positioning', 'tackling'], 'CM', 1, 'Tiền vệ trung tâm'],
    ['Advanced Playmaker', ['AP'], ['movement', 'passing', 'creativity', 'decisions'], 'AM', 0, 'Tiền vệ kiến thiết dâng cao'],
    ['Winger', ['W'], ['crossing', 'dribbling', 'decisions', 'movement', 'pace'], 'W', 0, 'Tiền vệ chạy cánh'],
    ['Inside Forward', ['IF'], ['shooting', 'dribbling', 'movement', 'pace', 'decisions', 'passing'], 'W', 0, 'Tiền đạo cánh bó vào'],
    ['Inverted Winger', ['IW'], ['movement', 'dribbling', 'positioning', 'decisions', 'passing'], 'W', 0, 'Tiền vệ cánh đảo chân'],
    ['Poacher', ['P', 'PO'], ['movement', 'pace', 'technique', 'shooting', 'decisions'], 'ST', 0, 'Tiền đạo săn bàn'],
    ['Deep Lying Forward', ['DLF'], ['movement', 'decisions', 'creativity', 'passing'], 'ST', 0, 'Tiền đạo lùi sâu'],
    ['Complete Forward', ['CF'], ['movement', 'decisions', 'creativity', 'shooting', 'pace', 'strength', 'aerial'], 'ST', 0, 'Tiền đạo toàn diện'],
    ['Trequartista', ['T', 'TQ'], ['movement', 'decisions', 'creativity', 'shooting', 'pace', 'strength', 'aerial'], 'ST', 0, 'Trequartista'],
    ['Target Forward', ['TF'], ['strength', 'aerial', 'movement', 'shooting'], 'ST', 0, 'Tiền đạo mục tiêu'],
    ['Advanced Forward', ['AF'], ['movement', 'decisions', 'shooting', 'pace'], 'ST', 0, 'Tiền đạo cắm dâng cao'],
    ['Pressing Forward', ['PF'], ['movement', 'decisions', 'strength', 'tackling', 'teamwork'], 'ST', 0, 'Tiền đạo pressing']
  ].map(function (r) {
    return { name: r[0], abbr: r[1], attrs: r[2], group: r[3], marking: !!r[4], vi: r[5] };
  });
  var roleOverrides = {}; // learned from screens: name -> attrs
  function roleList() {
    return ROLES.map(function (r) {
      return roleOverrides[r.name] ? Object.assign({}, r, { attrs: roleOverrides[r.name] }) : r;
    });
  }
  function roleByName(n) {
    var k = norm(n).replace(/[-\s]/g, '');
    if (!k) return null;
    var list = roleList();
    for (var i = 0; i < list.length; i++) if (norm(list[i].name).replace(/[-\s]/g, '') === k) return list[i];
    return null;
  }
  function roleByAbbr(a) {
    var k = String(a || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    var list = roleList();
    for (var i = 0; i < list.length; i++) if (list[i].abbr.indexOf(k) >= 0) return list[i];
    return null;
  }
  function roleLabel(r) { return r ? r.vi + ' (' + r.name + ')' : '?'; }
  /** Score = average of the role's primary attributes; null if some are unknown. */
  /** Average of the known primary attributes; null when fewer than 3/4 of them are known. */
  function roleScore(attrs, role) {
    if (!attrs || !role) return null;
    var s = 0, n = 0;
    for (var i = 0; i < role.attrs.length; i++) {
      var v = attrs[role.attrs[i]];
      if (v == null) continue;
      s += v; n++;
    }
    return n && n >= Math.ceil(role.attrs.length * 0.75) ? s / n : null;
  }
  function isGkAttrs(a) { return a && (a.handling != null || a.reflexes != null); }
  function bestRoles(attrs, filter) {
    var gk = isGkAttrs(attrs);
    return roleList().filter(function (r) { return (r.group === 'GK') === gk && (!filter || filter(r)); })
      .map(function (r) { return { role: r, score: roleScore(attrs, r) }; })
      .filter(function (x) { return x.score != null; })
      .sort(function (a, b) { return b.score - a.score; });
  }
  /** Weakest primary attribute of a role (training focus). */
  function weakestAttr(attrs, role) {
    var best = null;
    role.attrs.forEach(function (k) {
      if (attrs[k] == null) return;
      if (!best || attrs[k] < attrs[best]) best = k;
    });
    return best;
  }

  // ---------------------------------------------------------------- store
  var KEY = 'fm26_store_v1';
  var mem = null;
  function emptyStore() {
    return { club: null, players: {}, squadOrder: [], team: {}, tactic: { our: {}, opp: {} }, match: {},
      medical: { injuries: {}, risk: {}, updated: 0 }, finance: {}, targets: {}, prematch: {}, slots: {},
      roles: {}, log: [], updated: 0 };
  }
  function load() {
    if (mem) return mem;
    try {
      var raw = typeof localStorage !== 'undefined' ? localStorage.getItem(KEY) : null;
      mem = raw ? JSON.parse(raw) : emptyStore();
    } catch (e) { mem = emptyStore(); }
    var e = emptyStore();
    for (var k in e) if (mem[k] == null) mem[k] = e[k];
    roleOverrides = mem.roles || {};
    return mem;
  }
  function save() {
    if (!mem) return;
    mem.updated = Date.now();
    try { if (typeof localStorage !== 'undefined') localStorage.setItem(KEY, JSON.stringify(mem)); } catch (e) { }
  }
  function reset() { mem = emptyStore(); roleOverrides = {}; save(); }

  /** Player key from any form: "Thomas Kaminski", "KAMINSKI", "Kaminski, T", "T. Kaminski". */
  function pkey(name) {
    var n = norm(name).replace(/[^a-z' ,.\-]/g, '').trim();
    if (!n) return '';
    var sur;
    if (n.indexOf(',') > 0) sur = n.split(',')[0];
    else {
      var p = n.replace(/\./g, ' ').split(' ').filter(Boolean);
      sur = p[p.length - 1];
      if (p.length >= 2 && p[p.length - 1].length === 1) sur = p[0];
    }
    return sur.replace(/[^a-z'\-]/g, '');
  }
  function player(name, create) {
    var s = load(), k = pkey(name);
    if (!k) return null;
    if (!s.players[k] && create) s.players[k] = { key: k, name: titleCase(name.indexOf(',') > 0 ? name.split(',')[0] : name), attrs: {} };
    var p = s.players[k];
    if (p && create && name && /\s/.test(name) && name.indexOf(',') < 0 && !/^[A-Z]\.? /.test(name) && name.length > p.name.length) p.name = titleCase(name);
    return p || null;
  }
  function allPlayers() { var s = load(); return Object.keys(s.players).map(function (k) { return s.players[k]; }); }
  /** mark a player as ours (seen on one of our screens); also counts for an ongoing squad refresh */
  function markOurs(p) {
    if (!p) return; p.ours = true; p.seenAt = Date.now();
    var s = load(); if (s.roster && s.roster.seen && p.key) s.roster.seen[p.key] = 1;
  }
  function ourPlayers() {
    var s = load();
    return allPlayers().filter(function (p) { return p.ours || (s.club && p.club && norm(p.club) === norm(s.club)); });
  }

  Object.assign(FM, {
    norm: norm, esc: esc, cap: cap, titleCase: titleCase, money: money, fmtMoney: fmtMoney, int: int, num: num,
    Doc: Doc, rows: rows, sameRow: sameRow, inRegion: inRegion,
    ATTRS: ATTRS, ATTR_VI: ATTR_VI, attrKey: attrKey, attrShort: attrShort, parseAttributes: parseAttributes,
    ROLES: ROLES, roleList: roleList, roleByName: roleByName, roleByAbbr: roleByAbbr, roleLabel: roleLabel,
    roleScore: roleScore, bestRoles: bestRoles, weakestAttr: weakestAttr, isGkAttrs: isGkAttrs,
    load: load, save: save, reset: reset, pkey: pkey, player: player, allPlayers: allPlayers, ourPlayers: ourPlayers, markOurs: markOurs,
    setRoleOverride: function (name, attrs) { var s = load(); s.roles[name] = attrs; roleOverrides = s.roles; },
    _setMem: function (m) { mem = m; }
  });
})(FM);
