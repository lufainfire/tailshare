(() => {
  const itemList = document.getElementById('itemList');
  const emptyHint = document.getElementById('emptyHint');
  const connStatus = document.getElementById('connStatus');
  const dropzone = document.getElementById('dropzone');
  const fileInput = document.getElementById('fileInput');
  const folderInput = document.getElementById('folderInput');
  const pickFilesBtn = document.getElementById('pickFilesBtn');
  const pickFolderBtn = document.getElementById('pickFolderBtn');
  const uploadStatus = document.getElementById('uploadStatus');
  const textForm = document.getElementById('textForm');
  const textLabel = document.getElementById('textLabel');
  const textContent = document.getElementById('textContent');
  const connectBtn = document.getElementById('connectBtn');
  const connectPanel = document.getElementById('connectPanel');
  const addrList = document.getElementById('addrList');
  const qrWrap = document.getElementById('qrWrap');
  const toast = document.getElementById('toast');
  const installBtn = document.getElementById('installBtn');
  const androidApkLink = document.getElementById('androidApkLink');

  const itemsById = new Map();

  function showToast(msg) {
    toast.textContent = msg;
    toast.classList.add('show');
    toast.classList.remove('hidden');
    clearTimeout(toast._timer);
    toast._timer = setTimeout(() => toast.classList.remove('show'), 2200);
  }

  function fmtSize(bytes) {
    if (bytes == null) return '';
    const units = ['B', 'KB', 'MB', 'GB'];
    let v = bytes, i = 0;
    while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
    return `${v.toFixed(v < 10 && i > 0 ? 1 : 0)} ${units[i]}`;
  }

  function fmtTime(ts) {
    const d = new Date(ts);
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
  }

  function iconIdFor(item) {
    if (item.kind === 'text') return 'i-note';
    if (item.kind === 'folder') return 'i-folder';
    return 'i-file';
  }

  function svgIcon(id, size = 18) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'icon');
    svg.setAttribute('width', size);
    svg.setAttribute('height', size);
    const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    use.setAttribute('href', `#${id}`);
    svg.appendChild(use);
    return svg;
  }

  function renderItem(item) {
    const li = document.createElement('li');
    li.className = 'item';
    li.dataset.id = item.id;

    const time = document.createElement('div');
    time.className = 'item-time';
    time.textContent = fmtTime(item.createdAt);

    const icon = svgIcon(iconIdFor(item), 17);
    icon.classList.add('item-icon');

    const body = document.createElement('div');
    body.className = 'item-body';

    const name = document.createElement('div');
    name.className = 'item-name';
    name.textContent = item.kind === 'text' ? item.label : item.name;
    body.appendChild(name);

    if (item.kind === 'folder') {
      const meta = document.createElement('div');
      meta.className = 'item-meta';
      meta.textContent = `${item.fileCount} file${item.fileCount === 1 ? '' : 's'}, ${fmtSize(item.size)}`;
      body.appendChild(meta);
    } else if (item.kind === 'file') {
      const meta = document.createElement('div');
      meta.className = 'item-meta';
      meta.textContent = fmtSize(item.size);
      body.appendChild(meta);
    }

    if (item.kind === 'text') {
      const content = document.createElement('div');
      content.className = 'item-text-content';
      content.textContent = item.content;
      body.appendChild(content);
    }

    const actions = document.createElement('div');
    actions.className = 'item-actions';

    if (item.kind === 'text') {
      const copyBtn = document.createElement('button');
      copyBtn.className = 'icon-btn';
      copyBtn.title = 'Copy';
      copyBtn.appendChild(svgIcon('i-copy', 16));
      copyBtn.onclick = async () => {
        try {
          await navigator.clipboard.writeText(item.content);
          showToast('Copied to clipboard');
        } catch {
          showToast('Could not copy — select the text manually');
        }
      };
      actions.appendChild(copyBtn);
    } else {
      const dlBtn = document.createElement('a');
      dlBtn.className = 'icon-btn';
      dlBtn.title = 'Download';
      dlBtn.appendChild(svgIcon('i-download', 16));
      dlBtn.href = `/api/download/${item.id}`;
      actions.appendChild(dlBtn);
    }

    const delBtn = document.createElement('button');
    delBtn.className = 'icon-btn danger';
    delBtn.title = 'Remove';
    delBtn.appendChild(svgIcon('i-close', 14));
    delBtn.onclick = () => deleteItem(item.id);
    actions.appendChild(delBtn);

    li.appendChild(time);
    li.appendChild(icon);
    li.appendChild(body);
    li.appendChild(actions);
    return li;
  }

  function addItem(item, { prepend = true } = {}) {
    if (itemsById.has(item.id)) return;
    itemsById.set(item.id, item);
    const li = renderItem(item);
    if (prepend) itemList.prepend(li);
    else itemList.appendChild(li);
    emptyHint.classList.toggle('hidden', itemsById.size > 0);
  }

  function removeItemFromDom(id) {
    itemsById.delete(id);
    const el = itemList.querySelector(`[data-id="${id}"]`);
    if (el) el.remove();
    emptyHint.classList.toggle('hidden', itemsById.size > 0);
  }

  async function deleteItem(id) {
    try {
      await fetch(`/api/items/${id}`, { method: 'DELETE' });
      removeItemFromDom(id);
    } catch {
      showToast('Delete failed');
    }
  }

  async function loadItems() {
    const res = await fetch('/api/items');
    const data = await res.json();
    itemList.innerHTML = '';
    itemsById.clear();
    for (const item of data) addItem(item, { prepend: false });
  }

  // ---- WebSocket live sync, with a polling fallback ----
  // Some networks (particularly mobile) can't always sustain a WebSocket
  // upgrade even when plain HTTP works fine. Rather than leaving the UI
  // silently stale forever in that case, fall back to polling for updates
  // while continuing to retry the WebSocket in the background — the moment
  // it connects, polling stops and push updates take back over.
  const WS_RETRY_MIN_MS = 1000;
  const WS_RETRY_MAX_MS = 15000;
  const POLL_INTERVAL_MS = 4000;
  let wsRetryDelay = WS_RETRY_MIN_MS;
  let pollTimer = null;

  function startPolling() {
    if (pollTimer) return;
    pollTimer = setInterval(loadItems, POLL_INTERVAL_MS);
  }

  function stopPolling() {
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
  }

  function connectWS() {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const ws = new WebSocket(`${proto}://${location.host}/ws`);

    ws.onopen = () => {
      connStatus.textContent = 'live';
      connStatus.classList.add('live');
      wsRetryDelay = WS_RETRY_MIN_MS;
      stopPolling();
    };
    ws.onclose = () => {
      connStatus.textContent = 'reconnecting…';
      connStatus.classList.remove('live');
      startPolling();
      setTimeout(connectWS, wsRetryDelay);
      wsRetryDelay = Math.min(wsRetryDelay * 1.5, WS_RETRY_MAX_MS);
    };
    ws.onerror = () => ws.close();
    ws.onmessage = (ev) => {
      const { type, payload } = JSON.parse(ev.data);
      if (type === 'init') {
        itemList.innerHTML = '';
        itemsById.clear();
        for (const item of payload) addItem(item, { prepend: false });
      } else if (type === 'item-added') {
        addItem(payload);
      } else if (type === 'item-removed') {
        removeItemFromDom(payload.id);
      }
    };
  }

  // ---- uploads ----
  // Dropping a folder (which uploads top-level files and sub-folders as
  // separate requests) or starting a second upload before the first one's
  // "Done."/"Upload failed." message has faded can run uploadFiles/
  // uploadFolder concurrently. Each call used to schedule its own
  // unconditional "clear the status text" timeout, so an earlier upload's
  // timer could wipe out a later upload's still-relevant message. Tagging
  // each call with a token and only clearing if it's still the latest one
  // fixes that.
  let uploadStatusToken = 0;

  function setUploadStatus(text, { autoClearMs } = {}) {
    const token = ++uploadStatusToken;
    uploadStatus.textContent = text;
    if (autoClearMs != null) {
      setTimeout(() => {
        if (uploadStatusToken === token) uploadStatus.textContent = '';
      }, autoClearMs);
    }
    return token;
  }

  async function uploadFiles(fileArr) {
    if (!fileArr.length) return;
    const form = new FormData();
    for (const f of fileArr) form.append('files', f);
    setUploadStatus(`Uploading ${fileArr.length} file${fileArr.length > 1 ? 's' : ''}…`);
    try {
      const res = await fetch('/api/files', { method: 'POST', body: form });
      if (!res.ok) throw new Error(await res.text());
      setUploadStatus('Done.', { autoClearMs: 2000 });
      showToast('Sent');
    } catch (err) {
      setUploadStatus('Upload failed.', { autoClearMs: 2000 });
      showToast('Upload failed');
      console.error(err);
    }
  }

  async function uploadFolder(fileArr) {
    if (!fileArr.length) return;
    const form = new FormData();
    const paths = [];
    let folderName = 'folder';
    for (const f of fileArr) {
      form.append('files', f);
      const rel = f.webkitRelativePath || f.name;
      paths.push(rel);
      if (rel.includes('/')) folderName = rel.split('/')[0];
    }
    form.append('paths', JSON.stringify(paths));
    form.append('folderName', folderName);
    setUploadStatus(`Uploading folder "${folderName}" (${fileArr.length} files)…`);
    try {
      const res = await fetch('/api/folder', { method: 'POST', body: form });
      if (!res.ok) throw new Error(await res.text());
      setUploadStatus('Done.', { autoClearMs: 2000 });
      showToast('Sent');
    } catch (err) {
      setUploadStatus('Upload failed.', { autoClearMs: 2000 });
      showToast('Upload failed');
      console.error(err);
    }
  }

  pickFilesBtn.onclick = () => fileInput.click();
  pickFolderBtn.onclick = () => folderInput.click();

  fileInput.onchange = () => {
    uploadFiles([...fileInput.files]);
    fileInput.value = '';
  };
  folderInput.onchange = () => {
    uploadFolder([...folderInput.files]);
    folderInput.value = '';
  };

  ['dragenter', 'dragover'].forEach((evt) =>
    dropzone.addEventListener(evt, (e) => {
      e.preventDefault();
      dropzone.classList.add('drag-over');
    })
  );
  ['dragleave', 'drop'].forEach((evt) =>
    dropzone.addEventListener(evt, (e) => {
      e.preventDefault();
      dropzone.classList.remove('drag-over');
    })
  );

  dropzone.addEventListener('drop', async (e) => {
    const dt = e.dataTransfer;
    if (!dt) return;

    // Try to detect folder drops via webkitGetAsEntry; fall back to flat file list.
    const items = dt.items ? [...dt.items] : [];
    const entries = items.map((it) => it.webkitGetAsEntry && it.webkitGetAsEntry()).filter(Boolean);

    if (entries.length && entries.some((en) => en.isDirectory)) {
      const collected = [];
      await Promise.all(entries.map((entry) => walkEntry(entry, '', collected)));
      const plainFiles = collected.filter((c) => !c.relPath.includes('/'));
      const folderFiles = collected.filter((c) => c.relPath.includes('/'));

      if (plainFiles.length) await uploadFiles(plainFiles.map((c) => c.file));
      if (folderFiles.length) {
        // Group by top-level folder name so multiple dropped folders upload separately.
        const groups = new Map();
        for (const c of folderFiles) {
          const top = c.relPath.split('/')[0];
          if (!groups.has(top)) groups.set(top, []);
          const file = c.file;
          file.__relPath = c.relPath;
          groups.get(top).push(file);
        }
        for (const [, files] of groups) {
          files.forEach((f) => Object.defineProperty(f, 'webkitRelativePath', { value: f.__relPath, configurable: true }));
          await uploadFolder(files);
        }
      }
      return;
    }

    await uploadFiles([...dt.files]);
  });

  function walkEntry(entry, prefix, out) {
    return new Promise((resolve) => {
      if (entry.isFile) {
        entry.file((file) => {
          out.push({ relPath: prefix ? `${prefix}/${entry.name}` : entry.name, file });
          resolve();
        }, resolve);
      } else if (entry.isDirectory) {
        const reader = entry.createReader();
        const all = [];
        const readBatch = () => {
          reader.readEntries(async (batch) => {
            if (!batch.length) {
              await Promise.all(all.map((e) => walkEntry(e, prefix ? `${prefix}/${entry.name}` : entry.name, out)));
              resolve();
              return;
            }
            all.push(...batch);
            readBatch();
          }, resolve);
        };
        readBatch();
      } else {
        resolve();
      }
    });
  }

  textForm.onsubmit = async (e) => {
    e.preventDefault();
    const content = textContent.value;
    const label = textLabel.value;
    if (!content.trim()) return;
    try {
      const res = await fetch('/api/text', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content, label }),
      });
      if (!res.ok) throw new Error(await res.text());
      textContent.value = '';
      textLabel.value = '';
      showToast('Sent');
    } catch (err) {
      showToast('Failed to share text');
      console.error(err);
    }
  };

  // ---- connect panel (address + QR) ----
  connectBtn.onclick = async () => {
    const isHidden = connectPanel.classList.contains('hidden');
    connectPanel.classList.toggle('hidden');
    if (isHidden && !addrList.childElementCount) {
      try {
        const res = await fetch('/api/connect-info');
        const { addresses, androidApkUrl } = await res.json();
        addrList.innerHTML = '';
        if (androidApkUrl) {
          androidApkLink.href = androidApkUrl;
          androidApkLink.classList.remove('hidden');
        } else {
          androidApkLink.classList.add('hidden');
        }
        const list = addresses.length ? addresses : [{ label: 'Local', url: location.origin }];
        let primaryUrl = null;
        for (const { label, url, note } of list) {
          if (!primaryUrl) primaryUrl = url;
          const row = document.createElement('div');
          row.className = 'addr-row';
          const top = document.createElement('div');
          top.className = 'addr-row-top';
          const span = document.createElement('span');
          span.className = 'addr-label';
          span.textContent = label;
          const a = document.createElement('a');
          a.href = url;
          a.textContent = url;
          top.appendChild(span);
          top.appendChild(a);
          row.appendChild(top);
          if (note) {
            const noteEl = document.createElement('p');
            noteEl.className = 'addr-note';
            noteEl.textContent = note;
            row.appendChild(noteEl);
          }
          addrList.appendChild(row);
        }
        if (primaryUrl) {
          const img = document.createElement('img');
          img.width = 220;
          img.height = 220;
          img.alt = 'QR code to open tailshare';
          img.src = `/api/qr.png?url=${encodeURIComponent(primaryUrl)}`;
          qrWrap.innerHTML = '';
          qrWrap.appendChild(img);
        }
      } catch {
        addrList.innerHTML = '<p class="pairing-hint">Could not detect a network address.</p>';
      }
    }
  };

  // ---- installable PWA support ----
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').catch((err) => console.warn('SW registration failed', err));
  }

  let deferredInstallPrompt = null;
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    installBtn.classList.remove('hidden');
  });
  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    installBtn.classList.add('hidden');
    showToast('Installed — find tailshare on your home screen');
  });
  installBtn.onclick = async () => {
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt();
    await deferredInstallPrompt.userChoice;
    deferredInstallPrompt = null;
    installBtn.classList.add('hidden');
  };

  loadItems();
  connectWS();
})();
