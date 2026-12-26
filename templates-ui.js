/* Inside Out — templates-ui: list and edit the job checklists in the app.
   Edits are saved to the database as an override of the default in
   scripts/templates-data.js, so "Reset to default" always works.
   Editing a template changes NEW jobs only; jobs already created keep their steps. */
(function (root) {
  'use strict';
  var IO = root.IO, esc = IO.esc;
  var draft = null;          // the template being edited (deep copy)
  var KINDS = { tools: 'Tools & materials', protect: 'Protect', work: 'Work', cleanup: 'Clean-up', walkout: 'Walk-out' };
  var PROOFS = { photo: 'Photo', video: 'Video', videoPair: 'Start + end video', check: 'Checkbox' };

  function isDefault(id) { return (root.IO_TEMPLATES || []).some(function (t) { return t.id === id; }); }
  function override(id) { return IOStore.templateOverrides().filter(function (t) { return t.id === id; })[0]; }

  IO.views.templates = {
    title: 'Templates', nav: 'templates',
    render: function () {
      var ts = IO.templates();
      var hidden = IOStore.templateOverrides().filter(function (o) { return o.deleted && isDefault(o.id); });
      var html = '<p class="small muted" style="margin-bottom:12px">These are the checklists new jobs are built from. Change any step, proof type or tip. Jobs already started keep their own steps.</p>' +
        '<button class="btn primary block" data-action="tpl-new" style="margin-bottom:8px">+ New template</button>';
      IOTemplates.categories(ts).forEach(function (cat) {
        html += '<h3>' + esc(cat) + '</h3>';
        ts.filter(function (t) { return t.category === cat; }).forEach(function (t) {
          html += '<div class="card tap" data-action="tpl-edit" data-id="' + esc(t.id) + '"><div class="spread"><b>' + esc(t.name) + '</b>' +
            (t.custom ? '<span class="pill">Custom</span>' : t.edited ? '<span class="pill warn">Edited</span>' : '') + '</div>' +
            '<div class="small muted">' + IOTemplates.countSteps(t) + ' steps in ' + t.phases.length + ' sections' +
            (t.includes.length ? ' · includes ' + t.includes.length + ' more' : '') + '</div></div>';
        });
      });
      if (hidden.length) {
        html += '<h3>Hidden templates</h3>' + hidden.map(function (o) {
          var d = (root.IO_TEMPLATES || []).filter(function (t) { return t.id === o.id; })[0];
          return '<div class="card spread"><span>' + esc(d ? d.name : o.id) + '</span><button class="btn sm" data-action="tpl-restore" data-id="' + esc(o.id) + '">Restore</button></div>';
        }).join('');
      }
      return html;
    }
  };

  IO.actions['tpl-edit'] = function (el) {
    draft = JSON.parse(JSON.stringify(IO.template(el.getAttribute('data-id'))));
    IO.go('templateEdit', { id: draft.id });
  };
  IO.actions['tpl-new'] = function () {
    draft = IOTemplates.normalizeTemplate({
      id: 'custom-' + IOStore.newId(), name: 'New template', category: 'Custom', description: '',
      phases: [
        { kind: 'tools', name: 'Tools & materials', steps: ['C | '] },
        { kind: 'protect', name: 'Protect the house', steps: [] },
        { kind: 'work', name: 'Work', steps: ['P | '] },
        { kind: 'cleanup', name: 'Clean-up', steps: [] },
        { kind: 'walkout', name: 'Walk-out', steps: [] }
      ]
    });
    draft.phases.forEach(function (p) { p.steps = p.steps.length ? [{ proof: p.kind === 'tools' ? 'check' : 'photo', text: '', tip: '', minHours: 0 }] : []; });
    draft.isNew = true;
    IO.go('templateEdit', { id: draft.id });
  };
  IO.actions['tpl-restore'] = function (el) {
    IOStore.removeTemplateOverride(el.getAttribute('data-id')).then(function () { IO.toast('Template restored'); IO.render(true); }, IO.fail);
  };

  // ── Editor ────────────────────────────────────────────────────────────────
  IO.views.templateEdit = {
    form: true,
    title: function () { return draft ? draft.name : 'Template'; },
    render: function (p) {
      if (!draft || draft.id !== p.id) {
        var t = IO.template(p.id);
        if (!t) return '<div class="empty">Template not found.</div>';
        draft = JSON.parse(JSON.stringify(t));
      }
      var d = draft;
      var html = '<div class="card">' +
        '<label class="f">Name</label><input class="input" data-ed="name" value="' + esc(d.name) + '"/>' +
        '<label class="f">Category</label><input class="input" data-ed="category" value="' + esc(d.category) + '" list="cat-list"/>' +
        '<datalist id="cat-list">' + IOTemplates.categories(IO.templates()).map(function (c) { return '<option value="' + esc(c) + '">'; }).join('') + '</datalist>' +
        '<label class="f">Short description</label><input class="input" data-ed="description" value="' + esc(d.description) + '"/>' +
        (d.includes.length ? '<div class="small muted" style="margin-top:10px">Also pulls in: ' + d.includes.map(function (inc) {
          var t = IO.template(inc.id); return esc(t ? t.name : inc.id) + (inc.skip.length ? ' (without ' + esc(inc.skip.join(', ')) + ')' : '');
        }).join('; ') + '</div>' : '') + '</div>';

      d.phases.forEach(function (ph, i) {
        html += '<div class="ed-phase"><div class="row">' +
          '<input class="input" data-ed="phase:' + i + ':name" value="' + esc(ph.name) + '" style="font-weight:700" aria-label="Section name" placeholder="Section name"/>' +
          '</div><div class="row" style="margin-top:6px">' +
          '<span class="tiny">Type</span><select class="input" data-ed="phase:' + i + ':kind" style="width:auto" aria-label="Section type">' + Object.keys(KINDS).map(function (k) {
            return '<option value="' + k + '"' + (ph.kind === k ? ' selected' : '') + '>' + KINDS[k] + '</option>';
          }).join('') + '</select>' +
          '<div class="ed-tools"><button data-action="ed-phase-move" data-i="' + i + '" data-dir="-1" aria-label="Move section up">&#8593;</button>' +
          '<button data-action="ed-phase-move" data-i="' + i + '" data-dir="1" aria-label="Move section down">&#8595;</button>' +
          '<button data-action="ed-phase-del" data-i="' + i + '" aria-label="Delete section">&#128465;</button></div></div>';
        ph.steps.forEach(function (s, j) {
          var at = 'data-i="' + i + '" data-j="' + j + '"';
          html += '<div class="ed-step"><div class="row">' +
            '<select class="input" data-ed="step:' + i + ':' + j + ':proof">' + Object.keys(PROOFS).map(function (k) {
              return '<option value="' + k + '"' + (s.proof === k ? ' selected' : '') + '>' + PROOFS[k] + '</option>';
            }).join('') + '</select>' +
            (s.proof === 'videoPair' ? '<input class="input" type="number" min="1" step="1" style="width:76px" data-ed="step:' + i + ':' + j + ':minHours" value="' + esc(s.minHours || 24) + '"/><span class="tiny">hours apart</span>' : '') +
            '<div class="ed-tools"><button data-action="ed-step-move" ' + at + ' data-dir="-1" aria-label="Move step up">&#8593;</button>' +
            '<button data-action="ed-step-move" ' + at + ' data-dir="1" aria-label="Move step down">&#8595;</button>' +
            '<button data-action="ed-step-del" ' + at + ' aria-label="Delete step">&#10005;</button></div></div>' +
            '<textarea class="input" rows="2" style="margin-top:6px;min-height:0" data-ed="step:' + i + ':' + j + ':text" placeholder="What to do">' + esc(s.text) + '</textarea>' +
            '<input class="input" style="margin-top:6px" data-ed="step:' + i + ':' + j + ':tip" value="' + esc(s.tip) + '" placeholder="What good looks like (optional tip)"/></div>';
        });
        html += '<button class="btn sm" style="margin-top:8px" data-action="ed-step-add" data-i="' + i + '">+ Add step</button></div>';
      });
      html += '<button class="btn block" data-action="ed-phase-add">+ Add section</button>' +
        '<div class="stack" style="margin-top:16px"><button class="btn primary big block" data-action="ed-save">Save template</button>' +
        '<button class="btn block" data-action="ed-preview">Preview as a job</button>' +
        '<button class="btn block" data-action="ed-copy">Copy as text</button>' +
        '<button class="btn block" data-action="ed-duplicate">Duplicate</button>' +
        (!d.isNew && isDefault(d.id) && override(d.id) ? '<button class="btn block" data-action="ed-reset">Reset to the original checklist</button>' : '') +
        (!d.isNew ? '<button class="btn block danger" data-action="ed-delete">' + (isDefault(d.id) ? 'Hide this template' : 'Delete this template') + '</button>' : '') +
        '</div>';
      return html;
    },
    after: function (el) {
      el.addEventListener('input', bind);
      el.addEventListener('change', function (e) {
        bind(e);
        if (/:proof$/.test(e.target.getAttribute('data-ed') || '')) IO.render(true);
      });
    }
  };

  function bind(e) {
    var key = e.target.getAttribute && e.target.getAttribute('data-ed');
    if (!key || !draft) return;
    var p = key.split(':'), val = e.target.value;
    if (p.length === 1) { draft[p[0]] = val; if (p[0] === 'name') document.getElementById('title').textContent = val; return; }
    if (p[0] === 'phase') { draft.phases[+p[1]][p[2]] = val; return; }
    var s = draft.phases[+p[1]].steps[+p[2]];
    if (p[3] === 'minHours') s.minHours = Math.max(1, Number(val) || 24);
    else {
      s[p[3]] = val;
      if (p[3] === 'proof') s.minHours = val === 'videoPair' ? (s.minHours || 24) : 0;
    }
  }
  function keepScroll(fn) { var y = window.scrollY; fn(); IO.render(true); window.scrollTo(0, y); }
  function num(el, k) { return +el.getAttribute('data-' + k); }

  IO.actions['ed-step-add'] = function (el) {
    keepScroll(function () { var ph = draft.phases[num(el, 'i')]; ph.steps.push({ proof: ph.kind === 'tools' ? 'check' : 'photo', text: '', tip: '', minHours: 0 }); });
  };
  IO.actions['ed-step-del'] = function (el) {
    var s = draft.phases[num(el, 'i')].steps[num(el, 'j')];
    if (s.text && !confirm('Delete this step?\n\n' + s.text)) return;
    keepScroll(function () { draft.phases[num(el, 'i')].steps.splice(num(el, 'j'), 1); });
  };
  IO.actions['ed-step-move'] = function (el) {
    keepScroll(function () {
      var steps = draft.phases[num(el, 'i')].steps, j = num(el, 'j'), k = j + num(el, 'dir');
      if (k < 0 || k >= steps.length) return;
      var t = steps[j]; steps[j] = steps[k]; steps[k] = t;
    });
  };
  IO.actions['ed-phase-add'] = function () {
    keepScroll(function () { draft.phases.splice(Math.max(0, draft.phases.length - 2), 0, { kind: 'work', name: 'New section', steps: [{ proof: 'photo', text: '', tip: '', minHours: 0 }] }); });
  };
  IO.actions['ed-phase-del'] = function (el) {
    var ph = draft.phases[num(el, 'i')];
    if (!confirm('Delete the section "' + ph.name + '" and its ' + ph.steps.length + ' steps?')) return;
    keepScroll(function () { draft.phases.splice(num(el, 'i'), 1); });
  };
  IO.actions['ed-phase-move'] = function (el) {
    keepScroll(function () {
      var i = num(el, 'i'), k = i + num(el, 'dir');
      if (k < 0 || k >= draft.phases.length) return;
      var t = draft.phases[i]; draft.phases[i] = draft.phases[k]; draft.phases[k] = t;
    });
  };

  function cleaned() {
    var t = JSON.parse(JSON.stringify(draft));
    delete t.isNew; delete t.edited; delete t.custom; delete t.deleted;
    t.phases.forEach(function (ph) {
      ph.steps = ph.steps.filter(function (s) { return String(s.text).trim(); })
        .map(function (s) { return { proof: s.proof, text: s.text.trim(), tip: (s.tip || '').trim(), minHours: s.proof === 'videoPair' ? (s.minHours || 24) : 0 }; });
    });
    t.updatedBy = IO.me();
    return t;
  }
  IO.actions['ed-save'] = function () {
    if (!draft.name.trim()) { IO.toast('Give the template a name', true); return; }
    IOStore.saveTemplate(cleaned()).then(function () {
      draft.isNew = false; IO.toast('Template saved. New jobs will use it.'); IO.back();
    }, IO.fail);
  };
  IO.actions['ed-reset'] = function () {
    if (!confirm('Throw away the changes made in the app and go back to the original checklist?')) return;
    IOStore.removeTemplateOverride(draft.id).then(function () { draft = null; IO.toast('Back to the original'); IO.back(); }, IO.fail);
  };
  IO.actions['ed-delete'] = function () {
    var def = isDefault(draft.id);
    if (!confirm(def ? 'Hide "' + draft.name + '"? You can restore it from the bottom of the Templates list.' : 'Delete "' + draft.name + '"?')) return;
    var p = def ? IOStore.saveTemplate({ id: draft.id, deleted: true, name: draft.name, phases: [] }) : IOStore.removeTemplateOverride(draft.id);
    p.then(function () { draft = null; IO.toast(def ? 'Hidden' : 'Deleted'); IO.back(); }, IO.fail);
  };
  IO.actions['ed-duplicate'] = function () {
    var copy = cleaned();
    copy.id = 'custom-' + IOStore.newId(); copy.name = draft.name + ' (copy)';
    draft = IOTemplates.normalizeTemplate(copy); draft.isNew = true;
    IO.go('templateEdit', { id: draft.id }, { replace: true });
    IO.toast('Copy made. Save it to keep it.');
  };
  IO.actions['ed-copy'] = function () {
    var t = cleaned();
    var text = t.name + '\n' + t.phases.map(function (ph) {
      return '\n[' + ph.kind + '] ' + ph.name + '\n' + ph.steps.map(IOTemplates.stepToLine).join('\n');
    }).join('\n');
    (navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject()).then(function () { IO.toast('Copied'); }, function () {
      IO.openSheet('<textarea class="input" style="min-height:50vh">' + esc(text) + '</textarea><button class="btn block" data-action="close-sheet" style="margin-top:10px">Close</button>');
    });
  };
  IO.actions['ed-preview'] = function () {
    var t = IOTemplates.normalizeTemplate(cleaned());
    var others = IO.templates().filter(function (x) { return x.id !== t.id; });
    var steps = IOTemplates.buildJobSteps([t.id], others.concat([t]));
    IO.openSheet('<h3 style="margin-top:0">' + esc(t.name) + ': ' + steps.length + ' steps</h3>' +
      IOTemplates.groupByPhase(steps).map(function (ph) {
        return '<div class="card"><b>' + esc(ph.name) + '</b>' + ph.steps.map(function (s) {
          return '<div class="small" style="margin-top:6px">' + IO.proofPill(s) + ' ' + esc(s.text) + '</div>';
        }).join('') + '</div>';
      }).join('') + '<button class="btn block" data-action="close-sheet">Close</button>');
  };
})(window);
