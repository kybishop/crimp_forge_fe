import { initAnalytics, trackEvent } from './analytics.js';
import { SITE_CONFIG } from './config.js';
import { initSentry } from './sentry.js';
import { formatAtlasSummary, loadSavedAtlasConfig, mountAtlasCustomizer } from './ui/atlasCustomizer.js';
import { formatBatchCountdown } from './ui/batchCountdown.js';

function initLanding() {
  initSentry();
  initAnalytics();

  // Unified popover management (header origin US flag + hero guarantee asterisk)
  const originWrap = document.querySelector('.header-origin');
  const originBtn = originWrap?.querySelector('.header-origin__flag-btn');
  const guaranteeTips = Array.from(document.querySelectorAll('.guarantee-tip'));

  const closeOriginTip = () => {
    originWrap?.classList.remove('header-origin--open');
  };

  const closeGuaranteeTips = (except = null) => {
    guaranteeTips.forEach((tip) => {
      if (tip === except) return;
      tip.classList.remove('guarantee-tip--open');
      const btn = tip.querySelector('.guarantee-ref');
      if (btn) btn.setAttribute('aria-expanded', 'false');
    });
  };

  if (originWrap && originBtn) {
    originBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const willOpen = !originWrap.classList.contains('header-origin--open');
      closeGuaranteeTips();
      originWrap.classList.toggle('header-origin--open', willOpen);
    });
  }

  guaranteeTips.forEach((tip) => {
    const btn = tip.querySelector('.guarantee-ref');
    if (!btn) return;
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const willOpen = !tip.classList.contains('guarantee-tip--open');
      closeOriginTip();
      closeGuaranteeTips(willOpen ? tip : null);
      tip.classList.toggle('guarantee-tip--open', willOpen);
      btn.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
    });
  });

  document.addEventListener('pointerdown', (e) => {
    if (originWrap && !originWrap.contains(e.target)) {
      closeOriginTip();
    }
    if (!guaranteeTips.some((tip) => tip.contains(e.target))) {
      closeGuaranteeTips();
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeOriginTip();
      closeGuaranteeTips();
    }
  });

  // Optional interactive Atlas 6-slot customizer on /atlas landing page
  const atlasHeroEl = document.getElementById('atlas-hero-customizer');
  const atlasSummaryEl = document.getElementById('atlas-hero-summary');
  if (atlasHeroEl) {
    const ctrl = mountAtlasCustomizer(atlasHeroEl, {
      onChange: (cfg) => {
        if (atlasSummaryEl) atlasSummaryEl.textContent = formatAtlasSummary(cfg);
      },
    });
    if (ctrl && atlasSummaryEl) {
      atlasSummaryEl.textContent = formatAtlasSummary(ctrl.getConfig());
    }
    window.addEventListener('pageshow', (e) => {
      if (e.persisted && ctrl) {
        const latest = loadSavedAtlasConfig();
        if (latest) {
          ctrl.setConfig(latest);
          if (atlasSummaryEl) atlasSummaryEl.textContent = formatAtlasSummary(ctrl.getConfig());
        }
      }
    });
  }

  // Hero Product Gallery tabs (click + WAI-ARIA Arrow/Home/End keyboard navigation)
  const galleryTabs = Array.from(document.querySelectorAll('[data-gallery-tab]'));
  const gallerySlides = Array.from(document.querySelectorAll('[data-gallery-slide]'));
  const activateGalleryTab = (targetIdx, { focus = false } = {}) => {
    galleryTabs.forEach((tab) => {
      const active = tab.dataset.galleryTab === String(targetIdx);
      tab.classList.toggle('hero-gallery__tab--active', active);
      tab.setAttribute('aria-selected', active ? 'true' : 'false');
      tab.tabIndex = active ? 0 : -1;
      if (active && focus) tab.focus();
    });
    gallerySlides.forEach((slide) => {
      const active = slide.dataset.gallerySlide === String(targetIdx);
      slide.hidden = !active;
      slide.classList.toggle('hero-gallery__slide--active', active);
    });
  };
  galleryTabs.forEach((tab, idx) => {
    tab.addEventListener('click', () => activateGalleryTab(tab.dataset.galleryTab));
    tab.addEventListener('keydown', (e) => {
      let nextIdx = null;
      if (e.key === 'ArrowRight') nextIdx = (idx + 1) % galleryTabs.length;
      else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + galleryTabs.length) % galleryTabs.length;
      else if (e.key === 'Home') nextIdx = 0;
      else if (e.key === 'End') nextIdx = galleryTabs.length - 1;
      if (nextIdx !== null) {
        e.preventDefault();
        activateGalleryTab(galleryTabs[nextIdx].dataset.galleryTab, { focus: true });
      }
    });
  });

  // Horizontal scroll-snap mobile carousel dot sync (bounding-rect relative, keyboard & reduced-motion aware)
  const bindScrollSnapCarousel = (trackEl, dotsEl, dotAttr) => {
    if (!trackEl || !dotsEl) return;
    const dots = Array.from(dotsEl.querySelectorAll(`[${dotAttr}]`));
    const cards = Array.from(trackEl.children);
    if (!dots.length || !cards.length) return;

    const prefersReducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    let activeIdx = 0;
    let lockedUntil = 0;

    const setActiveDot = (nextIdx) => {
      activeIdx = nextIdx;
      dots.forEach((dot, i) => {
        const isCurrent = i === nextIdx;
        dot.classList.toggle('carousel-dots__btn--active', isCurrent);
        dot.setAttribute('aria-current', isCurrent ? 'true' : 'false');
      });
    };

    const scrollToCard = (idx, { focusDot = false } = {}) => {
      const clamped = Math.max(0, Math.min(cards.length - 1, idx));
      const card = cards[clamped];
      if (!card) return;
      const trackRect = trackEl.getBoundingClientRect();
      const cardRect = card.getBoundingClientRect();
      const padLeft = parseFloat(getComputedStyle(trackEl).paddingLeft) || 0;
      const targetLeft = Math.max(0, trackEl.scrollLeft + (cardRect.left - trackRect.left) - padLeft);
      lockedUntil = performance.now() + (prefersReducedMotion() ? 50 : 420);
      trackEl.scrollTo({
        left: targetLeft,
        behavior: prefersReducedMotion() ? 'auto' : 'smooth',
      });
      setActiveDot(clamped);
      if (focusDot) dots[clamped]?.focus();
    };

    dots.forEach((dot, i) => {
      dot.addEventListener('click', () => scrollToCard(i));
      dot.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowRight') {
          e.preventDefault();
          scrollToCard((i + 1) % cards.length, { focusDot: true });
        } else if (e.key === 'ArrowLeft') {
          e.preventDefault();
          scrollToCard((i - 1 + cards.length) % cards.length, { focusDot: true });
        } else if (e.key === 'Home') {
          e.preventDefault();
          scrollToCard(0, { focusDot: true });
        } else if (e.key === 'End') {
          e.preventDefault();
          scrollToCard(cards.length - 1, { focusDot: true });
        }
      });
    });

    let rafId = null;
    trackEl.addEventListener(
      'scroll',
      () => {
        if (rafId !== null || performance.now() < lockedUntil) return;
        rafId = requestAnimationFrame(() => {
          rafId = null;
          const trackRect = trackEl.getBoundingClientRect();
          const padLeft = parseFloat(getComputedStyle(trackEl).paddingLeft) || 0;
          const anchorX = trackRect.left + padLeft;
          let closestIdx = activeIdx;
          let closestDist = Infinity;
          cards.forEach((card, i) => {
            const dist = Math.abs(card.getBoundingClientRect().left - anchorX);
            if (dist < closestDist) {
              closestDist = dist;
              closestIdx = i;
            }
          });
          if (closestIdx !== activeIdx) setActiveDot(closestIdx);
        });
      },
      { passive: true },
    );
  };

  bindScrollSnapCarousel(
    document.getElementById('proof-grid'),
    document.getElementById('proof-dots'),
    'data-proof-dot',
  );

  // Weekly batch shipping countdown in FAQ intro (hidden in waitlist mode; bfcache-safe)
  const faqBatchEl = document.getElementById('faq-batch-countdown');
  const faqBatchText = document.getElementById('faq-batch-countdown-text');
  if (faqBatchEl && faqBatchText) {
    if (!SITE_CONFIG.ORDERING_ENABLED) {
      faqBatchEl.hidden = true;
    } else {
      let timerId = null;
      const updateFaqBatchCountdown = () => {
        const nextText = formatBatchCountdown(Date.now());
        if (faqBatchText.textContent !== nextText) {
          faqBatchText.textContent = nextText;
        }
      };
      const startFaqCountdown = () => {
        updateFaqBatchCountdown();
        if (timerId === null) {
          timerId = window.setInterval(updateFaqBatchCountdown, 1000);
        }
      };
      const stopFaqCountdown = () => {
        if (timerId !== null) {
          window.clearInterval(timerId);
          timerId = null;
        }
      };
      startFaqCountdown();
      window.addEventListener('pagehide', stopFaqCountdown);
      window.addEventListener('pageshow', (event) => {
        if (event.persisted) startFaqCountdown();
      });
    }
  }

  // CTA click attribution (flushed immediately via sendBeacon before navigation to /scan)
  document.getElementById('hero-scan-btn')?.addEventListener('click', () => {
    trackEvent('hero_cta_clicked');
  });
  document.getElementById('hero-demo-btn')?.addEventListener('click', () => {
    trackEvent('hero_demo_clicked');
  });
  document.getElementById('compare-scan-btn')?.addEventListener('click', () => {
    trackEvent('hero_cta_clicked', { location: 'compare' });
  });
  document.getElementById('final-cta-scan-btn')?.addEventListener('click', () => {
    trackEvent('final_cta_clicked');
  });
  document.getElementById('final-cta-demo-btn')?.addEventListener('click', () => {
    trackEvent('final_cta_demo_clicked');
  });
  document.getElementById('mobile-sticky-cta-btn')?.addEventListener('click', () => {
    trackEvent('mobile_sticky_cta_clicked');
  });

  // Sticky Mobile CTA visibility via IntersectionObserver
  const mobileStickyCta = document.getElementById('mobile-sticky-cta');
  const productHero = document.getElementById('product-hero');
  const finalCtaSection = document.getElementById('final-cta-section');
  if (mobileStickyCta && productHero && typeof IntersectionObserver !== 'undefined') {
    const visibleMap = new Map();
    let heroScrolledPast = false;

    const syncMobileStickyVisibility = () => {
      const anyBlockingVisible = Boolean(visibleMap.get(productHero)) || Boolean(visibleMap.get(finalCtaSection));
      const shouldShow = heroScrolledPast && !anyBlockingVisible;
      mobileStickyCta.hidden = !shouldShow;
      document.body.classList.toggle('has-sticky-cta', shouldShow);
    };

    const stickyObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          visibleMap.set(entry.target, entry.isIntersecting);
          if (entry.target === productHero) {
            heroScrolledPast = !entry.isIntersecting && entry.boundingClientRect.bottom < 0;
          }
        }
        syncMobileStickyVisibility();
      },
      { threshold: 0.05 },
    );

    [productHero, finalCtaSection].forEach((el) => {
      if (el) stickyObserver.observe(el);
    });
  }

  // Funnel section-reach milestones
  if (typeof IntersectionObserver !== 'undefined') {
    const trackedSections = new Set();
    const sectionTargets = new Map(
      [
        [document.getElementById('proof-section'), 'proof'],
        [document.getElementById('why-stepped-section'), 'why_stepped'],
        [document.getElementById('faq-section'), 'faq'],
        [finalCtaSection, 'final_cta'],
      ].filter(([el]) => Boolean(el)),
    );

    if (sectionTargets.size > 0) {
      const sectionObserver = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (!entry.isIntersecting || entry.target.hidden) continue;
            const section = sectionTargets.get(entry.target);
            if (section && !trackedSections.has(section)) {
              trackedSections.add(section);
              trackEvent('section_viewed', { section });
              sectionObserver.unobserve(entry.target);
            }
          }
        },
        { threshold: 0.15 },
      );

      for (const el of sectionTargets.keys()) {
        sectionObserver.observe(el);
      }
    }
  }
}

// Preserve legacy emailed /#spec=<token> resume links (and any UTM query params) without firing a spurious / page_view
if (typeof window !== 'undefined' && /^#spec=/i.test(window.location.hash || '')) {
  window.location.replace(`./scan${window.location.search}${window.location.hash}`);
} else {
  initLanding();
}
