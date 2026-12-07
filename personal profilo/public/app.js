(() => {
  'use strict';

  const state = {
    portfolio: null,
    isOwner: false,
    previewAsViewer: false,
    projectFilter: 'All',
    docFilter: 'All',
    slideIndex: 0,
    confirmCallback: null,
    roleTimer: null,
    statsAnimated: false
  };

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  function canEdit() {
    return state.isOwner && !state.previewAsViewer;
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatBytes(bytes) {
    const num = Number(bytes) || 0;
    if (num < 1024) return `${num} B`;
    if (num < 1024 * 1024) return `${(num / 1024).toFixed(1)} KB`;
    return `${(num / (1024 * 1024)).toFixed(2)} MB`;
  }

  function toast(message, isError = false) {
    const stack = $('#toast-stack');
    const el = document.createElement('div');
    el.className = `toast${isError ? ' toast-error' : ''}`;
    el.textContent = message;
    stack.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transform = 'translateY(8px)';
      el.style.transition = 'opacity 0.25s ease, transform 0.25s ease';
      setTimeout(() => el.remove(), 260);
    }, 3200);
  }

  async function api(url, options = {}) {
    const res = await fetch(url, {
      credentials: 'same-origin',
      ...options
    });
    const isJson = (res.headers.get('content-type') || '').includes('application/json');
    const payload = isJson ? await res.json() : null;
    if (!res.ok) {
      throw new Error(payload?.error || `Request failed (${res.status})`);
    }
    return payload;
  }

  // ---- THEME ----
  function initTheme() {
    const saved = localStorage.getItem('portfolio_theme') || 'dark';
    document.documentElement.setAttribute('data-theme', saved);
    $('#theme-toggle').addEventListener('click', () => {
      const current = document.documentElement.getAttribute('data-theme');
      const next = current === 'dark' ? 'light' : 'dark';
      document.documentElement.setAttribute('data-theme', next);
      localStorage.setItem('portfolio_theme', next);
    });
  }

  // ---- PRELOADER ----
  function dismissPreloader() {
    const preloader = $('#preloader');
    if (!preloader) return;
    setTimeout(() => preloader.classList.add('is-done'), 550);
  }

  // ---- SCROLL & POINTER ANIMATIONS ----
  function initMotionEffects() {
    const header = $('#site-header');
    const progress = $('#scroll-progress');

    window.addEventListener(
      'scroll',
      () => {
        const scrollTop = window.scrollY || document.documentElement.scrollTop;
        const maxScroll = document.documentElement.scrollHeight - window.innerHeight;
        const pct = maxScroll > 0 ? Math.min(100, (scrollTop / maxScroll) * 100) : 0;
        progress.style.width = `${pct}%`;
        header.classList.toggle('scrolled', scrollTop > 20);
      },
      { passive: true }
    );

    // Pointer spotlight
    const spotlight = $('#cursor-spotlight');
    if (window.matchMedia('(pointer: fine)').matches && spotlight) {
      window.addEventListener(
        'pointermove',
        (e) => {
          document.body.classList.add('pointer-active');
          spotlight.style.left = `${e.clientX}px`;
          spotlight.style.top = `${e.clientY}px`;
        },
        { passive: true }
      );
    }

    // 3D Tilt & specular shine on cards
    bindTiltCards();

    // Magnetic buttons
    $$('.magnetic').forEach((btn) => {
      btn.addEventListener('pointermove', (e) => {
        const rect = btn.getBoundingClientRect();
        const dx = (e.clientX - rect.left - rect.width / 2) * 0.14;
        const dy = (e.clientY - rect.top - rect.height / 2) * 0.14;
        btn.style.transform = `translate(${dx}px, ${dy}px)`;
      });
      btn.addEventListener('pointerleave', () => {
        btn.style.transform = '';
      });
    });

    // Ambient Hero Constellation Canvas
    initHeroCanvas();
  }

  function bindTiltCards() {
    if (!window.matchMedia('(pointer: fine)').matches) return;
    $$('.tilt-card').forEach((card) => {
      if (card.dataset.tiltBound) return;
      card.dataset.tiltBound = '1';
      card.addEventListener('pointermove', (e) => {
        const rect = card.getBoundingClientRect();
        const x = (e.clientX - rect.left) / rect.width;
        const y = (e.clientY - rect.top) / rect.height;
        const rotY = (x - 0.5) * 10;
        const rotX = (0.5 - y) * 10;
        card.style.transform = `perspective(900px) rotateX(${rotX}deg) rotateY(${rotY}deg) translateY(-3px)`;
        card.style.setProperty('--mx', `${x * 100}%`);
        card.style.setProperty('--my', `${y * 100}%`);
      });
      card.addEventListener('pointerleave', () => {
        card.style.transform = '';
      });
    });
  }

  function initHeroCanvas() {
    const canvas = $('#hero-canvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    let width = 0;
    let height = 0;
    const mouse = { x: -9999, y: -9999 };
    const particles = [];
    const COUNT = 48;

    function resize() {
      width = canvas.width = canvas.offsetWidth;
      height = canvas.height = canvas.offsetHeight;
    }

    resize();
    window.addEventListener('resize', resize);
    window.addEventListener(
      'pointermove',
      (e) => {
        const rect = canvas.getBoundingClientRect();
        mouse.x = e.clientX - rect.left;
        mouse.y = e.clientY - rect.top;
      },
      { passive: true }
    );

    for (let i = 0; i < COUNT; i++) {
      particles.push({
        x: Math.random() * (width || 1000),
        y: Math.random() * (height || 700),
        vx: (Math.random() - 0.5) * 0.38,
        vy: (Math.random() - 0.5) * 0.38,
        r: Math.random() * 1.9 + 0.8
      });
    }

    function tick() {
      ctx.clearRect(0, 0, width, height);
      const isDark = document.documentElement.getAttribute('data-theme') !== 'light';
      const dotColor = isDark ? 'rgba(214, 178, 110, 0.55)' : 'rgba(158, 120, 50, 0.45)';
      const lineBase = isDark ? '214, 178, 110' : '158, 120, 50';

      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        p.x += p.vx;
        p.y += p.vy;
        if (p.x < 0 || p.x > width) p.vx *= -1;
        if (p.y < 0 || p.y > height) p.vy *= -1;

        const dxm = mouse.x - p.x;
        const dym = mouse.y - p.y;
        const distM = Math.hypot(dxm, dym);
        if (distM < 150 && distM > 1) {
          p.x -= (dxm / distM) * 0.45;
          p.y -= (dym / distM) * 0.45;
        }

        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fillStyle = dotColor;
        ctx.fill();

        for (let j = i + 1; j < particles.length; j++) {
          const q = particles[j];
          const d = Math.hypot(p.x - q.x, p.y - q.y);
          if (d < 130) {
            ctx.beginPath();
            ctx.moveTo(p.x, p.y);
            ctx.lineTo(q.x, q.y);
            ctx.strokeStyle = `rgba(${lineBase}, ${(1 - d / 130) * 0.18})`;
            ctx.lineWidth = 1;
            ctx.stroke();
          }
        }
      }
      requestAnimationFrame(tick);
    }

    requestAnimationFrame(tick);
  }

  function observeReveals() {
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('in-view');

            if (entry.target.id === 'stats-grid' && !state.statsAnimated) {
              state.statsAnimated = true;
              animateCounters();
            }

            if (entry.target.classList.contains('skill-group')) {
              $$('.skill-fill', entry.target).forEach((bar) => {
                bar.style.width = `${bar.dataset.level || 80}%`;
              });
            }
          }
        });
      },
      { threshold: 0.14 }
    );

    $$('.reveal-up, .reveal-scale, #stats-grid, .skill-group').forEach((el) => observer.observe(el));
  }

  function animateCounters() {
    $$('.stat-value').forEach((el) => {
      const target = Number(el.dataset.value) || 0;
      const suffix = el.dataset.suffix || '';
      const isDecimal = !Number.isInteger(target);
      const start = performance.now();
      const duration = 1100;

      function step(now) {
        const t = Math.min(1, (now - start) / duration);
        const eased = 1 - Math.pow(1 - t, 3);
        const current = target * eased;
        el.textContent = `${isDecimal ? current.toFixed(1) : Math.round(current)}${suffix}`;
        if (t < 1) requestAnimationFrame(step);
      }

      requestAnimationFrame(step);
    });
  }

  // ---- KINETIC ROLE TYPEWRITER ----
  function startRoleRotator(roles) {
    if (state.roleTimer) clearTimeout(state.roleTimer);
    const el = $('#hero-role-rotator');
    const items = Array.isArray(roles) && roles.length ? roles : ['Software Developer'];
    let idx = 0;
    let charIdx = items[0].length;
    let deleting = true;

    el.textContent = items[0];

    function loop() {
      const word = items[idx % items.length];
      if (deleting) {
        charIdx = Math.max(0, charIdx - 1);
        el.textContent = word.slice(0, charIdx);
        if (charIdx === 0) {
          deleting = false;
          idx = (idx + 1) % items.length;
          state.roleTimer = setTimeout(loop, 260);
          return;
        }
        state.roleTimer = setTimeout(loop, 36);
      } else {
        charIdx = Math.min(word.length, charIdx + 1);
        el.textContent = word.slice(0, charIdx);
        if (charIdx === word.length) {
          deleting = true;
          state.roleTimer = setTimeout(loop, 2200);
          return;
        }
        state.roleTimer = setTimeout(loop, 62);
      }
    }

    state.roleTimer = setTimeout(loop, 2400);
  }

  // ---- ROLE ACCESS UI ----
  function updateRoleUI() {
    const editable = canEdit();

    $$('.owner-only').forEach((el) => {
      el.classList.toggle('hidden', !editable);
    });

    const badge = $('#mode-badge');
    const badgeText = $('#mode-badge-text');
    const loginBtn = $('#btn-owner-login');
    const logoutBtn = $('#btn-owner-logout');
    const previewBtn = $('#btn-preview-toggle');
    const settingsBtn = $('#btn-passcode-settings');
    const ownerRibbon = $('#owner-ribbon');
    const footerAccess = $('#footer-access-text');
    const footerOwnerBtn = $('#btn-footer-owner');
    const vaultNote = $('#vault-permission-note');

    if (state.isOwner) {
      loginBtn.classList.add('hidden');
      logoutBtn.classList.remove('hidden');
      previewBtn.classList.remove('hidden');
      settingsBtn.classList.remove('hidden');

      if (state.previewAsViewer) {
        badge.classList.remove('mode-owner');
        badgeText.textContent = 'Previewing Viewer';
        previewBtn.textContent = 'Back to Owner';
        ownerRibbon.classList.add('hidden');
        footerAccess.textContent = 'Previewing Public Viewer Mode (Read-Only)';
        vaultNote.textContent = 'Viewers can preview and download documents securely.';
      } else {
        badge.classList.add('mode-owner');
        badgeText.textContent = 'Owner Access';
        previewBtn.textContent = 'Preview Viewer';
        ownerRibbon.classList.remove('hidden');
        footerAccess.textContent = 'Owner Mode Active (Full Edit & Delete Access)';
        vaultNote.textContent = 'Owner Mode: upload new offer letters, edit metadata, or delete files below.';
      }
      footerOwnerBtn.textContent = 'Lock Owner Mode';
    } else {
      badge.classList.remove('mode-owner');
      badgeText.textContent = 'Viewer Mode';
      loginBtn.classList.remove('hidden');
      logoutBtn.classList.add('hidden');
      previewBtn.classList.add('hidden');
      settingsBtn.classList.add('hidden');
      ownerRibbon.classList.add('hidden');
      footerAccess.textContent = 'Public Viewer Access (Read-Only)';
      footerOwnerBtn.textContent = 'Owner Sign In';
      vaultNote.textContent = 'Viewers can preview and download documents securely.';
    }
  }

  // ---- RENDERERS ----
  function renderAll() {
    if (!state.portfolio) return;
    updateRoleUI();
    renderProfile();
    renderExperiences();
    renderProjects();
    renderDocumentsSlide();
    renderSkills();
    bindTiltCards();
    observeReveals();
  }

  function renderProfile() {
    const p = state.portfolio.profile;
    const docsCount = state.portfolio.documents.length;

    $('#preloader-monogram').textContent = p.monogram || 'PF';
    $('#nav-monogram').textContent = p.monogram || 'PF';
    $('#nav-name').textContent = p.name;
    $('#hero-name').textContent = p.name;
    $('#hero-headline').textContent = p.headline;
    $('#hero-availability').textContent = p.availability;
    $('#hero-bio').textContent = p.bio;
    $('#card-location').textContent = p.location;
    $('#card-monogram').textContent = p.monogram || 'PF';
    $('#hero-quote').textContent = `“${p.quote}”`;
    $('#hero-doc-count').textContent = `${docsCount} ${docsCount === 1 ? 'Verified File' : 'Verified Files'}`;

    $('#about-bio').textContent = p.bio;

    const linksHtml = [];
    if (p.github) {
      linksHtml.push(`<a class="btn btn-outline btn-sm" href="${escapeHtml(p.github)}" target="_blank" rel="noreferrer">GitHub ↗</a>`);
    }
    if (p.linkedin) {
      linksHtml.push(`<a class="btn btn-outline btn-sm" href="${escapeHtml(p.linkedin)}" target="_blank" rel="noreferrer">LinkedIn ↗</a>`);
    }
    if (p.website) {
      linksHtml.push(`<a class="btn btn-outline btn-sm" href="${escapeHtml(p.website)}" target="_blank" rel="noreferrer">Website ↗</a>`);
    }
    $('#about-social-links').innerHTML = linksHtml.join('');
    $('#contact-socials').innerHTML = linksHtml.join('');

    $('#stats-grid').innerHTML = (p.stats || [])
      .map(
        (stat) => `
      <div class="stat-card">
        <div class="stat-value" data-value="${escapeHtml(stat.value)}" data-suffix="${escapeHtml(stat.suffix || '')}">
          ${escapeHtml(stat.value)}${escapeHtml(stat.suffix || '')}
        </div>
        <div class="stat-label">${escapeHtml(stat.label)}</div>
      </div>`
      )
      .join('');
    state.statsAnimated = false;

    $('#contact-email-link').textContent = p.email;
    $('#contact-email-link').href = `mailto:${p.email}`;
    $('#contact-location').textContent = p.location;
    $('#footer-monogram').textContent = p.monogram || 'PF';
    $('#footer-name').textContent = p.name;
    $('#footer-year').textContent = String(new Date().getFullYear());

    startRoleRotator(p.roles);
  }

  function renderExperiences() {
    const list = $('#experience-list');
    const items = state.portfolio.experiences || [];
    if (!items.length) {
      list.innerHTML = `<div class="glass-panel empty-state">No experience entries added yet.</div>`;
      return;
    }

    list.innerHTML = items
      .map(
        (exp, idx) => `
      <article class="timeline-card reveal-up" style="--delay: ${Math.min(idx * 0.06, 0.3)}s">
        <div class="timeline-top">
          <div>
            <span class="pill-tag">${escapeHtml(exp.type || 'Role')}</span>
            <h3 class="timeline-role">${escapeHtml(exp.role)}</h3>
            <div class="timeline-org">${escapeHtml(exp.organization)}</div>
          </div>
          <div class="timeline-meta">
            <span class="mono-tag">${escapeHtml(exp.period)}</span>
            ${exp.location ? `<span class="mono-tag">· ${escapeHtml(exp.location)}</span>` : ''}
          </div>
        </div>
        <p class="timeline-summary">${escapeHtml(exp.summary)}</p>
        ${
          canEdit()
            ? `<div class="card-owner-actions">
                <button class="btn btn-outline btn-xs" data-edit-exp="${escapeHtml(exp.id)}" type="button">Edit</button>
                <button class="btn btn-danger btn-xs" data-del-exp="${escapeHtml(exp.id)}" type="button">Delete</button>
              </div>`
            : ''
        }
      </article>`
      )
      .join('');
  }

  function renderProjects() {
    const projects = state.portfolio.projects || [];
    const categories = ['All', ...new Set(projects.map((p) => p.category).filter(Boolean))];
    if (!categories.includes(state.projectFilter)) state.projectFilter = 'All';

    $('#project-filters').innerHTML = categories
      .map(
        (cat) => `
      <button type="button" class="filter-btn${state.projectFilter === cat ? ' active' : ''}" data-proj-filter="${escapeHtml(cat)}">
        ${escapeHtml(cat)}
      </button>`
      )
      .join('');

    const filtered =
      state.projectFilter === 'All'
        ? projects
        : projects.filter((p) => p.category === state.projectFilter);

    const grid = $('#projects-grid');
    if (!filtered.length) {
      grid.innerHTML = `<div class="glass-panel empty-state" style="grid-column: 1 / -1">No projects in this category yet.</div>`;
      return;
    }

    grid.innerHTML = filtered
      .map(
        (proj, idx) => `
      <article class="project-card tilt-card reveal-up" style="--delay: ${Math.min(idx * 0.06, 0.3)}s">
        <div>
          <div class="project-top">
            <span class="pill-tag">${escapeHtml(proj.category)}</span>
            <span class="mono-tag">${escapeHtml(proj.year)}</span>
          </div>
          <h3 class="project-title">${escapeHtml(proj.title)}</h3>
          <p class="project-summary">${escapeHtml(proj.summary)}</p>
        </div>
        <div>
          <div class="tag-row">
            ${(proj.tags || []).map((t) => `<span class="tech-tag">${escapeHtml(t)}</span>`).join('')}
          </div>
          <div class="project-links">
            ${proj.liveUrl ? `<a class="btn btn-outline btn-xs" href="${escapeHtml(proj.liveUrl)}" target="_blank" rel="noreferrer">Live Demo ↗</a>` : ''}
            ${proj.repoUrl ? `<a class="btn btn-ghost btn-xs" href="${escapeHtml(proj.repoUrl)}" target="_blank" rel="noreferrer">Source ↗</a>` : ''}
          </div>
          ${
            canEdit()
              ? `<div class="card-owner-actions">
                  <button class="btn btn-outline btn-xs" data-edit-proj="${escapeHtml(proj.id)}" type="button">Edit</button>
                  <button class="btn btn-danger btn-xs" data-del-proj="${escapeHtml(proj.id)}" type="button">Delete</button>
                </div>`
              : ''
          }
        </div>
      </article>`
      )
      .join('');
  }

  function getFilteredDocs() {
    const docs = state.portfolio.documents || [];
    if (state.docFilter === 'All') return docs;
    return docs.filter((d) => d.category === state.docFilter);
  }

  function renderDocPreviewMarkup(doc) {
    const url = `/api/files/${encodeURIComponent(doc.id)}`;
    const mime = (doc.mimeType || '').toLowerCase();
    if (mime.startsWith('image/')) {
      return `<img src="${url}" alt="${escapeHtml(doc.title)}" loading="lazy" />`;
    }
    if (mime === 'application/pdf') {
      return `<iframe src="${url}#view=FitH" title="${escapeHtml(doc.title)}"></iframe>`;
    }
    const ext = (doc.originalName || 'FILE').split('.').pop().toUpperCase();
    return `
      <div class="doc-file-fallback">
        <span class="doc-file-ext">${escapeHtml(ext)}</span>
        <p>${escapeHtml(doc.originalName)}</p>
        <a class="btn btn-outline btn-sm" href="${url}/download" download>Download to View</a>
      </div>`;
  }

  function renderDocumentsSlide() {
    const allDocs = state.portfolio.documents || [];
    const categories = ['All', ...new Set(allDocs.map((d) => d.category).filter(Boolean))];
    if (!categories.includes(state.docFilter)) state.docFilter = 'All';

    $('#doc-filters').innerHTML = categories
      .map(
        (cat) => `
      <button type="button" class="filter-btn${state.docFilter === cat ? ' active' : ''}" data-doc-filter="${escapeHtml(cat)}">
        ${escapeHtml(cat)}
      </button>`
      )
      .join('');

    const docs = getFilteredDocs();
    const track = $('#slide-track');
    const dots = $('#slide-dots');
    const thumbs = $('#slide-thumbs');

    if (!docs.length) {
      $('#slide-counter-text').textContent = 'SLIDE 00 / 00';
      track.style.transform = 'translateX(0%)';
      track.innerHTML = `
        <div class="doc-slide">
          <div class="empty-state" style="grid-column: 1 / -1">
            <h3>No Documents Uploaded Yet</h3>
            <p>${canEdit() ? 'Use the Upload Workspace above to add your Internship Offer Letter, Certificates, or Resume.' : 'The portfolio owner has not published documents in this category yet.'}</p>
          </div>
        </div>`;
      dots.innerHTML = '';
      thumbs.innerHTML = '';
      return;
    }

    if (state.slideIndex >= docs.length) state.slideIndex = docs.length - 1;
    if (state.slideIndex < 0) state.slideIndex = 0;

    track.innerHTML = docs
      .map(
        (doc) => `
      <div class="doc-slide">
        <div class="doc-stage-preview">
          ${renderDocPreviewMarkup(doc)}
        </div>
        <div class="doc-stage-info">
          <div>
            <span class="pill-tag">${escapeHtml(doc.category)}</span>
            <h3 class="doc-stage-title">${escapeHtml(doc.title)}</h3>
            <div class="doc-meta-grid">
              <div>
                <span class="meta-label">Issuing Organization</span>
                <strong>${escapeHtml(doc.issuer || 'Personal Archive')}</strong>
              </div>
              <div>
                <span class="meta-label">Issued Date</span>
                <strong>${escapeHtml(doc.issuedDate || '—')}</strong>
              </div>
              <div>
                <span class="meta-label">File Name</span>
                <strong title="${escapeHtml(doc.originalName)}">${escapeHtml(doc.originalName)}</strong>
              </div>
              <div>
                <span class="meta-label">Size</span>
                <strong>${formatBytes(doc.size)}</strong>
              </div>
            </div>
            <p class="doc-stage-desc">${escapeHtml(doc.description || 'Verified portfolio document available for inspection and download.')}</p>
          </div>

          <div>
            <div class="doc-stage-actions">
              <button class="btn btn-gold btn-sm" data-preview-doc="${escapeHtml(doc.id)}" type="button">
                Fullscreen Preview
              </button>
              <a class="btn btn-outline btn-sm" href="/api/files/${encodeURIComponent(doc.id)}/download" download>
                Download File
              </a>
            </div>
            ${
              canEdit()
                ? `<div class="card-owner-actions">
                    <button class="btn btn-outline btn-xs" data-edit-doc="${escapeHtml(doc.id)}" type="button">Edit Details</button>
                    <button class="btn btn-danger btn-xs" data-del-doc="${escapeHtml(doc.id)}" type="button">Delete File</button>
                  </div>`
                : ''
            }
          </div>
        </div>
      </div>`
      )
      .join('');

    dots.innerHTML = docs
      .map(
        (_, i) =>
          `<button type="button" class="slide-dot${i === state.slideIndex ? ' active' : ''}" data-go-slide="${i}" aria-label="Go to slide ${i + 1}"></button>`
      )
      .join('');

    thumbs.innerHTML = docs
      .map(
        (doc, i) => `
      <button type="button" class="thumb-btn${i === state.slideIndex ? ' active' : ''}" data-go-slide="${i}">
        <span class="thumb-index">${String(i + 1).padStart(2, '0')}</span>
        <span class="thumb-meta">
          <strong>${escapeHtml(doc.title)}</strong>
          <small>${escapeHtml(doc.category)} · ${formatBytes(doc.size)}</small>
        </span>
      </button>`
      )
      .join('');

    updateSlidePosition();
  }

  function updateSlidePosition() {
    const docs = getFilteredDocs();
    if (!docs.length) return;
    if (state.slideIndex < 0) state.slideIndex = docs.length - 1;
    if (state.slideIndex >= docs.length) state.slideIndex = 0;

    $('#slide-track').style.transform = `translateX(-${state.slideIndex * 100}%)`;
    $('#slide-counter-text').textContent = `SLIDE ${String(state.slideIndex + 1).padStart(2, '0')} / ${String(docs.length).padStart(2, '0')}`;

    $$('.slide-dot').forEach((d, i) => d.classList.toggle('active', i === state.slideIndex));
    $$('.thumb-btn').forEach((t, i) => t.classList.toggle('active', i === state.slideIndex));
  }

  function renderSkills() {
    const skills = state.portfolio.skills || [];
    const container = $('#skills-grid');
    if (!skills.length) {
      container.innerHTML = `<div class="glass-panel empty-state" style="grid-column: 1 / -1">No skills listed yet.</div>`;
      return;
    }

    const grouped = {};
    for (const s of skills) {
      const cat = s.category || 'Core';
      if (!grouped[cat]) grouped[cat] = [];
      grouped[cat].push(s);
    }

    container.innerHTML = Object.entries(grouped)
      .map(
        ([category, items]) => `
      <div class="skill-group reveal-up">
        <h3>${escapeHtml(category)}</h3>
        <div class="skill-list">
          ${items
            .map(
              (skill) => `
            <div class="skill-item">
              <div class="skill-row-top">
                <strong>${escapeHtml(skill.name)}</strong>
                <div style="display:flex;align-items:center;gap:0.45rem;">
                  <span class="mono-tag">${Number(skill.level)}%</span>
                  ${
                    canEdit()
                      ? `<button class="btn btn-ghost btn-xs" data-edit-skill="${escapeHtml(skill.id)}" type="button">Edit</button>
                         <button class="btn btn-danger btn-xs" data-del-skill="${escapeHtml(skill.id)}" type="button">×</button>`
                      : ''
                  }
                </div>
              </div>
              <div class="skill-bar">
                <div class="skill-fill" data-level="${Number(skill.level)}" style="width: ${Number(skill.level)}%"></div>
              </div>
            </div>`
            )
            .join('')}
        </div>
      </div>`
      )
      .join('');
  }

  // ---- MODALS ----
  function openModal(id) {
    $(`#${id}`).classList.remove('hidden');
    document.body.style.overflow = 'hidden';
  }

  function closeModal(id) {
    $(`#${id}`).classList.add('hidden');
    if ($$('.modal:not(.hidden)').length === 0) {
      document.body.style.overflow = '';
    }
  }

  function openConfirm(title, message, onConfirm) {
    $('#confirm-title').textContent = title;
    $('#confirm-message').textContent = message;
    state.confirmCallback = onConfirm;
    openModal('modal-confirm');
  }

  // ---- OWNER EDITOR MODAL BUILDER ----
  function openEditorModal({ kicker, title, fields, onSubmit }) {
    $('#editor-kicker').textContent = kicker;
    $('#editor-title').textContent = title;

    const container = $('#editor-fields');
    container.innerHTML = fields
      .map((f) => {
        if (f.type === 'textarea') {
          return `
            <div class="field">
              <label for="ed-${f.name}">${escapeHtml(f.label)}</label>
              <textarea id="ed-${f.name}" name="${f.name}" rows="${f.rows || 3}" ${f.required ? 'required' : ''}>${escapeHtml(f.value ?? '')}</textarea>
            </div>`;
        }
        if (f.type === 'select') {
          return `
            <div class="field">
              <label for="ed-${f.name}">${escapeHtml(f.label)}</label>
              <select id="ed-${f.name}" name="${f.name}">
                ${f.options
                  .map(
                    (opt) =>
                      `<option value="${escapeHtml(opt)}"${opt === f.value ? ' selected' : ''}>${escapeHtml(opt)}</option>`
                  )
                  .join('')}
              </select>
            </div>`;
        }
        return `
          <div class="field">
            <label for="ed-${f.name}">${escapeHtml(f.label)}</label>
            <input
              id="ed-${f.name}"
              name="${f.name}"
              type="${f.type || 'text'}"
              value="${escapeHtml(f.value ?? '')}"
              ${f.min !== undefined ? `min="${f.min}"` : ''}
              ${f.max !== undefined ? `max="${f.max}"` : ''}
              ${f.required ? 'required' : ''}
            />
          </div>`;
      })
      .join('');

    const form = $('#editor-form');
    form.onsubmit = async (e) => {
      e.preventDefault();
      const values = {};
      fields.forEach((f) => {
        values[f.name] = form.elements[f.name].value;
      });
      try {
        await onSubmit(values);
        closeModal('modal-editor');
      } catch (err) {
        toast(err.message, true);
      }
    };

    openModal('modal-editor');
  }

  function openProfileEditor() {
    const p = state.portfolio.profile;
    openEditorModal({
      kicker: 'PROFILE & HERO',
      title: 'Edit Personal Information',
      fields: [
        { name: 'name', label: 'Full Name', value: p.name, required: true },
        { name: 'monogram', label: 'Monogram (2-3 letters)', value: p.monogram, required: true },
        { name: 'headline', label: 'Hero Display Headline', value: p.headline, required: true },
        { name: 'roles', label: 'Rotating Roles (comma separated)', value: (p.roles || []).join(', ') },
        { name: 'availability', label: 'Availability Status Badge', value: p.availability },
        { name: 'location', label: 'Location', value: p.location },
        { name: 'email', label: 'Email Address', value: p.email, type: 'email' },
        { name: 'github', label: 'GitHub URL', value: p.github },
        { name: 'linkedin', label: 'LinkedIn URL', value: p.linkedin },
        { name: 'website', label: 'Personal Website URL', value: p.website },
        { name: 'bio', label: 'About / Bio Narrative', type: 'textarea', rows: 4, value: p.bio },
        { name: 'quote', label: 'Classic Card Quote', value: p.quote }
      ],
      onSubmit: async (v) => {
        const updated = await api('/api/profile', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...v,
            roles: v.roles.split(',').map((r) => r.trim()).filter(Boolean)
          })
        });
        state.portfolio.profile = updated;
        renderProfile();
        toast('Profile updated successfully.');
      }
    });
  }

  function openExperienceEditor(existing = null) {
    openEditorModal({
      kicker: existing ? 'EDIT EXPERIENCE' : 'NEW EXPERIENCE',
      title: existing ? 'Update Chronicle Entry' : 'Add Internship / Role / Education',
      fields: [
        { name: 'role', label: 'Role / Degree Title', value: existing?.role || '', required: true },
        { name: 'organization', label: 'Company / Institution', value: existing?.organization || '', required: true },
        {
          name: 'type',
          label: 'Type',
          type: 'select',
          value: existing?.type || 'Internship',
          options: ['Internship', 'Full-Time', 'Fellowship', 'Freelance', 'Education']
        },
        { name: 'period', label: 'Period (e.g., May 2026 — Aug 2026)', value: existing?.period || '' },
        { name: 'location', label: 'Location', value: existing?.location || '' },
        { name: 'summary', label: 'Highlights & Impact', type: 'textarea', rows: 4, value: existing?.summary || '' }
      ],
      onSubmit: async (v) => {
        if (existing) {
          const updated = await api(`/api/experiences/${encodeURIComponent(existing.id)}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(v)
          });
          const idx = state.portfolio.experiences.findIndex((e) => e.id === existing.id);
          if (idx !== -1) state.portfolio.experiences[idx] = updated;
          toast('Experience updated.');
        } else {
          const created = await api('/api/experiences', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(v)
          });
          state.portfolio.experiences.unshift(created);
          toast('Experience added.');
        }
        renderExperiences();
        observeReveals();
      }
    });
  }

  function openProjectEditor(existing = null) {
    openEditorModal({
      kicker: existing ? 'EDIT PROJECT' : 'NEW PROJECT',
      title: existing ? 'Update Project' : 'Add Featured Project',
      fields: [
        { name: 'title', label: 'Project Title', value: existing?.title || '', required: true },
        { name: 'category', label: 'Category (e.g., AI & Web, Systems, Frontend)', value: existing?.category || 'Web', required: true },
        { name: 'year', label: 'Year', value: existing?.year || String(new Date().getFullYear()) },
        { name: 'tags', label: 'Tech Tags (comma separated)', value: (existing?.tags || []).join(', ') },
        { name: 'liveUrl', label: 'Live URL (optional)', value: existing?.liveUrl || '' },
        { name: 'repoUrl', label: 'Repository URL (optional)', value: existing?.repoUrl || '' },
        { name: 'summary', label: 'Project Description', type: 'textarea', rows: 4, value: existing?.summary || '' }
      ],
      onSubmit: async (v) => {
        if (existing) {
          const updated = await api(`/api/projects/${encodeURIComponent(existing.id)}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(v)
          });
          const idx = state.portfolio.projects.findIndex((p) => p.id === existing.id);
          if (idx !== -1) state.portfolio.projects[idx] = updated;
          toast('Project updated.');
        } else {
          const created = await api('/api/projects', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(v)
          });
          state.portfolio.projects.unshift(created);
          toast('Project added.');
        }
        renderProjects();
        bindTiltCards();
        observeReveals();
      }
    });
  }

  function openSkillEditor(existing = null) {
    openEditorModal({
      kicker: existing ? 'EDIT SKILL' : 'NEW SKILL',
      title: existing ? 'Update Skill' : 'Add Technical Skill',
      fields: [
        { name: 'name', label: 'Skill Name', value: existing?.name || '', required: true },
        { name: 'category', label: 'Category', value: existing?.category || 'Languages', required: true },
        { name: 'level', label: 'Proficiency (10 - 100)', type: 'number', min: 10, max: 100, value: existing?.level ?? 85, required: true }
      ],
      onSubmit: async (v) => {
        if (existing) {
          const updated = await api(`/api/skills/${encodeURIComponent(existing.id)}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(v)
          });
          const idx = state.portfolio.skills.findIndex((s) => s.id === existing.id);
          if (idx !== -1) state.portfolio.skills[idx] = updated;
          toast('Skill updated.');
        } else {
          const created = await api('/api/skills', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(v)
          });
          state.portfolio.skills.push(created);
          toast('Skill added.');
        }
        renderSkills();
        observeReveals();
      }
    });
  }

  function openDocMetadataEditor(doc) {
    openEditorModal({
      kicker: 'DOCUMENT SLIDE',
      title: 'Edit Document Details',
      fields: [
        { name: 'title', label: 'Document Title', value: doc.title, required: true },
        {
          name: 'category',
          label: 'Category',
          type: 'select',
          value: doc.category,
          options: [
            'Internship Offer Letter',
            'Certificate',
            'Resume / CV',
            'Recommendation Letter',
            'Academic Transcript',
            'Other'
          ]
        },
        { name: 'issuer', label: 'Issuing Organization', value: doc.issuer || '' },
        { name: 'issuedDate', label: 'Issued Date', value: doc.issuedDate || '' },
        { name: 'description', label: 'Summary / Notes', type: 'textarea', rows: 3, value: doc.description || '' }
      ],
      onSubmit: async (v) => {
        const updated = await api(`/api/files/${encodeURIComponent(doc.id)}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(v)
        });
        const idx = state.portfolio.documents.findIndex((d) => d.id === doc.id);
        if (idx !== -1) state.portfolio.documents[idx] = updated;
        renderDocumentsSlide();
        toast('Document details updated.');
      }
    });
  }

  function openDocFullscreen(doc) {
    $('#doc-preview-category').textContent = doc.category.toUpperCase();
    $('#doc-preview-title').textContent = doc.title;
    $('#doc-preview-download').href = `/api/files/${encodeURIComponent(doc.id)}/download`;
    $('#doc-preview-body').innerHTML = renderDocPreviewMarkup(doc);
    openModal('modal-doc-preview');
  }

  // ---- EVENT WIRING ----
  function bindEvents() {
    // Mobile nav toggle
    $('#mobile-menu-btn').addEventListener('click', () => {
      $('#nav-links').classList.toggle('open');
    });
    $$('.nav-link').forEach((link) => {
      link.addEventListener('click', () => $('#nav-links').classList.remove('open'));
    });

    // Modal close triggers
    document.addEventListener('click', (e) => {
      const closeId = e.target.closest('[data-close-modal]')?.dataset.closeModal;
      if (closeId) closeModal(closeId);
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        $$('.modal:not(.hidden)').forEach((m) => closeModal(m.id));
      }
    });

    // Owner login / logout / preview
    const openLogin = () => {
      $('#login-error').classList.add('hidden');
      $('#login-passcode').value = '';
      openModal('modal-login');
      setTimeout(() => $('#login-passcode').focus(), 80);
    };

    $('#btn-owner-login').addEventListener('click', openLogin);
    $('#btn-footer-owner').addEventListener('click', () => {
      if (state.isOwner) {
        logoutOwner();
      } else {
        openLogin();
      }
    });

    $('#login-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const errEl = $('#login-error');
      errEl.classList.add('hidden');
      try {
        await api('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ passcode: $('#login-passcode').value })
        });
        state.isOwner = true;
        state.previewAsViewer = false;
        closeModal('modal-login');
        renderAll();
        toast('Owner Access unlocked. Edit, delete, and upload tools are active.');
      } catch (err) {
        errEl.textContent = err.message;
        errEl.classList.remove('hidden');
      }
    });

    async function logoutOwner() {
      await api('/api/auth/logout', { method: 'POST' });
      state.isOwner = false;
      state.previewAsViewer = false;
      renderAll();
      toast('Locked back into Read-Only Viewer Mode.');
    }

    $('#btn-owner-logout').addEventListener('click', logoutOwner);

    $('#btn-preview-toggle').addEventListener('click', () => {
      state.previewAsViewer = !state.previewAsViewer;
      renderAll();
      toast(
        state.previewAsViewer
          ? 'Previewing how visitors see your portfolio (Read-Only).'
          : 'Returned to Owner Edit Mode.'
      );
    });

    $('#btn-passcode-settings').addEventListener('click', () => {
      $('#passcode-error').classList.add('hidden');
      $('#passcode-form').reset();
      openModal('modal-passcode');
    });

    $('#passcode-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const errEl = $('#passcode-error');
      errEl.classList.add('hidden');
      try {
        await api('/api/auth/change-passcode', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            currentPasscode: $('#current-passcode').value,
            newPasscode: $('#new-passcode').value
          })
        });
        closeModal('modal-passcode');
        toast('Owner passcode updated.');
      } catch (err) {
        errEl.textContent = err.message;
        errEl.classList.remove('hidden');
      }
    });

    // Profile & Add buttons
    $('#btn-hero-edit').addEventListener('click', openProfileEditor);
    $('#btn-about-edit').addEventListener('click', openProfileEditor);
    $('#btn-edit-profile-banner').addEventListener('click', openProfileEditor);
    $('#btn-jump-upload').addEventListener('click', () => {
      $('#vault-slide').scrollIntoView({ behavior: 'smooth' });
      setTimeout(() => $('#upload-title').focus(), 450);
    });

    $('#btn-add-experience').addEventListener('click', () => openExperienceEditor(null));
    $('#btn-add-project').addEventListener('click', () => openProjectEditor(null));
    $('#btn-add-skill').addEventListener('click', () => openSkillEditor(null));

    // Confirm Delete
    $('#btn-confirm-delete').addEventListener('click', async () => {
      if (!state.confirmCallback) return;
      try {
        await state.confirmCallback();
        closeModal('modal-confirm');
      } catch (err) {
        toast(err.message, true);
      }
    });

    // Copy email
    $('#btn-copy-email').addEventListener('click', async () => {
      const email = state.portfolio?.profile?.email;
      if (!email) return;
      try {
        await navigator.clipboard.writeText(email);
        toast(`Copied ${email} to clipboard.`);
      } catch {
        toast(email);
      }
    });

    // Slide Deck navigation
    $('#btn-prev-slide').addEventListener('click', () => {
      state.slideIndex -= 1;
      updateSlidePosition();
    });
    $('#btn-next-slide').addEventListener('click', () => {
      state.slideIndex += 1;
      updateSlidePosition();
    });
    $('#slide-deck').addEventListener('keydown', (e) => {
      if (e.key === 'ArrowLeft') {
        state.slideIndex -= 1;
        updateSlidePosition();
      } else if (e.key === 'ArrowRight') {
        state.slideIndex += 1;
        updateSlidePosition();
      }
    });

    // Touch swipe on slide viewport
    let touchStartX = 0;
    $('#slide-viewport').addEventListener(
      'touchstart',
      (e) => {
        touchStartX = e.changedTouches[0].screenX;
      },
      { passive: true }
    );
    $('#slide-viewport').addEventListener('touchend', (e) => {
      const dx = e.changedTouches[0].screenX - touchStartX;
      if (Math.abs(dx) > 45) {
        state.slideIndex += dx < 0 ? 1 : -1;
        updateSlidePosition();
      }
    });

    // Dropzone & File Upload
    const fileInput = $('#doc-file-input');
    const dropzone = $('#dropzone');

    function handleChosenFile(file) {
      if (!file) return;
      $('#dropzone-filename').textContent = `${file.name} (${formatBytes(file.size)})`;
      if (!$('#upload-title').value.trim()) {
        $('#upload-title').value = file.name.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ');
      }
    }

    fileInput.addEventListener('change', () => handleChosenFile(fileInput.files[0]));

    dropzone.addEventListener('dragover', (e) => {
      e.preventDefault();
      dropzone.classList.add('drag-over');
    });
    dropzone.addEventListener('dragleave', () => dropzone.classList.remove('drag-over'));
    dropzone.addEventListener('drop', (e) => {
      e.preventDefault();
      dropzone.classList.remove('drag-over');
      if (e.dataTransfer.files?.length) {
        fileInput.files = e.dataTransfer.files;
        handleChosenFile(e.dataTransfer.files[0]);
      }
    });

    $('#doc-upload-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!fileInput.files?.length) {
        toast('Please choose a file to upload first.', true);
        return;
      }

      const btn = $('#btn-upload-submit');
      btn.disabled = true;
      btn.textContent = 'Uploading...';

      try {
        const fd = new FormData();
        fd.append('file', fileInput.files[0]);
        fd.append('title', $('#upload-title').value.trim());
        fd.append('category', $('#upload-category').value);
        fd.append('issuer', $('#upload-issuer').value.trim());
        fd.append('issuedDate', $('#upload-date').value.trim());
        fd.append('description', $('#upload-description').value.trim());

        const created = await api('/api/files', {
          method: 'POST',
          body: fd
        });

        state.portfolio.documents.unshift(created);
        state.docFilter = 'All';
        state.slideIndex = 0;
        $('#doc-upload-form').reset();
        $('#dropzone-filename').textContent = 'Drag & drop your offer letter or click to browse';

        renderProfile();
        renderDocumentsSlide();
        toast('Document uploaded to Credentials Slide!');
      } catch (err) {
        toast(err.message, true);
      } finally {
        btn.disabled = false;
        btn.textContent = 'Upload to Credentials Slide';
      }
    });

    // Delegated clicks for filters, edits, deletes, slides
    document.addEventListener('click', (e) => {
      const target = e.target.closest('button');
      if (!target) return;

      if (target.dataset.projFilter) {
        state.projectFilter = target.dataset.projFilter;
        renderProjects();
        bindTiltCards();
        observeReveals();
        return;
      }

      if (target.dataset.docFilter) {
        state.docFilter = target.dataset.docFilter;
        state.slideIndex = 0;
        renderDocumentsSlide();
        return;
      }

      if (target.dataset.goSlide !== undefined) {
        state.slideIndex = Number(target.dataset.goSlide);
        updateSlidePosition();
        return;
      }

      if (target.dataset.previewDoc) {
        const doc = state.portfolio.documents.find((d) => d.id === target.dataset.previewDoc);
        if (doc) openDocFullscreen(doc);
        return;
      }

      if (target.dataset.editExp) {
        const exp = state.portfolio.experiences.find((x) => x.id === target.dataset.editExp);
        if (exp) openExperienceEditor(exp);
        return;
      }

      if (target.dataset.delExp) {
        const id = target.dataset.delExp;
        openConfirm('Delete Experience Entry?', 'This will permanently remove this timeline entry.', async () => {
          await api(`/api/experiences/${encodeURIComponent(id)}`, { method: 'DELETE' });
          state.portfolio.experiences = state.portfolio.experiences.filter((x) => x.id !== id);
          renderExperiences();
          toast('Experience removed.');
        });
        return;
      }

      if (target.dataset.editProj) {
        const proj = state.portfolio.projects.find((p) => p.id === target.dataset.editProj);
        if (proj) openProjectEditor(proj);
        return;
      }

      if (target.dataset.delProj) {
        const id = target.dataset.delProj;
        openConfirm('Delete Project?', 'This project card will be permanently removed.', async () => {
          await api(`/api/projects/${encodeURIComponent(id)}`, { method: 'DELETE' });
          state.portfolio.projects = state.portfolio.projects.filter((p) => p.id !== id);
          renderProjects();
          toast('Project removed.');
        });
        return;
      }

      if (target.dataset.editSkill) {
        const skill = state.portfolio.skills.find((s) => s.id === target.dataset.editSkill);
        if (skill) openSkillEditor(skill);
        return;
      }

      if (target.dataset.delSkill) {
        const id = target.dataset.delSkill;
        openConfirm('Delete Skill?', 'Remove this skill from your technical toolkit?', async () => {
          await api(`/api/skills/${encodeURIComponent(id)}`, { method: 'DELETE' });
          state.portfolio.skills = state.portfolio.skills.filter((s) => s.id !== id);
          renderSkills();
          toast('Skill removed.');
        });
        return;
      }

      if (target.dataset.editDoc) {
        const doc = state.portfolio.documents.find((d) => d.id === target.dataset.editDoc);
        if (doc) openDocMetadataEditor(doc);
        return;
      }

      if (target.dataset.delDoc) {
        const id = target.dataset.delDoc;
        openConfirm('Delete Document File?', 'This will permanently delete the uploaded file from disk.', async () => {
          await api(`/api/files/${encodeURIComponent(id)}`, { method: 'DELETE' });
          state.portfolio.documents = state.portfolio.documents.filter((d) => d.id !== id);
          renderProfile();
          renderDocumentsSlide();
          toast('Document deleted.');
        });
      }
    });
  }

  // ---- BOOTSTRAP ----
  async function init() {
    initTheme();
    initMotionEffects();
    bindEvents();

    try {
      const data = await api('/api/portfolio');
      state.isOwner = Boolean(data.isOwner);
      state.portfolio = data;
      renderAll();
    } catch (err) {
      toast(`Failed to load portfolio: ${err.message}`, true);
    } finally {
      dismissPreloader();
    }
  }

  document.addEventListener('DOMContentLoaded', init);
})();
