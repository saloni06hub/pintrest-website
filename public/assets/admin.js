(() => {
  const uploadForm = document.getElementById('uploadForm');
  const statusEl = document.getElementById('status');
  const list = document.getElementById('list');
  const refreshBtn = document.getElementById('refreshBtn');
  const rescanBtn = document.getElementById('rescanBtn');

  function setStatus(msg) {
    if (statusEl) statusEl.textContent = msg || '';
  }

  async function fetchAll() {
    const res = await fetch('/api/admin/photos');
    if (!res.ok) {
      setStatus('Failed to load photos.');
      return [];
    }
    const data = await res.json();
    return data.items || [];
  }

  function makeItemCard(photo) {
    const wrap = document.createElement('div');
    wrap.className = 'item';

    const img = document.createElement('img');
    img.src = photo.src;
    img.alt = photo.title || 'Photo';
    img.loading = 'lazy';

    const meta = document.createElement('div');
    meta.className = 'meta';

    const title = document.createElement('strong');
    title.textContent = photo.title || 'Untitled';

    const desc = document.createElement('div');
    desc.className = 'small';
    desc.textContent = photo.description || '(no description)';

    const titleInput = document.createElement('input');
    titleInput.value = photo.title || '';
    titleInput.placeholder = 'Title';

    const descInput = document.createElement('textarea');
    descInput.value = photo.description || '';
    descInput.placeholder = 'Description';

    const tagsInput = document.createElement('input');
    tagsInput.value = (photo.tags || []).join(', ');
    tagsInput.placeholder = 'tags, like, this';

    const actions = document.createElement('div');
    actions.className = 'actions';

    const saveBtn = document.createElement('button');
    saveBtn.type = 'button';
    saveBtn.className = 'btn';
    saveBtn.textContent = 'Save';

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'btn btn-danger';
    delBtn.textContent = 'Delete';

    saveBtn.addEventListener('click', async () => {
      setStatus('Saving...');
      const res = await fetch(`/api/admin/photos/${photo.id}` , {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: titleInput.value,
          description: descInput.value,
          tags: tagsInput.value.split(',').map(t => t.trim()).filter(Boolean)
        })
      });
      if (!res.ok) {
        setStatus('Save failed.');
        return;
      }
      setStatus('Saved.');
      const updated = await res.json();
      title.textContent = updated.title || 'Untitled';
      desc.textContent = updated.description || '(no description)';
      setTimeout(() => setStatus(''), 1200);
    });

    delBtn.addEventListener('click', async () => {
      const ok = confirm('Delete this photo? This removes the file from disk.');
      if (!ok) return;
      setStatus('Deleting...');
      const res = await fetch(`/api/admin/photos/${photo.id}`, { method: 'DELETE' });
      if (!res.ok) {
        setStatus('Delete failed.');
        return;
      }
      wrap.remove();
      setStatus('Deleted.');
      setTimeout(() => setStatus(''), 1200);
    });

    actions.appendChild(saveBtn);
    actions.appendChild(delBtn);

    meta.appendChild(title);
    meta.appendChild(desc);
    meta.appendChild(document.createElement('hr')).style.opacity = '0.2';

    meta.appendChild(labelWrap('Title', titleInput));
    meta.appendChild(labelWrap('Tags', tagsInput));
    meta.appendChild(labelWrap('Description', descInput));
    meta.appendChild(actions);

    wrap.appendChild(img);
    wrap.appendChild(meta);

    return wrap;
  }

  function labelWrap(label, inputEl) {
    const wrap = document.createElement('div');
    const l = document.createElement('label');
    l.textContent = label;
    l.style.marginTop = '10px';
    wrap.appendChild(l);
    wrap.appendChild(inputEl);
    return wrap;
  }

  async function render() {
    const items = await fetchAll();
    list.innerHTML = '';
    items.forEach((p) => list.appendChild(makeItemCard(p)));
  }

  uploadForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    setStatus('Uploading...');

    const form = new FormData(uploadForm);
    const res = await fetch('/api/admin/photos', {
      method: 'POST',
      body: form,
    });

    if (!res.ok) {
      setStatus('Upload failed.');
      return;
    }

    setStatus('Uploaded.');
    uploadForm.reset();
    await render();
    setTimeout(() => setStatus(''), 1200);
  });

  refreshBtn?.addEventListener('click', render);

  rescanBtn?.addEventListener('click', async () => {
    setStatus('Rescanning /photos...');
    const res = await fetch('/api/admin/rescan', { method: 'POST' });
    if (!res.ok) {
      setStatus('Rescan failed.');
      return;
    }
    const data = await res.json();
    setStatus(`Rescan complete. Added ${data.added}. Total ${data.total}.`);
    await render();
    setTimeout(() => setStatus(''), 2500);
  });

  render();
})();
