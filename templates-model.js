/* Inside Out — templates-model
   Pure functions: read the checklist format, merge app edits over the defaults,
   and turn one or more templates into a job's step list. No DOM, no database.
   Classic script (window.IOTemplates) and a CommonJS module for the node tests. */
(function (root) {
  'use strict';

  var PROOF_CODES = { C: 'check', P: 'photo', V: 'video' };
  var SHARED_KINDS = ['tools', 'protect', 'cleanup', 'walkout'];
  var KIND_ORDER = { tools: 0, protect: 1, work: 2, cleanup: 3, walkout: 4 };

  // "P | Do the thing | Tip"  ->  { proof: 'photo', text, tip, minHours }
  function parseStep(s) {
    if (s && typeof s === 'object') {
      return {
        proof: s.proof || 'photo',
        text: String(s.text || '').trim(),
        tip: String(s.tip || '').trim(),
        minHours: s.proof === 'videoPair' ? Number(s.minHours) || 24 : 0
      };
    }
    var parts = String(s || '').split('|');
    var code = (parts[0] || '').trim().toUpperCase();
    var out = { proof: 'photo', text: (parts[1] || '').trim(), tip: parts.slice(2).join('|').trim(), minHours: 0 };
    var m = /^VV(\d+(?:\.\d+)?)?$/.exec(code);
    if (m) { out.proof = 'videoPair'; out.minHours = m[1] ? Number(m[1]) : 24; }
    else if (PROOF_CODES[code]) out.proof = PROOF_CODES[code];
    else if (parts.length === 1) { out.text = code ? String(s).trim() : ''; }
    return out;
  }

  // Back to the one-line text format (used by the "copy as text" export).
  function stepToLine(st) {
    var code = st.proof === 'check' ? 'C' : st.proof === 'video' ? 'V' :
      st.proof === 'videoPair' ? 'VV' + (st.minHours || 24) : 'P';
    return code + ' | ' + st.text + (st.tip ? ' | ' + st.tip : '');
  }

  function normalizeTemplate(t) {
    return {
      id: t.id,
      name: t.name || 'Untitled',
      category: t.category || 'Other',
      description: t.description || '',
      includes: (t.includes || []).map(function (inc) {
        return typeof inc === 'string' ? { id: inc, skip: [] } : { id: inc.id, skip: inc.skip || [] };
      }),
      phases: (t.phases || []).map(function (p) {
        return {
          kind: KIND_ORDER.hasOwnProperty(p.kind) ? p.kind : 'work',
          name: p.name || 'Steps',
          steps: (p.steps || []).map(parseStep).filter(function (s) { return s.text; })
        };
      }),
      edited: !!t.edited,
      custom: !!t.custom,
      deleted: !!t.deleted,
      updatedAt: t.updatedAt || null
    };
  }

  // Defaults from templates-data.js, with app edits (overrides) laid over them by id.
  // An override with deleted:true hides a template.
  function mergeTemplates(defaults, overrides) {
    var byId = {}, order = [], isDefault = {};
    (defaults || []).forEach(function (t) { byId[t.id] = normalizeTemplate(t); order.push(t.id); isDefault[t.id] = true; });
    (overrides || []).forEach(function (o) {
      if (!o || !o.id) return;
      if (!byId[o.id]) order.push(o.id);
      byId[o.id] = normalizeTemplate(Object.assign({}, o, isDefault[o.id] ? { edited: true, custom: false } : { custom: true }));
    });
    return order.map(function (id) { return byId[id]; }).filter(function (t) { return t && !t.deleted; });
  }

  function keyOf(text) { return String(text).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(); }

  // Expand includes (depth-first, each template once), honoring "skip" phase names.
  function expand(ids, byId) {
    var seen = {}, out = [];
    function visit(id, skip) {
      if (seen[id] || !byId[id]) return;
      seen[id] = true;
      var t = byId[id];
      out.push({ t: t, skip: skip || [] });
      t.includes.forEach(function (inc) { visit(inc.id, inc.skip); });
    }
    ids.forEach(function (id) { visit(id, []); });
    return out;
  }

  var _n = 0;
  function newStepId() {
    _n = (_n + 1) % 1296;
    return 's' + Date.now().toString(36) + _n.toString(36) + Math.floor(Math.random() * 1296).toString(36);
  }

  // templateIds: ids picked for the job. templates: merged list from mergeTemplates.
  // Returns the job's steps in the order the crew works them.
  function buildJobSteps(templateIds, templates, opts) {
    opts = opts || {};
    var idFn = opts.newId || newStepId;
    var byId = {};
    (templates || []).forEach(function (t) { byId[t.id] = t; });
    var list = expand(templateIds || [], byId);
    var buckets = { tools: [], protect: [], work: [], cleanup: [], walkout: [] };
    var sharedSeen = { tools: {}, protect: {}, cleanup: {}, walkout: {} };
    var sharedName = {};
    var multi = list.length > 1;

    list.forEach(function (entry) {
      var t = entry.t;
      t.phases.forEach(function (p) {
        if (entry.skip.indexOf(p.name) !== -1) return;
        var shared = SHARED_KINDS.indexOf(p.kind) !== -1;
        var phaseName = shared ? (sharedName[p.kind] = sharedName[p.kind] || p.name)
          : (multi ? t.name + ': ' + p.name : p.name);
        p.steps.forEach(function (s) {
          if (shared) {
            var k = keyOf(s.text);
            if (sharedSeen[p.kind][k]) return;
            sharedSeen[p.kind][k] = true;
          }
          buckets[p.kind].push({
            id: idFn(), kind: p.kind, phase: phaseName, templateId: t.id,
            text: s.text, tip: s.tip, proof: s.proof, minHours: s.minHours || 0
          });
        });
      });
    });
    return [].concat(buckets.tools, buckets.protect, buckets.work, buckets.cleanup, buckets.walkout);
  }

  // Group a step list into phases for display, keeping order.
  function groupByPhase(steps) {
    var out = [], idx = {};
    (steps || []).forEach(function (s) {
      if (idx[s.phase] === undefined) { idx[s.phase] = out.length; out.push({ name: s.phase, kind: s.kind, steps: [] }); }
      out[idx[s.phase]].steps.push(s);
    });
    return out;
  }

  function countSteps(t) {
    return t.phases.reduce(function (n, p) { return n + p.steps.length; }, 0);
  }

  function categories(templates) {
    var seen = {}, out = [];
    templates.forEach(function (t) { if (!seen[t.category]) { seen[t.category] = 1; out.push(t.category); } });
    return out;
  }

  var api = {
    parseStep: parseStep, stepToLine: stepToLine, normalizeTemplate: normalizeTemplate,
    mergeTemplates: mergeTemplates, buildJobSteps: buildJobSteps, groupByPhase: groupByPhase,
    countSteps: countSteps, categories: categories, newStepId: newStepId, SHARED_KINDS: SHARED_KINDS
  };
  root.IOTemplates = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
