/* Injected by the Fire TV app after each page load. It never changes the Board
   itself: it drives the Board's own buttons, settings and keys from the remote.

   The app sends every remote key here (__tv.nav / ok / menu / back / key), so
   the web view never does its own focus or scrolling.
     Board      arrows show a yellow cursor on the game cards; OK spotlights the
                card, OK twice quickly shows just that game; Back lets go.
                With bets on today's games, up from the top row reaches the
                SCORES / BETS switch in the header; OK flips the screen.
                A spotlit game shows a Watch button: move onto it and press OK
                to open the app that carries the game.
                On the pregame screen left/right turn the panels.
     Settings   arrows move the cursor. On a wide screen the sections are a list
                down the left: up/down switches section, right goes in, left
                comes back. On a narrow one left/right on the tab row switches tab;
                OK ticks a box, presses a button, opens a list picker for a
                dropdown, an adjuster for a number, or the keyboard for text.
                Moving onto an "i" shows its explanation.
     Play/Pause   syncs the delay to the TV (press it as a score appears).
     ⏪ / ⏩        delay −/+5 s. */
(function(){
  if (window.__tv) return 'ok';

  function $(id){ return document.getElementById(id); }
  var BOARD = !!($('panel') && $('live'));

  // Element fullscreen inside an Android web view hands the page to the app and
  // can blank the screen. The app is already full screen, so it is a no-op here.
  var noop = function(){ return Promise.resolve(); };
  try { Element.prototype.requestFullscreen = noop; Element.prototype.webkitRequestFullscreen = noop; } catch(e){}

  var st = document.createElement('style');
  st.textContent =
    '.tvc{outline:4px solid #FFB000 !important;outline-offset:3px !important;border-radius:6px}' +
    '#live .game.tvc,#alsolive .al.tvc{outline-offset:-4px !important;outline-width:6px !important}' +
    '.tvedit{background:#FFB000 !important;color:#0A1410 !important;font-weight:700 !important}' +
    '#tvToast{position:fixed;left:50%;bottom:6vh;transform:translateX(-50%);z-index:99999;' +
      'background:#122019;color:#F2F5F0;border:1px solid #24382C;border-radius:10px;padding:.45em 1em;' +
      'font:700 22px "Barlow Condensed",sans-serif;opacity:0;transition:opacity .2s;pointer-events:none;white-space:nowrap}' +
    '#tvToast.on{opacity:1}' +
    '#tvPick{position:fixed;z-index:99998;background:#0E1A14;border:2px solid #FFB000;border-radius:10px;' +
      'padding:.3rem 0;max-height:70vh;overflow-y:auto;min-width:12rem;box-shadow:0 0 0 100vmax rgba(0,0,0,.45)}' +
    '#tvPick div{padding:.45rem 1.1rem;font-size:1.05rem;color:#F2F5F0;white-space:nowrap}' +
    '#tvPick div.sel{color:#FFB000;font-weight:700}' +
    '#tvPick div.hi{background:#FFB000;color:#0A1410;font-weight:700}' +
    '#tvPick .ttl{color:#8FA396;font-size:.85rem;padding:.2rem 1.1rem .35rem}';
  document.head.appendChild(st);

  var toastEl = document.createElement('div');
  toastEl.id = 'tvToast';
  document.body.appendChild(toastEl);
  var toastT = null;
  function toast(t, ms){
    toastEl.textContent = t; toastEl.className = 'on';
    clearTimeout(toastT); toastT = setTimeout(function(){ toastEl.className = ''; }, ms || 1800);
  }
  function fire(el, type){
    var ev;
    try { ev = new Event(type, {bubbles: true}); }
    catch(e){ ev = document.createEvent('Event'); ev.initEvent(type, true, true); }
    el.dispatchEvent(ev);
  }
  function press(key){
    var ev;
    try { ev = new KeyboardEvent('keydown', {key: key, bubbles: true, cancelable: true}); }
    catch(e){ ev = document.createEvent('Event'); ev.initEvent('keydown', true, true); ev.key = key; }
    document.dispatchEvent(ev);
  }
  function panelOpen(){ var p = $('panel'); return !!(p && p.classList.contains('open')); }
  function visible(el){
    if (!el || el.disabled) return false;
    var r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }
  function isText(el){
    if (!el) return false;
    if (el.tagName === 'TEXTAREA') return true;
    return el.tagName === 'INPUT' && /^(text|password|search|email|url|tel|)$/i.test(el.type || '');
  }
  function isNum(el){ return el && el.tagName === 'INPUT' && (el.type || '').toLowerCase() === 'number'; }

  /* Things a TV can't do: pick a file from the device or save one. */
  if (BOARD){
    ['sShot', 'sRecFile', 'sCfgFile', 'sCfgExp'].forEach(function(id){
      var el = $(id), lab = el && el.closest && el.closest('label');
      if (lab) lab.style.display = 'none';
      if (id === 'sShot' && lab && lab.nextElementSibling && lab.nextElementSibling.tagName === 'P') lab.nextElementSibling.style.display = 'none';
    });
  }

  /* ---------------- the cursor ---------------- */
  var cur = null, idleT = null;
  function setCur(el, quiet){
    if (cur && cur !== el){
      cur.classList.remove('tvc');
      if (cur.classList.contains('tipb')) cur.classList.remove('open');
    }
    cur = el;
    if (!cur) return;
    cur.classList.add('tvc');
    if (panelOpen() && $('panel').contains(cur)) keepInPanel(cur);
    else if (cur.scrollIntoView) { try { cur.scrollIntoView({block: 'nearest'}); } catch(e){} }
    if (cur.classList.contains('tipb')){          // landing on an "i" shows what it says
      var p = $('panel');
      cur.classList.toggle('up', cur.getBoundingClientRect().bottom > p.getBoundingClientRect().bottom - 230);
      cur.classList.add('open');
    }
    if (!quiet && !panelOpen()){                   // the board's cursor fades out when left alone
      clearTimeout(idleT);
      idleT = setTimeout(function(){ if (!panelOpen()) clearCur(); }, 8000);
    }
  }
  function clearCur(){ if (cur){ cur.classList.remove('tvc'); if (cur.classList.contains('tipb')) cur.classList.remove('open'); } cur = null; }

  /* Wide settings put the sections in a column down the left (the board's CSS
     decides, by screen width): up/down walk that list, right goes in, left
     comes back out. The narrow drawer keeps its tab row across the top. */
  function sideTabs(){
    var t = $('ptabs');
    try { return !!t && getComputedStyle(t).flexDirection === 'column'; } catch(e){ return false; }
  }
  // the line content scrolls under: the tab row's foot, or the sticky title's in the wide layout
  function contentTop(){
    var tabs = $('ptabs'), head = document.querySelector('#panel .phead');
    if (sideTabs()) return head ? head.getBoundingClientRect().bottom : 0;
    return tabs ? tabs.getBoundingClientRect().bottom : 0;
  }
  // The panel scrolls under a sticky title and tab row: keep the cursor clear of both.
  function keepInPanel(el){
    var p = $('panel'), tabs = $('ptabs');
    if (!p || (tabs && tabs.contains(el)) || el.id === 'sClose') return;
    var r = el.getBoundingClientRect(), pr = p.getBoundingClientRect();
    var top = (tabs ? contentTop() : pr.top) + 10;
    if (r.top < top) p.scrollTop -= (top - r.top);
    else if (r.bottom > pr.bottom - 14) p.scrollTop += (r.bottom - pr.bottom + 14 + Math.min(120, pr.height * 0.15));
  }

  function best(list, from, dir, sameRow){
    var a = from.getBoundingClientRect(), ax = a.left + a.width / 2, ay = a.top + a.height / 2;
    var pick = null, bestScore = Infinity;
    for (var i = 0; i < list.length; i++){
      var el = list[i]; if (el === from) continue;
      var b = el.getBoundingClientRect(), dx = b.left + b.width / 2 - ax, dy = b.top + b.height / 2 - ay;
      var main, side;
      if (dir === 'down'){ main = dy; side = dx; }
      else if (dir === 'up'){ main = -dy; side = dx; }
      else if (dir === 'right'){ main = dx; side = dy; }
      else { main = -dx; side = dy; }
      if (main < 6) continue;
      if (sameRow && (dir === 'left' || dir === 'right') && (b.bottom <= a.top + 2 || b.top >= a.bottom - 2)) continue;
      var score = main + Math.abs(side) * (dir === 'up' || dir === 'down' ? 0.5 : 3);
      // Settings is a list of rows: up/down takes the very next row first, then
      // the control in it nearest across, so a setting is never skipped
      if (sameRow && (dir === 'up' || dir === 'down')) score = Math.round(main / 14) * 100000 + Math.abs(side);
      if (score < bestScore){ bestScore = score; pick = el; }
    }
    return pick;
  }

  /* ---------------- Settings ---------------- */
  var SEL = 'button, input, select, textarea, a[href], summary';
  function panelControls(){
    var p = $('panel'); if (!p) return [];
    var all = p.querySelectorAll(SEL), out = [];
    for (var i = 0; i < all.length; i++){
      var el = all[i], t = (el.type || '').toLowerCase();
      if (el.tagName === 'INPUT' && (t === 'hidden' || t === 'file' || t === 'color')) continue;
      if (visible(el)) out.push(el);
    }
    return out;
  }
  function activeTab(){ return document.querySelector('#ptabs button.on') || document.querySelector('#ptabs button'); }
  function tabButtons(){
    return [].filter.call(document.querySelectorAll('#ptabs button'), visible);
  }
  function firstInTab(){
    var tabs = $('ptabs'), line = tabs ? contentTop() : 0;
    var list = panelControls().filter(function(el){ return !(tabs && tabs.contains(el)) && el.id !== 'sClose'; });
    var pick = null, top = Infinity;
    list.forEach(function(el){
      var r = el.getBoundingClientRect();
      var y = r.top < line ? r.top + 100000 : r.top;   // anything scrolled under the tabs comes last
      if (y < top - 2 || (Math.abs(y - top) <= 2 && pick && r.left < pick.getBoundingClientRect().left)){ top = y; pick = el; }
    });
    return pick;
  }
  function panelNav(dir){
    var list = panelControls();
    if (!list.length) return;
    if (!cur || list.indexOf(cur) < 0){ setCur(activeTab() || list[0]); return; }
    var tabs = $('ptabs'), side = sideTabs();
    // the section list down the left: up/down switches section straight away,
    // right goes into it, up from the top reaches Done
    if (side && tabs && tabs.contains(cur)){
      var sb = tabButtons(), si = sb.indexOf(cur);
      if (dir === 'up' || dir === 'down'){
        var sn = sb[si + (dir === 'down' ? 1 : -1)];
        if (sn){ sn.click(); setCur(sn); $('panel').scrollTop = 0; }
        else if (dir === 'up') setCur($('sClose'));
        return;
      }
      if (dir === 'right'){ var sf = firstInTab(); if (sf) setCur(sf); }
      return;
    }
    if (side && cur.id === 'sClose' && (dir === 'down' || dir === 'left')){ setCur(activeTab()); return; }
    if (side && tabs){
      // in a section: the list is never a step up or down, and left falls back to it
      var inner = list.filter(function(el){ return !tabs.contains(el); });
      var pool2 = (dir === 'up' || dir === 'down')
        ? inner.filter(function(el){ return !el.classList.contains('tipb'); }) : inner;
      var nx = best(pool2, cur, dir, true);
      if (nx && dir === 'up' && nx.id === 'sClose' && cur.getBoundingClientRect().top > contentTop() + 4){
        // the title's Done is not "up" from a row half-way down the page: read back instead
        var p0 = $('panel');
        if (p0.scrollTop > 0){ p0.scrollTop -= p0.clientHeight * 0.35; return; }
      }
      if (nx){ setCur(nx); return; }
      if (dir === 'left'){ setCur(activeTab()); return; }
      if (dir === 'up' || dir === 'down'){
        var p1 = $('panel');
        p1.scrollTop += (dir === 'down' ? 1 : -1) * p1.clientHeight * 0.35;
      }
      return;
    }
    // the tab row: left/right switches tab straight away, down goes into it
    if (tabs && tabs.contains(cur)){
      var tb = tabButtons(), i = tb.indexOf(cur);
      if (dir === 'left' || dir === 'right'){
        var n = tb[i + (dir === 'right' ? 1 : -1)];
        if (n){ n.click(); setCur(n); $('panel').scrollTop = 0; }
        return;
      }
      if (dir === 'down'){ var f = firstInTab(); if (f) setCur(f); return; }
      if (dir === 'up'){ setCur($('sClose')); return; }
    }
    if (cur.id === 'sClose' && dir === 'down'){ setCur(activeTab()); return; }
    // up/down go row to row and land on the setting itself; an "i" is reached
    // sideways from its setting, so a column of them never traps the cursor
    var pool = (dir === 'up' || dir === 'down')
      ? list.filter(function(el){ return !el.classList.contains('tipb'); }) : list;
    var next = best(pool, cur, dir, true);
    if (next && tabs && tabs.contains(next)) next = activeTab();   // back up to the tab you're on
    if (next){ setCur(next); return; }
    if (dir === 'up' || dir === 'down'){                            // nothing that way: read on
      var p = $('panel');
      p.scrollTop += (dir === 'down' ? 1 : -1) * p.clientHeight * 0.35;
    }
  }

  /* A dropdown opens as a list on the TV: up/down to choose, OK to set, Back to leave it. */
  var pick = null;
  function openPicker(sel){
    var box = document.createElement('div');
    box.id = 'tvPick';
    var lab = sel.closest && sel.closest('label'), title = '';
    if (lab){                                     // the label's own words, without its controls
      var c = lab.cloneNode(true);
      [].forEach.call(c.querySelectorAll('select, button, input'), function(x){ x.remove(); });
      title = (c.textContent || '').replace(/\s+/g, ' ').trim();
    }
    var opts = [].slice.call(sel.options);
    if (title){ var t = document.createElement('div'); t.className = 'ttl'; t.textContent = title.slice(0, 60); box.appendChild(t); }
    var rows = opts.map(function(o, i){
      var d = document.createElement('div');
      d.textContent = o.text;
      if (i === sel.selectedIndex) d.className = 'sel';
      box.appendChild(d);
      return d;
    });
    document.body.appendChild(box);
    var r = sel.getBoundingClientRect(), bw = box.offsetWidth, bh = box.offsetHeight;
    box.style.left = Math.max(8, Math.min(innerWidth - bw - 8, r.right - bw)) + 'px';
    box.style.top = Math.max(8, Math.min(innerHeight - bh - 8, r.top - 10)) + 'px';
    pick = {sel: sel, box: box, rows: rows, i: Math.max(0, sel.selectedIndex)};
    hi();
  }
  function hi(){
    pick.rows.forEach(function(d, i){ d.classList.toggle('hi', i === pick.i); });
    var d = pick.rows[pick.i], b = pick.box;
    if (d.offsetTop < b.scrollTop) b.scrollTop = d.offsetTop - 8;
    else if (d.offsetTop + d.offsetHeight > b.scrollTop + b.clientHeight) b.scrollTop = d.offsetTop + d.offsetHeight - b.clientHeight + 8;
  }
  function closePicker(set){
    if (!pick) return;
    if (set && pick.sel.selectedIndex !== pick.i){
      pick.sel.selectedIndex = pick.i;
      fire(pick.sel, 'input'); fire(pick.sel, 'change');
      toast(pick.sel.options[pick.i].text);
    }
    pick.box.remove(); pick = null;
  }

  /* A number becomes an adjuster: left/right (or up/down) in its own steps, OK or Back when done. */
  var num = null;
  function startNum(el){
    num = {el: el, was: el.value};
    el.classList.add('tvedit');
    toast('◀ ▶ to change · OK when done', 2600);
  }
  function stepNum(d){
    var el = num.el, step = Number(el.step) || 1;
    var min = el.min === '' ? -Infinity : Number(el.min), max = el.max === '' ? Infinity : Number(el.max);
    var v = Number(el.value) || 0;
    v = Math.max(min, Math.min(max, Math.round((v + d * step) * 1000) / 1000));
    el.value = String(v);
    fire(el, 'input'); fire(el, 'change');
    toast(String(v));
  }
  function endNum(){ if (!num) return; num.el.classList.remove('tvedit'); num = null; }

  function panelOk(){
    if (!cur) { panelNav('down'); return 'ok'; }
    var el = cur, t = (el.type || '').toLowerCase();
    if (el.tagName === 'SELECT'){ openPicker(el); return 'ok'; }
    if (isNum(el)){ startNum(el); return 'ok'; }
    if (isText(el)){
      // The app asks for the text in its own box with the Fire TV keyboard (typing
      // straight into the page doesn't bring the keyboard up), then sends it back.
      var lab = el.closest && el.closest('label'), title = '';
      if (lab){
        var c = lab.cloneNode(true);
        [].forEach.call(c.querySelectorAll('select, button, input, textarea'), function(x){ x.remove(); });
        title = (c.textContent || '').replace(/\s+/g, ' ').trim();
      }
      if (!title && el.id === 'sBetText') title = 'Bets, one per line';
      if (!el.id) el.id = 'tvf' + Math.random().toString(36).slice(2, 8);
      return 'edit:' + JSON.stringify({id: el.id, value: el.value || '', title: title || 'Type',
        secret: (el.type || '').toLowerCase() === 'password', multi: el.tagName === 'TEXTAREA'});
    }
    if (t === 'checkbox' || t === 'radio'){ el.click(); return 'ok'; }
    el.click();
    // a button can rebuild the panel (Add, Connect, a new code): keep a cursor
    setTimeout(function(){ if (panelOpen() && (!cur || !document.contains(cur) || !visible(cur))){ cur = null; setCur(firstInTab() || activeTab()); } }, 400);
    return 'ok';
  }

  /* ---------------- the board ---------------- */
  function boardTargets(){
    var all = document.querySelectorAll('#live .game, #alsolive .al, #ufc .ufrow'), out = [];
    for (var i = 0; i < all.length; i++) if (visible(all[i])) out.push(all[i]);
    // the SCORES / BETS switch in the header: up from the top row of games, and
    // the only stop on the bets screen. Last in the list, so the first press
    // still lands on a game.
    var tabs = document.querySelectorAll('#live .watchbtn, #scrTabs:not([hidden]) .scrt');
    for (var j = 0; j < tabs.length; j++) if (visible(tabs[j])) out.push(tabs[j]);
    return out;
  }
  var lastOk = {id: null, t: 0}, hinted = false, okWait = null;
  // the board redraws its cards when one is spotlit: the cursor's card may be a
  // copy that has just left the page, so find the same game in the new cards
  function sameCard(el, list){
    if (!el || list.indexOf(el) >= 0) return el;
    var id = el.getAttribute && el.getAttribute('data-g');
    var again = id && document.querySelector('#live .game[data-g="' + id + '"], #ufc .ufrow[data-g="' + id + '"]');
    return again && list.indexOf(again) >= 0 ? again : null;
  }
  function boardNav(dir){
    var lobby = document.querySelector('#empty.lobby .pane');
    var list = boardTargets();
    if (!list.length){
      if (lobby && (dir === 'left' || dir === 'right')) press(dir === 'left' ? 'ArrowLeft' : 'ArrowRight');
      return;
    }
    var same = sameCard(cur, list);
    if (same && same !== cur) setCur(same);
    if (!cur || list.indexOf(cur) < 0){
      setCur(document.querySelector('#live .game.spot') || document.querySelector('#ufc .ufrow.feat') || list[0]);
      if (!hinted){ hinted = true; toast(document.body.classList.contains('ufc') ? 'OK keeps a fight in the big panel · OK again lets go' : 'OK spotlights a game · OK twice: just that game', 3200); }
      return;
    }
    var next = best(list, cur, dir, false);
    if (next) setCur(next);
  }
  function boardOk(){
    var list = boardTargets();
    var el = sameCard(cur, list), now = Date.now();
    if (!el){ boardNav('down'); return 'ok'; }
    setCur(el);                                  // keeps the cursor from fading mid-press
    var gid = el.getAttribute('data-g');
    /* OK twice = just that game. The first OK used to spotlight straight away,
       and on the Fire TV that redraw ran past the double-press window, so the
       second OK read as a fresh single press and the view never opened (7 Dec).
       Now a single OK waits a moment before it spotlights; a second OK inside
       that wait opens the game without the redraw in between. */
    clearTimeout(okWait);
    /* a second press that queued up behind the spotlight's redraw runs as soon
       as it ends: count it as the double press it was meant to be */
    var queued = lastOk.doneAt && now - lastOk.doneAt < 300;
    if (gid && lastOk.id === gid && (now - lastOk.t < 800 || queued)){
      var hadSpot = lastOk.fired;
      lastOk = {id: null, t: 0};
      if (hadSpot) el.click();                   // undo the spotlight the slow first press already made
      var again0 = sameCard(el, boardTargets()) || document.querySelector('#live .game[data-g="' + gid + '"], #ufc .ufrow[data-g="' + gid + '"]') || el;
      var ev;
      try { ev = new MouseEvent('dblclick', {bubbles: true}); }
      catch(e){ ev = document.createEvent('MouseEvents'); ev.initEvent('dblclick', true, true); }
      again0.dispatchEvent(ev);
    } else if (gid && el.classList.contains('game')){
      var mine = lastOk = {id: gid, t: now, fired: false};
      okWait = setTimeout(function(){
        if (lastOk !== mine) return;
        mine.fired = true;
        var c = document.querySelector('#live .game[data-g="' + gid + '"]') || el;
        c.click(); mine.doneAt = Date.now(); refind(gid);
      }, 330);
      return 'ok';
    } else {
      lastOk = {id: gid, t: now};
      el.click();
    }
    refind(gid);
    return 'ok';
  }
  // the board redraws its cards (straight away now): put the cursor on the same game
  function refind(gid){
    var again = gid && document.querySelector('#live .game[data-g="' + gid + '"], #ufc .ufrow[data-g="' + gid + '"]');
    if (again && !panelOpen()) setCur(again);
    setTimeout(function(){
      if (!gid || panelOpen()) return;
      var later = document.querySelector('#live .game[data-g="' + gid + '"], #ufc .ufrow[data-g="' + gid + '"]');
      if (later && later !== cur) setCur(later);
    }, 450);
  }
  function sig(){
    var l = $('live'); if (!l) return '';
    var s = l.className + '|';
    for (var i = 0; i < l.children.length; i++) s += l.children[i].className + ',';
    return s + '|' + document.body.className;
  }

  /* ---------------- the board picker (first screen) ---------------- */
  function picking(){ var g = $('gate'); return !!(g && g.classList.contains('pick') && document.contains(g)); }
  function pickTiles(){ return Array.prototype.slice.call(document.querySelectorAll('#leagues button')); }
  function pickNav(dir){
    var list = pickTiles(); if (!list.length) return;
    // a tile the page focused itself would keep its own ring beside the cursor
    var ae = document.activeElement; if (ae && list.indexOf(ae) >= 0 && ae !== cur) ae.blur();
    if (!cur || list.indexOf(cur) < 0){ setCur(document.querySelector('#leagues .last') || list[0], true); return; }
    var next = best(list, cur, dir, false);
    if (next) setCur(next, true);
  }

  /* ---------------- what the app calls ---------------- */
  window.__tv = {
    setText: function(id, value){
      var el = $(id); if (!el) return 'none';
      el.value = value;
      fire(el, 'input'); fire(el, 'change');
      // the button that uses what was typed is the obvious next step
      var next = {sBetText: 'sBetAdd', sUser: 'sConnect'}[el.id];
      if (el.id === 'sUser' && $('sConnect')){ $('sConnect').click(); toast('Connecting to Sleeper'); }
      else if (next && $(next)){ setCur($(next)); toast('Now press OK on ' + $(next).textContent.trim()); }
      return 'ok';
    },
    nav: function(dir){
      if (!BOARD){ window.scrollBy(0, (dir === 'down' ? 1 : dir === 'up' ? -1 : 0) * innerHeight * 0.4); return 'ok'; }
      if (pick){
        if (dir === 'up' || dir === 'down'){ pick.i = Math.max(0, Math.min(pick.rows.length - 1, pick.i + (dir === 'down' ? 1 : -1))); hi(); }
        return 'ok';
      }
      if (num){ stepNum(dir === 'right' || dir === 'up' ? 1 : -1); return 'ok'; }
      if (picking()){ pickNav(dir); return 'ok'; }
      if (panelOpen()){
        var a = document.activeElement;
        if (isText(a)) a.blur();
        panelNav(dir);
      } else boardNav(dir);
      return 'ok';
    },
    ok: function(){
      if (!BOARD) return 'ok';
      if (pick){ closePicker(true); return 'ok'; }
      if (num){ endNum(); return 'ok'; }
      if (picking()){ if (!cur || pickTiles().indexOf(cur) < 0) pickNav('down'); else { var b = cur; clearCur(); b.click(); } return 'ok'; }
      return panelOpen() ? panelOk() : boardOk();
    },
    menu: function(){
      if (pick) closePicker(false);
      endNum();
      if (!BOARD) return 'ok';
      if (panelOpen()){ var c = $('sClose'); if (c) c.click(); clearCur(); }
      else {
        clearCur();
        var g = $('gear'); if (g) g.click();
        setTimeout(function(){ setCur(activeTab()); }, 150);
      }
      return 'ok';
    },
    key: function(k){
      if (!BOARD) return 'ok';
      // Play/Pause (sent as 'r') syncs the delay: press it the moment a score
      // lands on the TV and the board measures the gap (the board's own T key,
      // which answers with its own note at the foot of the screen).
      if (k === 'r'){ press('t'); return 'ok'; }
      press(k);
      var d = $('sDelay');
      if ((k === '[' || k === ']') && d) toast('Delay ' + d.value + ' s');
      return 'ok';
    },
    back: function(){
      if (!BOARD) return 'none';
      if (pick){ closePicker(false); return 'handled'; }
      if (num){ endNum(); return 'handled'; }
      if (panelOpen()){
        var a = document.activeElement;
        if (isText(a)){ a.blur(); return 'handled'; }
        var c = $('sClose'); if (c) c.click();
        clearCur();
        return 'handled';
      }
      if (picking()) return 'none';              // Back on the board picker leaves the app
      if (cur){ clearCur(); return 'handled'; }
      var before = sig();
      press('Escape');
      if (sig() !== before) return 'handled';
      /* Nothing left to close on the board: Back goes to the board picker, and
         only Back on the picker leaves the app. */
      if (!$('gate') && !/^#(bets|remote|pair)/.test(location.hash)){
        try { sessionStorage.removeItem('sundayBoardAuto'); } catch(e){}
        location.replace(location.pathname);
        return 'handled';
      }
      return 'none';
    }
  };

  /* Opening the app always lands on the newest build. The web view and GitHub's
     CDN can each hand back a copy up to ten minutes old, so the published page
     is checked past both caches, and if its build differs the board reloads at
     a fresh address (once per build, so a slow CDN can't loop it). */
  if (BOARD){
    var have = (($('buildS') || {}).textContent || '').trim();
    fetch(location.pathname + '?b=' + Date.now(), {cache: 'no-store'})
      .then(function(r){ return r.ok ? r.text() : ''; })
      .then(function(t){
        var m = /var BUILD = '([^']+)'/.exec(t || '');
        if (!m || !have || m[1] === have) return;
        var tried = ''; try { tried = sessionStorage.getItem('tvUpd') || ''; } catch(e){}
        if (tried === m[1]) return;
        try { sessionStorage.setItem('tvUpd', m[1]); sessionStorage.setItem('sundayBoardAuto', '1'); } catch(e){}
        location.replace(location.pathname + '?v=' + encodeURIComponent(m[1].replace(/^build /, '')) + location.hash);
      }).catch(function(){});
  }

  // straight past the start screen: this is a TV, there is nobody to click it
  var start = $('start');
  if (picking()) pickNav('down');            // the board picker: the remote chooses, OK enters
  else if (start && !/^#(bets|remote|pair)/.test(location.hash)) start.click();

  /* First run: the app starts with an empty board (no relay, no token), so open
     Settings on the code that copies the setup from the phone. */
  var saved = {};
  try { saved = JSON.parse(localStorage.getItem('sundayBoard') || '{}') || {}; } catch(e){}
  if (BOARD && !saved.goveeKey && $('sPairMake')){
    setTimeout(function(){
      if (!panelOpen()){ var g = $('gear'); if (g) g.click(); }
      // the pairing code lives on the Phone section (on Bets before build 2026-12-06g)
      var bt = document.querySelector('#ptabs button[data-tab="phone"]') ||
               document.querySelector('#ptabs button[data-tab="bets"]');
      if (bt) bt.click();
      setTimeout(function(){
        $('sPairMake').click();
        setCur($('sPairMake'));
        var q = $('pairQR'); if (q && q.scrollIntoView) q.scrollIntoView({block: 'center'});
        toast('Scan the code with your phone to bring your setup over', 5000);
      }, 300);
    }, 1500);
  }
  return 'ok';
})();
