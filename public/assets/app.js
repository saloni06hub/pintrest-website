(() => {
  const grid = document.getElementById('grid');
  const sentinel = document.getElementById('sentinel');

  const modal = document.getElementById('modal');
  const modalBackdrop = document.getElementById('modalBackdrop');
  const modalClose = document.getElementById('modalClose');
  const modalImg = document.getElementById('modalImg');
  const modalTitle = document.getElementById('modalTitle');
  const modalDesc = document.getElementById('modalDesc');
  const metaGrid = document.getElementById('metaGrid');
  const downloadBtn = document.getElementById('downloadBtn');
  const openOriginal = document.getElementById('openOriginal');
  const year = document.getElementById('year');
  const quoteText = document.getElementById('quoteText');
  const quoteAuthor = document.getElementById('quoteAuthor');
  const headerQuote = document.querySelector('.header-quote');
  const strip = document.getElementById('strip');
  const searchForm = document.getElementById('searchForm');
  const searchInput = document.getElementById('searchInput');
  const searchClear = document.getElementById('searchClear');
  const searchMeta = document.getElementById('searchMeta');
  const chips = document.getElementById('chips');
  const suggestions = document.getElementById('suggestions');

  const savedToggle = document.getElementById('savedToggle');
  const authOpen = document.getElementById('authOpen');
  const userBox = document.getElementById('userBox');
  const userEmail = document.getElementById('userEmail');
  const logoutBtn = document.getElementById('logoutBtn');

  const saveBtn = document.getElementById('saveBtn');

  const authModal = document.getElementById('authModal');
  const authBackdrop = document.getElementById('authBackdrop');
  const authClose = document.getElementById('authClose');
  const tabLogin = document.getElementById('tabLogin');
  const tabRegister = document.getElementById('tabRegister');
  const loginForm = document.getElementById('loginForm');
  const registerForm = document.getElementById('registerForm');
  const authStatus = document.getElementById('authStatus');
  const loginEmail = document.getElementById('loginEmail');
  const loginPassword = document.getElementById('loginPassword');
  const regEmail = document.getElementById('regEmail');
  const regPassword = document.getElementById('regPassword');

  const categoryFilter = (document.body?.dataset?.category || '').trim().toLowerCase() || '';

  const api = async (url, options = {}) => {
    const res = await fetch(url, { credentials: 'include', ...options });
    return res;
  };

  if (year) year.textContent = String(new Date().getFullYear());

  function initQuotes() {
    if (!quoteText || !quoteAuthor || !headerQuote) return;

    const reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const quotes = [
      { text: 'Light turns moments into keepsakes.', author: 'VAELO' },
      { text: 'Compose with patience; let the scene breathe.', author: 'anyaVista' },
      { text: 'A good photograph is quiet, then unforgettable.', author: 'VAELO' },
      { text: 'Chase softness, keep the details honest.', author: 'anyaVista' },
      { text: 'Nature never repeats the same light twice.', author: 'VAELO' },
    ];

    let idx = 0;
    function showNext() {
      idx = (idx + 1) % quotes.length;
      const q = quotes[idx];

      if (!reduceMotion) {
        headerQuote.classList.remove('is-swapping');
        // Force reflow so animation re-triggers
        void headerQuote.offsetWidth;
        headerQuote.classList.add('is-swapping');
      }

      quoteText.textContent = q.text;
      quoteAuthor.textContent = `— ${q.author}`;
    }

    // Start a moment after load so the first paint feels intentional.
    if (!reduceMotion) {
      setTimeout(() => showNext(), 1200);
    }
    setInterval(showNext, 7000);
  }

  initQuotes();
  async function initHeroSlideshow() {
    const heroSlideshow = document.getElementById('heroSlideshow');
    if (!heroSlideshow) return;
    if (categoryFilter) return; // only on main page

    let items = [];
    try {
      const res = await api('/api/photos?offset=0&limit=12');
      if (!res.ok) return;
      const data = await res.json();
      items = (data.items || []).slice(0, 6);
    } catch {
      return;
    }

    if (!items.length) return;

    const filters = ['filter-soft', 'filter-mute', 'filter-gold', 'filter-cool'];
    const slides = items.map((photo, index) => {
      const div = document.createElement('div');
      div.className = 'hero-slide';
      div.style.backgroundImage = `url(${photo.src})`;
      const f = filters[index % filters.length];
      div.classList.add(f);
      heroSlideshow.appendChild(div);
      return div;
    });

    const heroSection = document.querySelector('.hero');
    if (heroSection) heroSection.classList.add('has-slideshow');

    let current = 0;
    slides[current].classList.add('is-active');

    setInterval(() => {
      const prev = current;
      current = (current + 1) % slides.length;
      slides[prev].classList.remove('is-active');
      slides[current].classList.add('is-active');
    }, 6000);
  }

  initHeroSlideshow();

  const state = {
    loading: false,
    offset: 0,
    nextOffset: 0,
    done: false,
    limit: 18,
  };

  const loadedIds = new Set();
  const domById = new Map();
  let currentQuery = '';
  let savedOnly = false;
  let currentPhotoId = null;

  const tagCounts = new Map();
  const cameraCounts = new Map();
  const savedIds = new Set();

  const LOCAL_SAVES_KEY = 'vaelo_saved_photo_ids';

  function loadLocalSaves() {
    try {
      const raw = window.localStorage.getItem(LOCAL_SAVES_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return;
      savedIds.clear();
      parsed.forEach((id) => {
        if (id != null) savedIds.add(id);
      });
    } catch {
      // ignore storage errors
    }
  }

  function saveLocalSaves() {
    try {
      const arr = Array.from(savedIds);
      window.localStorage.setItem(LOCAL_SAVES_KEY, JSON.stringify(arr));
    } catch {
      // ignore storage errors
    }
  }

  const rowHeight = parseInt(getComputedStyle(document.documentElement).getPropertyValue('--row-height'), 10) || 8;
  const gap = parseInt(getComputedStyle(document.documentElement).getPropertyValue('--grid-gap'), 10) || 18;

  loadLocalSaves();

  function pickTileFactor(img) {
    const w = img.naturalWidth || 1;
    const h = img.naturalHeight || 1;
    const ratio = h / w;

    // Keep an asymmetrical masonry vibe, but avoid extreme sizes.
    if (ratio >= 1.25) return 1.35; // tall-ish
    if (ratio <= 0.85) return 0.72; // wide-ish
    return 1.0; // square-ish
  }

  function setCardSize(card, factor) {
    const width = card.getBoundingClientRect().width;
    if (!width) return;

    const height = Math.round(width * factor);
    card.style.setProperty('--card-height', `${height}px`);
    const span = Math.ceil((height + gap) / (rowHeight + gap));
    card.style.gridRowEnd = `span ${span}`;
  }

  function buildMetaRow(label, value) {
    const wrapper = document.createElement('div');
    const dt = document.createElement('dt');
    const dd = document.createElement('dd');
    dt.textContent = label;
    dd.textContent = value || '—';
    wrapper.appendChild(dt);
    wrapper.appendChild(dd);
    return wrapper;
  }

  function openModal(photo) {
    modal.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';

    currentPhotoId = photo.id;

    modalImg.src = photo.src;
    modalTitle.textContent = photo.title || 'Untitled';
    modalDesc.textContent = photo.description || '';

    metaGrid.innerHTML = '';
    const exif = photo.exif || {};

    metaGrid.appendChild(buildMetaRow('Camera', exif.cameraModel || exif.cameraMake ? `${exif.cameraMake || ''} ${exif.cameraModel || ''}`.trim() : null));
    metaGrid.appendChild(buildMetaRow('Lens', exif.lensModel));
    metaGrid.appendChild(buildMetaRow('ISO', exif.iso));
    metaGrid.appendChild(buildMetaRow('Shutter', exif.shutterSpeed));
    metaGrid.appendChild(buildMetaRow('Aperture', exif.aperture));
    metaGrid.appendChild(buildMetaRow('Focal length', exif.focalLength));
    metaGrid.appendChild(buildMetaRow('Captured', exif.capturedAt ? new Date(exif.capturedAt).toLocaleString() : null));

    downloadBtn.href = `/api/photos/${photo.id}/download`;
    openOriginal.href = photo.src;

    syncSaveButton();

    // Close on escape
    window.addEventListener('keydown', onKeydown);
  }

  async function openPhotoById(id) {
    const detailsRes = await fetch(`/api/photos/${id}`);
    if (!detailsRes.ok) return;
    const details = await detailsRes.json();
    openModal(details);
  }

  function closeModal() {
    modal.setAttribute('aria-hidden', 'true');
    document.body.style.overflow = '';
    modalImg.src = '';
    currentPhotoId = null;
    window.removeEventListener('keydown', onKeydown);
  }

  function onKeydown(e) {
    if (e.key === 'Escape') closeModal();
  }

  modalBackdrop?.addEventListener('click', closeModal);
  modalClose?.addEventListener('click', closeModal);

  async function fetchPage() {
    if (state.loading || state.done) return;
    state.loading = true;

    const url = new URL('/api/photos', window.location.origin);
    url.searchParams.set('offset', String(state.offset));
    url.searchParams.set('limit', String(state.limit));
    if (categoryFilter) url.searchParams.set('category', categoryFilter);

    const res = await api(url);
    if (!res.ok) {
      state.loading = false;
      return;
    }

    const data = await res.json();
    const items = data.items || [];

    items.forEach(addCard);

    // Re-apply search after adding new items.
    applySearch(currentQuery);
    renderChips();

    state.nextOffset = data.nextOffset;
    state.offset = state.nextOffset ?? state.offset;
    state.done = data.nextOffset == null;
    state.loading = false;

    if (state.done) {
      sentinel.style.display = 'none';
    }
  }

  function addCard(photo) {
    if (loadedIds.has(photo.id)) return;
    loadedIds.add(photo.id);

    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'card';
    card.setAttribute('aria-label', `Open ${photo.title || 'photo'}`);

    const img = document.createElement('img');
    img.loading = 'lazy';
    img.decoding = 'async';
    img.alt = photo.title || 'Photograph';
    img.src = photo.src;

    card.appendChild(img);

    const dl = document.createElement('button');
    dl.type = 'button';
    dl.className = 'card-dl';
    dl.setAttribute('aria-label', 'Download');
    dl.textContent = '↓';
    dl.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      window.location.href = `/api/photos/${photo.id}/download`;
    });
    card.appendChild(dl);

    card.addEventListener('click', async () => {
      await openPhotoById(photo.id);
    });

    grid.appendChild(card);

    img.addEventListener('load', () => {
      const factor = pickTileFactor(img);
      card.dataset.factor = String(factor);
      setCardSize(card, factor);
    });

    // Add thumbnail into the horizontal scroller
    let thumb = null;
    if (strip) {
      thumb = document.createElement('button');
      thumb.type = 'button';
      thumb.className = 'thumb';
      thumb.setAttribute('role', 'listitem');
      thumb.setAttribute('aria-label', `Open ${photo.title || 'photo'}`);

      const tImg = document.createElement('img');
      tImg.loading = 'lazy';
      tImg.decoding = 'async';
      tImg.alt = photo.title || 'Thumbnail';
      tImg.src = photo.src;

      thumb.appendChild(tImg);
      thumb.addEventListener('click', () => openPhotoById(photo.id));

      // Wheel -> horizontal scroll feel
      thumb.addEventListener('wheel', (e) => {
        if (!strip) return;
        if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
          strip.scrollLeft += e.deltaY;
          e.preventDefault();
        }
      }, { passive: false });

      strip.appendChild(thumb);
    }

    const exif = photo.exif || {};
    const searchText = [
      photo.title,
      photo.description,
      (photo.tags || []).join(' '),
      exif.cameraMake,
      exif.cameraModel,
      exif.lensModel,
      exif.iso,
      exif.shutterSpeed,
      exif.aperture,
      exif.focalLength,
    ]
      .filter((v) => v !== null && v !== undefined)
      .map((v) => String(v))
      .join(' ')
      .toLowerCase();

    domById.set(photo.id, { card, thumb, searchText });

    // Build counts for chips/suggestions
    (photo.tags || []).forEach((t) => {
      const key = String(t).toLowerCase();
      tagCounts.set(key, (tagCounts.get(key) || 0) + 1);
    });
    const cam = (exif.cameraModel || exif.cameraMake || '').toString().trim();
    if (cam) {
      const key = cam.toLowerCase();
      cameraCounts.set(key, (cameraCounts.get(key) || 0) + 1);
    }
  }

  function applySearch(query) {
    const q = String(query || '').trim().toLowerCase();
    currentQuery = q;

    let visible = 0;
    let total = 0;

    domById.forEach(({ card, thumb, searchText }, id) => {
      total += 1;
      const matchText = !q || searchText.includes(q);
      const matchSaved = !savedOnly || savedIds.has(id);
      const match = matchText && matchSaved;
      if (match) visible += 1;
      card.hidden = !match;
      if (thumb) thumb.hidden = !match;
    });

    if (searchMeta) {
      if (!q) {
        searchMeta.textContent = savedOnly ? `Showing ${visible} saved photos (loaded).` : '';
      } else {
        searchMeta.textContent = savedOnly
          ? `Showing ${visible} saved photos (loaded) for “${query}”.`
          : `Showing ${visible} of ${total} loaded photos for “${query}”.`;
      }
    }
  }

  function initSearch() {
    if (!searchInput) return;

    searchInput.addEventListener('input', () => {
      applySearch(searchInput.value);
      renderSuggestions(searchInput.value);
    });

    searchClear?.addEventListener('click', () => {
      searchInput.value = '';
      applySearch('');
      hideSuggestions();
      searchInput.focus();
    });

    searchForm?.addEventListener('submit', (e) => {
      e.preventDefault();
      applySearch(searchInput.value);
      hideSuggestions();
    });

    searchInput.addEventListener('focus', () => renderSuggestions(searchInput.value));
    searchInput.addEventListener('blur', () => {
      // Give click on suggestion time to register
      setTimeout(() => hideSuggestions(), 160);
    });
  }

  function hideSuggestions() {
    if (!suggestions) return;
    suggestions.hidden = true;
    suggestions.innerHTML = '';
  }

  function renderSuggestions(raw) {
    if (!suggestions) return;
    const q = String(raw || '').trim().toLowerCase();
    if (!q || q.length < 2) {
      hideSuggestions();
      return;
    }

    const items = [];
    const seen = new Set();

    // Match tags
    for (const [tag, count] of tagCounts) {
      if (items.length >= 4) break;
      if (!tag.includes(q)) continue;
      const key = `tag:${tag}`;
      if (seen.has(key)) continue;
      seen.add(key);
      items.push({ type: 'Tag', value: tag, label: `${tag}`, meta: `${count} photos` });
    }

    // Match camera
    for (const [cam, count] of cameraCounts) {
      if (items.length >= 6) break;
      if (!cam.includes(q)) continue;
      const key = `cam:${cam}`;
      if (seen.has(key)) continue;
      seen.add(key);
      items.push({ type: 'Camera', value: cam, label: cam, meta: `${count} photos` });
    }

    if (!items.length) {
      hideSuggestions();
      return;
    }

    suggestions.innerHTML = '';
    items.forEach((it) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'sugg-item';
      btn.setAttribute('role', 'option');
      btn.innerHTML = `<span class="sugg-k">${escapeHtml(it.label)}</span><span class="sugg-t">${escapeHtml(it.type)}</span>`;
      btn.addEventListener('click', () => {
        searchInput.value = it.value;
        applySearch(it.value);
        hideSuggestions();
        searchInput.focus();
      });
      suggestions.appendChild(btn);
    });

    suggestions.hidden = false;
  }

  function escapeHtml(str) {
    return String(str)
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
      .replaceAll("'", '&#39;');
  }

  function renderChips() {
    if (!chips) return;
    chips.innerHTML = '';

    const chipAll = makeChip('All', () => {
      savedOnly = false;
      savedToggle?.setAttribute('aria-pressed', 'false');
      savedToggle?.classList.remove('is-active');
      applySearch(searchInput?.value || '');
      setActiveChip(chipAll);
    });
    chips.appendChild(chipAll);
    setActiveChip(chipAll);

    const chipSaved = makeChip('Saved', () => {
      savedOnly = true;
      savedToggle?.setAttribute('aria-pressed', 'true');
      applySearch(searchInput?.value || '');
      setActiveChip(chipSaved);
    });
    chips.appendChild(chipSaved);

    // Top tags
    const topTags = [...tagCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([tag]) => tag);

    topTags.forEach((tag) => {
      chips.appendChild(makeChip(`#${tag}`, () => {
        if (searchInput) searchInput.value = tag;
        applySearch(tag);
      }));
    });
  }

  function makeChip(label, onClick) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'chip';
    btn.textContent = label;
    btn.addEventListener('click', onClick);
    return btn;
  }

  function setActiveChip(activeBtn) {
    if (!chips) return;
    chips.querySelectorAll('.chip').forEach((b) => b.classList.remove('is-active'));
    activeBtn.classList.add('is-active');
  }

  async function refreshAuth() {
    const res = await api('/api/auth/me');
    if (!res.ok) return;
    const data = await res.json();
    const user = data.user;

    if (user) {
      if (authOpen) authOpen.hidden = true;
      if (userBox) userBox.hidden = false;
      if (userEmail) userEmail.textContent = user.email;
    } else {
      if (authOpen) authOpen.hidden = false;
      if (userBox) userBox.hidden = true;
      if (userEmail) userEmail.textContent = '';
    }
  }

  async function refreshSaves() {
    const res = await api('/api/saves');
    if (!res.ok) return;
    const data = await res.json();
    savedIds.clear();
    (data.ids || []).forEach((id) => savedIds.add(id));
    applySearch(searchInput?.value || '');
    syncSaveButton();
  }

  function openAuth() {
    if (!authModal) return;
    authModal.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';
    setAuthStatus('');
    loginEmail?.focus();
  }

  function closeAuth() {
    if (!authModal) return;
    authModal.setAttribute('aria-hidden', 'true');
    document.body.style.overflow = '';
    setAuthStatus('');
  }

  function setAuthStatus(msg) {
    if (!authStatus) return;
    authStatus.textContent = msg || '';
  }

  function setTab(which) {
    const login = which === 'login';
    tabLogin?.classList.toggle('is-active', login);
    tabRegister?.classList.toggle('is-active', !login);
    tabLogin?.setAttribute('aria-selected', login ? 'true' : 'false');
    tabRegister?.setAttribute('aria-selected', !login ? 'true' : 'false');
    if (loginForm) loginForm.hidden = !login;
    if (registerForm) registerForm.hidden = login;
  }

  async function login(email, password) {
    const res = await api('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Login failed');
    return data;
  }

  async function register(email, password) {
    const res = await api('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Register failed');
    return data;
  }

  async function logout() {
    await api('/api/auth/logout', { method: 'POST' });
  }

  function syncSaveButton() {
    if (!saveBtn) return;
    if (!currentPhotoId) {
      saveBtn.disabled = true;
      saveBtn.textContent = 'Save';
      return;
    }
    saveBtn.disabled = false;
    const isSaved = savedIds.has(currentPhotoId);
    saveBtn.textContent = isSaved ? 'Saved' : 'Save';
  }

  async function toggleSave() {
    if (!currentPhotoId) return;

    const isSaved = savedIds.has(currentPhotoId);
    if (isSaved) {
      savedIds.delete(currentPhotoId);
    } else {
      savedIds.add(currentPhotoId);
    }

    saveLocalSaves();
    applySearch(searchInput?.value || '');
    syncSaveButton();
  }

  function resizeAllCards() {
    const cards = grid.querySelectorAll('.card');
    cards.forEach((card) => {
      const factor = Number(card.dataset.factor || 1);
      setCardSize(card, factor);
    });
  }

  // Infinite scroll
  const io = new IntersectionObserver((entries) => {
    if (entries.some((e) => e.isIntersecting)) fetchPage();
  }, { rootMargin: '900px' });

  io.observe(sentinel);

  window.addEventListener('resize', () => {
    // Debounce-ish without extra state: let layout settle.
    window.requestAnimationFrame(resizeAllCards);
  });

  // Initial
  initSearch();
  renderChips();

  // Saved button now just opens the saved page; no login required.
  savedToggle?.addEventListener('click', () => {
    window.location.href = '/saved.html';
  });

  authOpen?.addEventListener('click', openAuth);
  authBackdrop?.addEventListener('click', closeAuth);
  authClose?.addEventListener('click', closeAuth);
  tabLogin?.addEventListener('click', () => setTab('login'));
  tabRegister?.addEventListener('click', () => setTab('register'));

  loginForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      setAuthStatus('Logging in...');
      await login(loginEmail?.value || '', loginPassword?.value || '');
      setAuthStatus('Logged in.');
      await refreshAuth();
      closeAuth();
    } catch (err) {
      setAuthStatus(err.message || 'Login failed');
    }
  });

  registerForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      setAuthStatus('Creating account...');
      await register(regEmail?.value || '', regPassword?.value || '');
      setAuthStatus('Account created.');
      await refreshAuth();
      closeAuth();
    } catch (err) {
      setAuthStatus(err.message || 'Register failed');
    }
  });

  logoutBtn?.addEventListener('click', async () => {
    await logout();
    await refreshAuth();
  });

  saveBtn?.addEventListener('click', toggleSave);

  // Highlight active category link in the sidebar
  const currentPath = window.location.pathname;
  document.querySelectorAll('.sidebar-link').forEach((link) => {
    const href = link.getAttribute('href') || '';
    if (!href) return;
    try {
      const url = new URL(href, window.location.origin);
      if (url.pathname === currentPath) {
        link.classList.add('is-active');
      }
    } catch {
      // ignore bad URLs
    }
  });

  refreshAuth();
  fetchPage();
})();
