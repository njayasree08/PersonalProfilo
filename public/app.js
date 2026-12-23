(() => {
  'use strict';

  const state = {
    portfolio: null,
    isOwner: false,
    previewAsViewer: false,
    projectFilter: 'All',
    docFilter: 'All',
    dashFilter: 'All',
    slideIndex: 0,
    docViewerIndex: 0,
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

        const backTop = $('#btn-back-to-top');
        if (backTop) backTop.classList.toggle('visible', scrollTop > 600);

        // Subtle hero parallax
        const heroCard = $('#hero-monogram-card');
        if (heroCard && scrollTop < window.innerHeight) {
          heroCard.style.translate = `0 ${scrollTop * 0.03}px`;
        }
      },
      { passive: true }
    );

    // Scroll-spy: highlight active nav link
    const spySections = ['hero', 'about', 'experience', 'projects', 'journal', 'vault-slide', 'skills', 'github', 'android', 'contact']
      .map((id) => document.getElementById(id))
      .filter(Boolean);
    const spyObserver = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          const links = $$('.nav-link');
          const match = links.find((l) => l.getAttribute('href') === `#${entry.target.id}`);
          links.forEach((link) => link.classList.toggle('active', link === match));
        });
      },
      { rootMargin: '-40% 0px -55% 0px' }
    );
    spySections.forEach((s) => spyObserver.observe(s));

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
    renderPosts();
    renderTechMarquee();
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
    $('#card-name').textContent = p.name;
    $('#card-role').textContent = (p.roles || [])[0] || p.headline || '';
    $('#card-availability').textContent = p.availability;
    $('#hero-quote').textContent = `“${p.quote}”`;
    $('#hero-doc-count').textContent = `${docsCount} ${docsCount === 1 ? 'Verified File' : 'Verified Files'}`;

    const photoEl = $('#card-photo');
    const avatarFallback = $('#profile-avatar .profile-avatar-fallback');
    if (p.photo) {
      photoEl.src = p.photo;
      photoEl.hidden = false;
      avatarFallback.style.display = 'none';
    } else {
      photoEl.removeAttribute('src');
      photoEl.hidden = true;
      avatarFallback.style.display = '';
    }

    $('#card-stats').innerHTML = (p.stats || [])
      .slice(0, 3)
      .map(
        (stat) => `
      <div class="profile-stat">
        <strong>${escapeHtml(stat.value)}${escapeHtml(stat.suffix || '')}</strong>
        <span>${escapeHtml(stat.label)}</span>
      </div>`
      )
      .join('');

    const now = p.currently || {};
    const nowItems = [
      ['Learning', now.learning],
      ['Aspiring', now.aspiring]
    ].filter(([, v]) => v);
    $('#now-list').innerHTML = nowItems.length
      ? nowItems.map(([k, v]) => `<li><strong>${escapeHtml(k)}</strong><span>${escapeHtml(v)}</span></li>`).join('')
      : '<li><span>Update your “Currently” fields from Owner → Edit Profile.</span></li>';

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
      <div class="stat-card" data-watermark="${escapeHtml(stat.value)}${escapeHtml(stat.suffix || '')}">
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

    const visits = Number(state.portfolio.meta?.visits) || 0;
    $('#visit-count').textContent = `${visits.toLocaleString()} ${visits === 1 ? 'visit' : 'visits'}`;

    $('#print-name').textContent = p.name;
    $('#print-headline').textContent = p.headline;
    $('#print-contact').textContent = [p.email, p.phone, p.location, p.github, p.linkedin]
      .filter(Boolean)
      .join('  ·  ');

    startRoleRotator(p.roles);
  }

  function orgInitials(name) {
    return String(name || '?')
      .split(/\s+/)
      .filter((w) => /[a-zA-Z]/.test(w[0] || ''))
      .slice(0, 2)
      .map((w) => w[0].toUpperCase())
      .join('') || '?';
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
      <article class="timeline-card reveal-up" data-type="${escapeHtml(exp.type || 'Role')}" style="--delay: ${Math.min(idx * 0.06, 0.3)}s">
        <div class="timeline-avatar" aria-hidden="true">${escapeHtml(orgInitials(exp.organization))}</div>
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
        <div class="project-cover cover-${coverIndex(proj, idx)}">
          <span class="project-cover-cat">${escapeHtml(proj.category)}</span>
          <span class="project-cover-index">${String(idx + 1).padStart(2, '0')}</span>
        </div>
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

  function formatPostBody(body) {
    return String(body || '')
      .split(/\n{2,}/)
      .map((para) => para.trim())
      .filter(Boolean)
      .map((para) => {
        const escaped = escapeHtml(para).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
        return `<p>${escaped.replace(/\n/g, '<br>')}</p>`;
      })
      .join('');
  }

  function renderPosts() {
    const posts = state.portfolio.posts || [];
    const grid = $('#posts-grid');
    if (!posts.length) {
      grid.innerHTML = `<div class="glass-panel empty-state" style="grid-column: 1 / -1">
        <h3>No Journal Entries Yet</h3>
        <p>${canEdit() ? 'Use “Write a Post” above to publish your first note.' : 'The owner has not published any journal entries yet.'}</p>
      </div>`;
      return;
    }

    const author = `${state.portfolio.profile?.name || 'Jayasree'} · AI&DA`;

    grid.innerHTML = posts
      .map(
        (post, idx) => `
      <article class="post-card${idx === 0 ? ' post-card-featured' : ''} reveal-up" style="--delay: ${Math.min(idx * 0.06, 0.3)}s">
        <div class="post-top">
          <span class="post-date">${escapeHtml(post.date || 'Undated')}</span>
          <div class="post-tags">
            ${(post.tags || []).map((t) => `<span class="tech-tag">${escapeHtml(t)}</span>`).join('')}
          </div>
        </div>
        <h3 class="post-title">${escapeHtml(post.title)}</h3>
        ${post.summary ? `<p class="post-summary">${escapeHtml(post.summary)}</p>` : ''}
        ${post.body ? `<div class="post-body-preview">${formatPostBody(post.body).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 220)}…</div>` : ''}
        <div class="post-footer">
          <span class="post-author">${escapeHtml(author)}</span>
          ${
            canEdit()
              ? `<div class="card-owner-actions" style="margin:0;padding:0;border:0;">
                  <button class="btn btn-outline btn-xs" data-edit-post="${escapeHtml(post.id)}" type="button">Edit</button>
                  <button class="btn btn-danger btn-xs" data-del-post="${escapeHtml(post.id)}" type="button">Delete</button>
                </div>`
              : ''
          }
        </div>
      </article>`
      )
      .join('');
  }

  function coverIndex(proj, idx) {
    const str = `${proj.category || ''}${proj.title || ''}${idx}`;
    let hash = 0;
    for (let i = 0; i < str.length; i++) hash = (hash * 31 + str.charCodeAt(i)) >>> 0;
    return hash % 8;
  }

  function renderTechMarquee() {
    const track = $('#tech-marquee-track');
    if (!track) return;
    const items = new Set();
    (state.portfolio.skills || []).forEach((s) => {
      String(s.name || '')
        .split(/[,/]| and /i)
        .map((t) => t.trim())
        .filter((t) => t.length > 1 && t.length < 40)
        .forEach((t) => items.add(t));
    });
    (state.portfolio.projects || []).forEach((p) => {
      (p.tags || []).forEach((t) => items.add(t));
    });
    const list = [...items].slice(0, 28);
    if (!list.length) {
      track.parentElement.style.display = 'none';
      return;
    }
    const html = list.map((t) => `<span class="tech-marquee-item">${escapeHtml(t)}</span>`).join('');
    track.innerHTML = html + html; // duplicated for seamless loop
  }

  function renderLanguageBar(entries) {
    const wrap = $('#gh-langs');
    const bar = $('#gh-lang-bar');
    const legend = $('#gh-lang-legend');
    if (!entries.length) {
      wrap.hidden = true;
      return;
    }
    const total = entries.reduce((s, e) => s + e.bytes, 0) || 1;
    bar.innerHTML = entries
      .map((e) => `<div class="gh-lang-seg" style="width:${(e.bytes / total) * 100}%;background:${langColor(e.lang)}" title="${escapeHtml(e.lang)}"></div>`)
      .join('');
    legend.innerHTML = entries
      .map(
        (e) => `<span><i class="gh-lang-dot" style="background:${langColor(e.lang)}"></i>${escapeHtml(e.lang)} · ${Math.round((e.bytes / total) * 100)}%</span>`
      )
      .join('');
    wrap.hidden = false;
  }

  async function initGitHub() {
    const reposEl = $('#gh-repos');
    const statsEl = $('#gh-stats');
    $('#gh-langs').hidden = true;
    $('#github-profile-link').classList.add('hidden');

    try {
      const data = await api('/api/github');
      state.githubData = data;

      if (!data.configured) {
        reposEl.innerHTML = `<div class="glass-panel empty-state">No GitHub profile linked yet.</div>`;
        statsEl.innerHTML = '';
        return;
      }
      if (data.error) throw new Error('proxy error');

      $('#github-profile-link').href = data.profileUrl;
      $('#github-profile-link').classList.remove('hidden');

      renderLanguageBar(data.languages || []);

      statsEl.innerHTML = [
        [data.user.public_repos, 'Public Repos'],
        [data.user.followers, 'Followers'],
        [data.user.following, 'Following'],
        [data.originalCount, 'Original Projects']
      ]
        .map(([v, l]) => `<div class="gh-stat"><strong>${Number(v).toLocaleString()}</strong><span>${escapeHtml(l)}</span></div>`)
        .join('');

      const featured = (data.featuredNames || []).map((p) => p.toLowerCase());
      reposEl.innerHTML = (data.repos || []).length
        ? data.repos
            .map((repo) => {
              const pushed = repo.pushed_at ? timeAgo(repo.pushed_at) : '';
              const isFeatured = featured.some((p) => repo.name.toLowerCase().includes(p));
              return `
          <article class="gh-repo">
            <div class="gh-repo-top">
              <span class="gh-repo-name">${escapeHtml(repo.name)}</span>
              ${isFeatured ? '<span class="pill-tag">★ Top Work</span>' : repo.fork ? '<span class="pill-tag">Fork</span>' : ''}
            </div>
            <p class="gh-repo-desc">${escapeHtml(repo.description || 'No description provided.')}</p>
            <div class="gh-repo-meta">
              ${repo.language ? `<span><i class="gh-lang-dot" style="background:${langColor(repo.language)}"></i>${escapeHtml(repo.language)}</span>` : ''}
              <span>★ ${repo.stargazers_count ?? 0}</span>
              <span>⑂ ${repo.forks_count ?? 0}</span>
              ${pushed ? `<span>pushed ${pushed}</span>` : ''}
            </div>
            <a class="gh-repo-link" href="${escapeHtml(repo.html_url)}" target="_blank" rel="noreferrer">View repository ↗</a>
          </article>`;
            })
            .join('')
        : `<div class="glass-panel empty-state" style="grid-column: 1 / -1">No public repositories yet.</div>`;
    } catch {
      statsEl.innerHTML = '';
      reposEl.innerHTML = `<div class="glass-panel empty-state">Could not load GitHub activity right now.</div>`;
    }
  }

  function timeAgo(iso) {
    const diff = Date.now() - new Date(iso).getTime();
    const days = Math.floor(diff / 86400000);
    if (days < 1) return 'today';
    if (days < 30) return `${days}d ago`;
    const months = Math.floor(days / 30);
    if (months < 12) return `${months}mo ago`;
    return `${Math.floor(months / 12)}y ago`;
  }

  const LANG_COLORS = {
    JavaScript: '#f1e05a', TypeScript: '#3178c6', Python: '#3572A5', Java: '#b07219',
    HTML: '#e34c26', CSS: '#563d7c', 'C++': '#f34b7d', C: '#555', Go: '#00ADD8',
    Rust: '#dea584', 'C#': '#178600', PHP: '#4F5D95', Ruby: '#701516',
    Jupyter: '#DA5B0B', Shell: '#89e051', Dart: '#00B4AB', Kotlin: '#A97BFF'
  };
  function langColor(lang) {
    return LANG_COLORS[lang] || '#8b93ff';
  }

  function renderAndroidRepo(repo, profileUrl) {
    const el = $('#android-repo-card');
    if (!el) return;
    if (repo) {
      const pushed = repo.pushed_at ? timeAgo(repo.pushed_at) : '';
      el.innerHTML = `
        <div class="android-repo-info">
          <div class="gh-repo-top">
            <span class="gh-repo-name">${escapeHtml(repo.name)}</span>
            ${repo.language ? `<span class="pill-tag">${escapeHtml(repo.language)}</span>` : ''}
          </div>
          <p class="gh-repo-desc">${escapeHtml(repo.description || 'Flutter Android learning project — cross-platform app experiments.')}</p>
          <div class="gh-repo-meta">
            <span>★ ${repo.stargazers_count ?? 0}</span>
            <span>⑂ ${repo.forks_count ?? 0}</span>
            ${pushed ? `<span>pushed ${pushed}</span>` : ''}
          </div>
          <a class="gh-repo-link" href="${escapeHtml(repo.html_url)}" target="_blank" rel="noreferrer">Open repository ↗</a>
        </div>`;
      return;
    }
    el.innerHTML = `
      <div class="android-repo-info">
        <div class="gh-repo-top"><span class="gh-repo-name">FlutterAndroid</span></div>
        <p class="gh-repo-desc">Flutter Android learning repository.</p>
        <a class="gh-repo-link" href="${escapeHtml(profileUrl || '#')}/FlutterAndroid" target="_blank" rel="noreferrer">Open repository ↗</a>
      </div>`;
  }

  async function initAndroidRepo() {
    const el = $('#android-repo-card');
    if (!el) return;
    if (state.githubData?.configured && !state.githubData.error) {
      renderAndroidRepo(state.githubData.androidRepo, state.githubData.profileUrl);
      return;
    }
    try {
      const data = await api('/api/github');
      state.githubData = data;
      renderAndroidRepo(data?.androidRepo, data?.profileUrl);
    } catch {
      renderAndroidRepo(null, 'https://github.com/njayasree08');
    }
  }

  function docCatClass(category) {
    const c = String(category || '').toLowerCase();
    if (c.includes('offer')) return 'cat-offer';
    if (c.includes('certif')) return 'cat-cert';
    if (c.includes('resume') || c.includes('cv')) return 'cat-resume';
    if (c.includes('recommend')) return 'cat-reco';
    if (c.includes('transcript') || c.includes('academic')) return 'cat-transcript';
    return 'cat-other';
  }

  function renderVaultStats(allDocs) {
    const el = $('#vault-stats');
    if (!el) return;
    if (!allDocs.length) {
      el.innerHTML = '';
      return;
    }
    const counts = {};
    allDocs.forEach((d) => {
      counts[d.category || 'Other'] = (counts[d.category || 'Other'] || 0) + 1;
    });
    el.innerHTML = Object.entries(counts)
      .map(([cat, n]) => `<span class="vault-stat-chip ${docCatClass(cat)}">${n} × ${escapeHtml(cat)}</span>`)
      .join('');
  }

  function renderVaultGallery(docs) {
    const gallery = $('#vault-gallery');
    if (!gallery) return;
    if (!docs.length) {
      gallery.innerHTML = '';
      return;
    }
    gallery.innerHTML = docs
      .map(
        (doc, i) => `
      <button type="button" class="cred-card ${docCatClass(doc.category)}" data-goto-slide="${i}">
        <div class="cred-cover">
          <span class="cred-cover-cat">${escapeHtml(doc.category || 'Document')}</span>
          <span class="cred-cover-seal" aria-hidden="true">
            <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6">
              <path d="M12 2l2.4 4.9 5.4.8-3.9 3.8.9 5.4-4.8-2.5-4.8 2.5.9-5.4L4.2 7.7l5.4-.8z"></path>
            </svg>
          </span>
          <span class="cred-cover-ext">${escapeHtml((doc.originalName || 'FILE').split('.').pop().toUpperCase())}</span>
        </div>
        <div class="cred-body">
          <strong class="cred-title">${escapeHtml(doc.title)}</strong>
          <small class="cred-meta">${escapeHtml(doc.issuer || 'Personal Archive')} · ${formatBytes(doc.size)}</small>
        </div>
      </button>`
      )
      .join('');
  }

  function dashCatClass(category) {
    return String(category || '').toLowerCase().includes('power') ? 'dash-powerbi' : 'dash-excel';
  }

  function renderDashboards() {
    const grid = $('#dash-grid');
    if (!grid) return;
    const all = state.portfolio.dashboards || [];
    const filters = ['All', 'Excel Dashboard', 'Power BI Dashboard'];
    if (!filters.includes(state.dashFilter)) state.dashFilter = 'All';

    $('#dash-filters').innerHTML = filters
      .map(
        (f) => `<button type="button" class="filter-btn${state.dashFilter === f ? ' active' : ''}" data-dash-filter="${f}">${f === 'All' ? 'All' : f.replace(' Dashboard', '')}</button>`
      )
      .join('');

    const items = state.dashFilter === 'All' ? all : all.filter((d) => d.category === state.dashFilter);
    if (!items.length) {
      grid.innerHTML = `<div class="glass-panel empty-state" style="grid-column:1/-1">${canEdit() ? 'Upload your first Excel or Power BI dashboard using the workspace above.' : 'No dashboards published yet.'}</div>`;
      return;
    }

    grid.innerHTML = items
      .map(
        (d, i) => `
      <article class="dash-card ${dashCatClass(d.category)} reveal-up" style="--delay:${Math.min(i * 0.06, 0.3)}s">
        <div class="dash-cover">
          <span class="dash-cover-cat">${escapeHtml(d.category || 'Dashboard')}</span>
          <span class="dash-cover-ext">${escapeHtml((d.originalName || 'FILE').split('.').pop().toUpperCase())}</span>
        </div>
        <div class="dash-body">
          <h3 class="dash-title">${escapeHtml(d.title)}</h3>
          <p class="gh-repo-desc">${escapeHtml(d.description || 'Data dashboard available for preview and download.')}</p>
          <div class="gh-repo-meta">
            <span>${escapeHtml(d.issuer || 'Personal Project')}</span>
            <span>${formatBytes(d.size)}</span>
            ${d.issuedDate ? `<span>${escapeHtml(d.issuedDate)}</span>` : ''}
          </div>
          <div class="dash-actions">
            <button class="btn btn-outline btn-xs" data-preview-dash="${escapeHtml(d.id)}" type="button">Preview</button>
            <a class="btn btn-ghost btn-xs" href="/api/dashboards/${encodeURIComponent(d.id)}/download" download>Download</a>
            ${
              canEdit()
                ? `<button class="btn btn-outline btn-xs" data-edit-dash="${escapeHtml(d.id)}" type="button">Edit</button>
                   <button class="btn btn-danger btn-xs" data-del-dash="${escapeHtml(d.id)}" type="button">Delete</button>`
                : ''
            }
          </div>
        </div>
      </article>`
      )
      .join('');
  }

  function openDashEditor(existing = null) {
    openEditorModal({
      kicker: existing ? 'EDIT DASHBOARD' : 'NEW DASHBOARD',
      title: existing ? 'Update Dashboard Details' : 'Add Dashboard Details',
      fields: [
        { name: 'title', label: 'Dashboard Title', value: existing?.title || '', required: true },
        {
          name: 'category',
          label: 'Type',
          type: 'select',
          value: existing?.category || 'Excel Dashboard',
          options: ['Excel Dashboard', 'Power BI Dashboard']
        },
        { name: 'issuer', label: 'Dataset / Domain', value: existing?.issuer || '' },
        { name: 'issuedDate', label: 'Created Date', value: existing?.issuedDate || '' },
        { name: 'description', label: 'Summary / Insights', type: 'textarea', rows: 3, value: existing?.description || '' }
      ],
      onSubmit: async (v) => {
        const updated = await api(`/api/dashboards/${encodeURIComponent(existing.id)}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(v)
        });
        const idx = state.portfolio.dashboards.findIndex((d) => d.id === existing.id);
        if (idx !== -1) state.portfolio.dashboards[idx] = updated;
        renderDashboards();
        toast('Dashboard updated.');
      }
    });
  }

  function getFilteredDocs() {
    const docs = state.portfolio.documents || [];
    if (state.docFilter === 'All') return docs;
    return docs.filter((d) => d.category === state.docFilter);
  }

  function renderDocPreviewMarkup(doc, basePath = '/api/files') {
    const url = `${basePath}/${encodeURIComponent(doc.id)}`;
    const mime = (doc.mimeType || '').toLowerCase();
    if (mime.startsWith('image/')) {
      return `<img src="${url}" alt="${escapeHtml(doc.title)}" loading="lazy" />`;
    }
    if (mime === 'application/pdf') {
      return `<iframe src="${url}#view=FitW" title="${escapeHtml(doc.title)}"></iframe>`;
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

    renderVaultStats(state.portfolio.documents || []);
    renderVaultGallery(docs);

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
      <div class="doc-slide ${docCatClass(doc.category)}">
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
        { name: 'photo', label: 'Photo URL (optional, shown on hero card)', value: p.photo || '' },
        { name: 'currently.learning', label: 'Currently — Learning', value: p.currently?.learning || '' },
        { name: 'currently.aspiring', label: 'Currently — Aspiring', value: p.currently?.aspiring || '' },
        { name: 'bio', label: 'About / Bio Narrative', type: 'textarea', rows: 4, value: p.bio },
        { name: 'quote', label: 'Classic Card Quote', value: p.quote }
      ],
      onSubmit: async (v) => {
        const { 'currently.learning': cl, 'currently.aspiring': ca, ...rest } = v;
        const updated = await api('/api/profile', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...rest,
            roles: rest.roles.split(',').map((r) => r.trim()).filter(Boolean),
            currently: { learning: cl, aspiring: ca }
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

  function openPostEditor(existing = null) {
    openEditorModal({
      kicker: existing ? 'EDIT POST' : 'NEW POST',
      title: existing ? 'Update Journal Entry' : 'Write a Journal Entry',
      fields: [
        { name: 'title', label: 'Post Title', value: existing?.title || '', required: true },
        { name: 'date', label: 'Date (e.g., Aug 2026)', value: existing?.date || '' },
        { name: 'tags', label: 'Tags (comma separated)', value: (existing?.tags || []).join(', ') },
        { name: 'summary', label: 'Short Summary', type: 'textarea', rows: 2, value: existing?.summary || '' },
        { name: 'body', label: 'Post Body (blank line = new paragraph, **bold** supported)', type: 'textarea', rows: 8, value: existing?.body || '', required: true }
      ],
      onSubmit: async (v) => {
        if (existing) {
          const updated = await api(`/api/posts/${encodeURIComponent(existing.id)}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(v)
          });
          const idx = state.portfolio.posts.findIndex((p) => p.id === existing.id);
          if (idx !== -1) state.portfolio.posts[idx] = updated;
          toast('Post updated.');
        } else {
          const created = await api('/api/posts', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(v)
          });
          state.portfolio.posts.unshift(created);
          toast('Post published.');
        }
        renderPosts();
        observeReveals();
      }
    });
  }

  function renderDocViewer(doc, docs = getFilteredDocs(), basePath = '/api/files') {
    state.docViewerIndex = Math.max(0, docs.findIndex((d) => d.id === doc.id));
    const url = `${basePath}/${encodeURIComponent(doc.id)}`;

    $('#doc-preview-category').textContent = (doc.category || 'DOCUMENT').toUpperCase();
    $('#doc-preview-title').textContent = doc.title;
    $('#doc-preview-counter').textContent = `${state.docViewerIndex + 1} / ${docs.length}`;
    $('#doc-preview-download').href = `${url}/download`;
    $('#doc-preview-open').href = url;
    $('#doc-preview-body').innerHTML = renderDocPreviewMarkup(doc, basePath);

    $('#doc-preview-meta').innerHTML = `
      <div>
        <span class="meta-label">Issuing Organization</span>
        <strong>${escapeHtml(doc.issuer || 'Personal Archive')}</strong>
      </div>
      <div>
        <span class="meta-label">Issued Date</span>
        <strong>${escapeHtml(doc.issuedDate || '—')}</strong>
      </div>
      <div>
        <span class="meta-label">File</span>
        <strong title="${escapeHtml(doc.originalName)}">${escapeHtml(doc.originalName)}</strong>
      </div>
      <div>
        <span class="meta-label">Size / Type</span>
        <strong>${formatBytes(doc.size)} · ${(doc.mimeType || 'file').split('/').pop().toUpperCase()}</strong>
      </div>
      <div>
        <span class="meta-label">Uploaded</span>
        <strong>${doc.uploadedAt ? new Date(doc.uploadedAt).toLocaleDateString() : '—'}</strong>
      </div>
      ${doc.description ? `<p>${escapeHtml(doc.description)}</p>` : ''}`;

    $('#doc-viewer-thumbs').innerHTML = docs
      .map(
        (d, i) => `
      <button type="button" class="doc-viewer-thumb${i === state.docViewerIndex ? ' active' : ''}" data-viewer-doc="${escapeHtml(d.id)}">
        <span class="thumb-index">${String(i + 1).padStart(2, '0')}</span>
        <span>${escapeHtml(d.title)}</span>
      </button>`
      )
      .join('');

    const activeThumb = $('.doc-viewer-thumb.active', $('#doc-viewer-thumbs'));
    if (activeThumb) activeThumb.scrollIntoView({ inline: 'center', block: 'nearest' });
  }

  function stepDocViewer(delta) {
    const docs = state.docViewerDocs || getFilteredDocs();
    if (!docs.length) return;
    state.docViewerIndex = (state.docViewerIndex + delta + docs.length) % docs.length;
    renderDocViewer(docs[state.docViewerIndex], docs, state.docViewerBase || '/api/files');
  }

  function openDocViewer(doc, docs = null, basePath = '/api/files') {
    state.docViewerDocs = docs;
    state.docViewerBase = basePath;
    renderDocViewer(doc, docs || getFilteredDocs(), basePath);
    openModal('modal-doc-preview');
  }

  function toggleDocViewerFullscreen() {
    const dialog = $('.doc-viewer-dialog');
    if (!dialog) return;
    if (document.fullscreenElement) {
      document.exitFullscreen?.();
    } else {
      dialog.requestFullscreen?.();
    }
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
        return;
      }
      const viewerOpen = !$('#modal-doc-preview')?.classList.contains('hidden');
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '');
      if (viewerOpen && !typing) {
        if (e.key === 'ArrowLeft') stepDocViewer(-1);
        if (e.key === 'ArrowRight') stepDocViewer(1);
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
    $('#btn-add-post').addEventListener('click', () => openPostEditor(null));

    // View Resume — opens the uploaded resume in the document viewer
    $('#btn-view-resume')?.addEventListener('click', () => {
      const docs = state.portfolio?.documents || [];
      const resume = docs.find(
        (d) => /resume|cv/i.test(d.category || '') || /resume|cv/i.test(d.originalName || '')
      );
      if (resume) {
        openDocViewer(resume);
      } else {
        $('#vault-slide')?.scrollIntoView({ behavior: 'smooth' });
        toast(
          canEdit()
            ? 'No resume uploaded yet — use the upload workspace in the Certificates section.'
            : 'No resume published yet — check the Certificates section soon.',
          true
        );
      }
    });

    // Back to top
    $('#btn-back-to-top')?.addEventListener('click', () => {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });

    // Advanced document viewer controls
    $('#doc-viewer-prev')?.addEventListener('click', () => stepDocViewer(-1));
    $('#doc-viewer-next')?.addEventListener('click', () => stepDocViewer(1));
    $('#doc-viewer-fullscreen')?.addEventListener('click', toggleDocViewerFullscreen);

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

    // Category chips → hidden select sync
    $('#upload-cat-grid')?.addEventListener('click', (e) => {
      const chip = e.target.closest('.cat-chip');
      if (!chip) return;
      $$('#upload-cat-grid .cat-chip').forEach((c) => c.classList.remove('active'));
      chip.classList.add('active');
      $('#upload-category').value = chip.dataset.cat;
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
        $$('#upload-cat-grid .cat-chip').forEach((c) => c.classList.toggle('active', c.dataset.cat === 'Certificate'));
        $('#dropzone-filename').textContent = 'Drag & drop your file or click to browse';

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

    // ---- DASHBOARD UPLOAD (Excel / Power BI) ----
    const dashFileInput = $('#dash-file-input');
    const dashDropzone = $('#dash-dropzone');

    function handleDashFile(file) {
      if (!file) return;
      $('#dash-dropzone-filename').textContent = `${file.name} (${formatBytes(file.size)})`;
      if (!$('#dash-title').value.trim()) {
        $('#dash-title').value = file.name.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ');
      }
    }

    dashFileInput?.addEventListener('change', () => handleDashFile(dashFileInput.files[0]));

    dashDropzone?.addEventListener('dragover', (e) => {
      e.preventDefault();
      dashDropzone.classList.add('drag-over');
    });
    dashDropzone?.addEventListener('dragleave', () => dashDropzone.classList.remove('drag-over'));
    dashDropzone?.addEventListener('drop', (e) => {
      e.preventDefault();
      dashDropzone.classList.remove('drag-over');
      if (e.dataTransfer.files?.length) {
        dashFileInput.files = e.dataTransfer.files;
        handleDashFile(e.dataTransfer.files[0]);
      }
    });

    $('#dash-cat-grid')?.addEventListener('click', (e) => {
      const chip = e.target.closest('.cat-chip');
      if (!chip) return;
      $$('#dash-cat-grid .cat-chip').forEach((c) => c.classList.remove('active'));
      chip.classList.add('active');
      $('#dash-category').value = chip.dataset.dashcat;
    });

    $('#dash-upload-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!dashFileInput?.files?.length) {
        toast('Please choose a dashboard file to upload first.', true);
        return;
      }
      const btn = $('#btn-dash-upload');
      btn.disabled = true;
      btn.textContent = 'Publishing...';
      try {
        const fd = new FormData();
        fd.append('file', dashFileInput.files[0]);
        fd.append('title', $('#dash-title').value.trim());
        fd.append('category', $('#dash-category').value);
        fd.append('issuer', $('#dash-issuer').value.trim());
        fd.append('issuedDate', $('#dash-date').value.trim());
        fd.append('description', $('#dash-description').value.trim());

        const created = await api('/api/dashboards', { method: 'POST', body: fd });
        state.portfolio.dashboards = state.portfolio.dashboards || [];
        state.portfolio.dashboards.unshift(created);
        state.dashFilter = 'All';
        $('#dash-upload-form').reset();
        $$('#dash-cat-grid .cat-chip').forEach((c) => c.classList.toggle('active', c.dataset.dashcat === 'Excel Dashboard'));
        $('#dash-dropzone-filename').textContent = 'Drag & drop your dashboard file or click to browse';
        renderDashboards();
        toast('Dashboard published!');
      } catch (err) {
        toast(err.message, true);
      } finally {
        btn.disabled = false;
        btn.textContent = 'Publish Dashboard';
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

      if (target.dataset.dashFilter) {
        state.dashFilter = target.dataset.dashFilter;
        renderDashboards();
        observeReveals();
        return;
      }

      if (target.dataset.previewDash) {
        const dash = state.portfolio.dashboards.find((d) => d.id === target.dataset.previewDash);
        if (dash) openDocViewer(dash, state.portfolio.dashboards, '/api/dashboards');
        return;
      }

      if (target.dataset.editDash) {
        const dash = state.portfolio.dashboards.find((d) => d.id === target.dataset.editDash);
        if (dash) openDashEditor(dash);
        return;
      }

      if (target.dataset.delDash) {
        const id = target.dataset.delDash;
        openConfirm('Delete Dashboard?', 'This will permanently remove the dashboard file.', async () => {
          await api(`/api/dashboards/${encodeURIComponent(id)}`, { method: 'DELETE' });
          state.portfolio.dashboards = state.portfolio.dashboards.filter((d) => d.id !== id);
          renderDashboards();
          toast('Dashboard removed.');
        });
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

      if (target.dataset.gotoSlide !== undefined) {
        const idx = Number(target.dataset.gotoSlide);
        const docs = getFilteredDocs();
        if (window.matchMedia('(max-width: 780px)').matches) {
          const doc = docs[idx];
          if (doc) openDocViewer(doc, docs);
          return;
        }
        state.slideIndex = idx;
        updateSlidePosition();
        $('#slide-deck')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        return;
      }

      if (target.dataset.previewDoc) {
        const doc = state.portfolio.documents.find((d) => d.id === target.dataset.previewDoc);
        if (doc) openDocViewer(doc);
        return;
      }

      if (target.dataset.viewerDoc) {
        const pool = state.docViewerDocs || state.portfolio.documents;
        const doc = pool.find((d) => d.id === target.dataset.viewerDoc);
        if (doc) renderDocViewer(doc, pool, state.docViewerBase || '/api/files');
        return;
      }

      if (target.dataset.editPost) {
        const post = state.portfolio.posts.find((p) => p.id === target.dataset.editPost);
        if (post) openPostEditor(post);
        return;
      }

      if (target.dataset.delPost) {
        const id = target.dataset.delPost;
        openConfirm('Delete Journal Entry?', 'This post will be permanently removed.', async () => {
          await api(`/api/posts/${encodeURIComponent(id)}`, { method: 'DELETE' });
          state.portfolio.posts = state.portfolio.posts.filter((p) => p.id !== id);
          renderPosts();
          toast('Post removed.');
        });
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
      state.portfolio.experiences = state.portfolio.experiences || [];
      state.portfolio.projects = state.portfolio.projects || [];
      state.portfolio.skills = state.portfolio.skills || [];
      state.portfolio.posts = state.portfolio.posts || [];
      state.portfolio.documents = state.portfolio.documents || [];
      state.portfolio.dashboards = state.portfolio.dashboards || [];
      renderAll();
      initGitHub();
      initAndroidRepo();
    } catch (err) {
      showLoadError(err.message);
    } finally {
      dismissPreloader();
    }
  }

  function showLoadError(message) {
    let el = document.getElementById('load-error-overlay');
    if (!el) {
      el = document.createElement('div');
      el.id = 'load-error-overlay';
      el.innerHTML = `
        <div class="load-error-card">
          <div class="load-error-icon">!</div>
          <h2>Portfolio failed to load</h2>
          <p>The data service is temporarily unavailable. Retrying automatically…</p>
          <button type="button" class="btn btn-primary" id="load-error-retry">Retry Now</button>
        </div>`;
      document.body.appendChild(el);
      $('#load-error-retry').addEventListener('click', () => location.reload());
    }
    setTimeout(() => location.reload(), 12000);
  }

  document.addEventListener('DOMContentLoaded', init);
})();
