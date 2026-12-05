(() => {
  const statusEl = document.getElementById('status');
  const qrArea = document.getElementById('qrArea');
  const urlEl = document.getElementById('url');
  const openBtn = document.getElementById('openBtn');
  const toggleBtn = document.getElementById('toggleBtn');
  const quitBtn = document.getElementById('quitBtn');

  let lastPrimaryUrl = null;

  function render(state) {
    lastPrimaryUrl = state.primaryUrl;

    statusEl.textContent = state.running ? 'running' : 'stopped';
    statusEl.classList.toggle('running', state.running);

    toggleBtn.textContent = state.running ? 'Stop server' : 'Start server';
    openBtn.disabled = !state.primaryUrl;

    qrArea.innerHTML = '';
    if (state.running && state.primaryUrl) {
      const img = document.createElement('img');
      img.alt = 'QR code to open tailshare';
      img.src = `http://localhost:${state.port}/api/qr.png?url=${encodeURIComponent(state.primaryUrl)}`;
      qrArea.appendChild(img);
      urlEl.textContent = state.primaryUrl;
    } else {
      const placeholder = document.createElement('span');
      placeholder.className = 'placeholder';
      placeholder.textContent = state.running
        ? 'Server is up, but not answering yet…'
        : 'Server is stopped.';
      qrArea.appendChild(placeholder);
      urlEl.textContent = '';
    }
  }

  async function refresh() {
    const state = await window.tailshareAPI.getState();
    render(state);
  }

  openBtn.onclick = () => {
    if (lastPrimaryUrl) window.tailshareAPI.openExternal(lastPrimaryUrl);
  };

  toggleBtn.onclick = async () => {
    toggleBtn.disabled = true;
    const state = await window.tailshareAPI.toggleServer();
    toggleBtn.disabled = false;
    render(state);
  };

  quitBtn.onclick = () => window.tailshareAPI.quit();

  window.tailshareAPI.onRefresh(refresh);
  refresh();
})();
