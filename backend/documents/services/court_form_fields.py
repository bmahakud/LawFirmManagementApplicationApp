"""Field discovery and synchronization shared by court form renderers."""

FIELD_BRIDGE = """
<script>
(function () {
  const controls = () => Array.from(document.querySelectorAll(
    'input[data-field], textarea[data-field], input[name], textarea[name]'
  )).filter(el => !['button', 'submit', 'file', 'reset'].includes(el.type));
  const nameOf = el => el.dataset.field || el.name;
  const humanize = name => name.replaceAll('_', ' ').replace(/^./, ch => ch.toUpperCase());
  const describe = () => {
    const fields = new Map();
    for (const el of controls()) {
      const name = nameOf(el);
      if (!name) continue;
      if (!fields.has(name)) {
        const label = el.getAttribute('aria-label') || el.labels?.[0]?.textContent.trim() || humanize(name);
        const longText = el.tagName === 'TEXTAREA';
        fields.set(name, { name, label, onForm: !el.hidden, type: ['checkbox', 'radio'].includes(el.type) ? el.type : longText ? 'textarea' : 'text',
          page: Number(el.closest('.page[id], .sheet[id]')?.id.slice(1)) || 0, options: [] });
      }
      if (el.type === 'radio') {
        const option = { value: el.value, label: el.labels?.[0]?.textContent.trim() || humanize(el.value) };
        fields.get(name).options.push(option);
      }
    }
    return Array.from(fields.values());
  };
  const values = () => {
    const result = Object.create(null);
    for (const el of controls()) {
      const name = nameOf(el);
      if (el.type === 'radio' && !el.checked) {
        if (!Object.hasOwn(result, name)) result[name] = '';
      } else if (el.type === 'checkbox') {
        result[name] = el.checked ? (el.value || 'yes') : '';
      } else {
        result[name] = el.value;
      }
    }
    return result;
  };
  window.courtFormFields = { values };

  window.addEventListener('message', event => {
    if (event.source !== window.parent || !event.data) return;
    const { type, values: changes, name } = event.data;
    if (type === 'GET_COURT_FORM_FIELDS') {
      window.parent.postMessage({ type: 'COURT_FORM_FIELDS', fields: describe(), values: values() }, event.origin);
    }
    if (type === 'FOCUS_COURT_FORM_FIELD') {
      const el = controls().find(control => nameOf(control) === name && !control.hidden);
      if (el) {
        el.scrollIntoView({ block: 'center', inline: 'nearest' });
        el.focus({ preventScroll: true });
      }
    }
    if (type === 'SET_COURT_FORM_FIELD_VALUES' && changes) {
      for (const el of controls()) {
        const name = nameOf(el);
        if (!Object.hasOwn(changes, name)) continue;
        const value = String(changes[name] ?? '');
        if (el.type === 'radio') el.checked = value === el.value;
        else if (el.type === 'checkbox') el.checked = !!value;
        else if (el.value !== value) el.value = value;
      }
    }
  });
  // Repeated fields share a saved key. Keep the edit controls in sync.
  document.addEventListener('input', event => {
    const el = event.target;
    if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) ||
        !nameOf(el) || el.type === 'radio' || el.type === 'checkbox') return;
    for (const other of controls()) {
      if (other !== el && nameOf(other) === nameOf(el)) other.value = el.value;
    }
  }, true);
})();
</script>
"""
