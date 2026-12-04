import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const OUT_DIR = path.resolve(process.cwd(), 'qa-audit', 'comprehensive');
fs.mkdirSync(OUT_DIR, { recursive: true });

const BASE_URL = process.env.QA_URL || 'http://localhost:5174';

async function auditStep(page, stepName) {
  return await page.evaluate((name) => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    const isVisible = (el) => {
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || parseFloat(style.opacity) === 0) {
        return false;
      }
      const r = el.getBoundingClientRect();
      return r.width > 0.5 && r.height > 0.5;
    };

    const panelEls = [...document.querySelectorAll('[data-qa-panel]')].filter(isVisible);
    const panels = panelEls.map((el) => {
      const r = el.getBoundingClientRect();
      return {
        name: el.getAttribute('data-qa-panel'),
        left: r.left,
        top: r.top,
        right: r.right,
        bottom: r.bottom,
        width: r.width,
        height: r.height,
      };
    });

    const collisions = [];
    for (let i = 0; i < panels.length; i++) {
      for (let j = i + 1; j < panels.length; j++) {
        const elA = panelEls[i];
        const elB = panelEls[j];
        if (elA.contains(elB) || elB.contains(elA)) continue;
        const a = panels[i];
        const b = panels[j];
        if (
          !(
            a.right <= b.left + 1 ||
            a.left >= b.right - 1 ||
            a.bottom <= b.top + 1 ||
            a.top >= b.bottom - 1
          )
        ) {
          collisions.push({ a: a.name, b: b.name, aRect: a, bRect: b });
        }
      }
    }

    const clipped = [];
    for (const p of panels) {
      if (p.left < -1 || p.top < -1 || p.right > vw + 1 || p.bottom > vh + 1) {
        clipped.push({ name: p.name, rect: p, viewport: { vw, vh } });
      }
    }

    const truncated = [];
    const textEls = [...document.querySelectorAll('button, [data-qa-panel] h1, [data-qa-panel] h2, [data-qa-panel] h3, [data-qa-panel] p')].filter(isVisible);
    for (const el of textEls) {
      if (el.closest('svg')) continue;
      if (el.scrollWidth > el.clientWidth + 2) {
        truncated.push({
          tag: el.tagName,
          text: el.textContent?.trim().slice(0, 60) || '',
          scrollWidth: el.scrollWidth,
          clientWidth: el.clientWidth,
        });
      }
    }

    const rawBodyText = document.body.innerText || '';
    const underscoreMatches = rawBodyText.match(/\b\w*_\w*\b/g) || [];

    return {
      step: name,
      viewport: { width: vw, height: vh },
      collisions,
      clipped,
      truncated,
      underscoreMatches,
    };
  }, stepName);
}

async function setTimelineYear(page, year) {
  const slider = page.locator('[data-qa-action="scrub-feedback-years"]');
  await slider.evaluate((el, val) => {
    const input = el;
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
    if (setter) setter.call(input, String(val));
    else input.value = String(val);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }, year);
}

async function run() {
  const browser = await chromium.launch({
    headless: true,
    args: [
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-webgl',
      '--ignore-gpu-blocklist',
      '--no-sandbox',
    ],
  });

  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();

  const consoleErrors = [];
  const pageErrors = [];
  const webglErrors = [];

  page.on('console', (msg) => {
    const type = msg.type();
    const text = msg.text();
    const lower = text.toLowerCase();
    if (type === 'error') {
      consoleErrors.push(text);
    }
    const isReadPixelsPerfNotice = lower.includes('gpu stall due to readpixels');
    const isBlitFeedbackNotice = lower.includes('blit feedback loop');
    const isIntentionalUnmountLog = type === 'log' && text.includes('THREE.WebGLRenderer: Context Lost.');
    if (
      !isReadPixelsPerfNotice &&
      !isBlitFeedbackNotice &&
      !isIntentionalUnmountLog &&
      (lower.includes('gl_invalid') ||
        lower.includes('glsl') ||
        (lower.includes('context lost') && (type === 'error' || type === 'warning')) ||
        (lower.includes('webgl') && (type === 'error' || type === 'warning')))
    ) {
      webglErrors.push(`[${type}] ${text}`);
    }
  });
  page.on('pageerror', (err) => pageErrors.push(err.message));

  await page.goto(BASE_URL, { waitUntil: 'networkidle', timeout: 30000 });
  await page.waitForTimeout(1100);

  const steps = [];
  const snap = async (filename, stepName) => {
    const res = await auditStep(page, stepName);
    await page.screenshot({
      path: path.join(OUT_DIR, filename),
      animations: 'disabled',
      timeout: 45000,
    });
    res.screenshot = filename;
    steps.push(res);
    console.log(
      `[${filename}] col=${res.collisions.length} clip=${res.clipped.length} trunc=${res.truncated.length} underscores=${res.underscoreMatches.length}`
    );
  };

  // 01: Brand & Orbit Hero (Water Fetcher, no clutter buttons)
  const presentButtons = await page.locator('button', { hasText: 'Present' }).count();
  const matrixButtons = await page.locator('button', { hasText: 'Matrix' }).count();
  const removedAtmosCount = await page.locator('[data-qa-action="toggle-atmos"]').count();
  const removedThermalCount = await page.locator('[data-qa-action="toggle-ir-thermal"]').count();
  const topBrandText = await page.locator('[data-qa-panel="top-brand"]').innerText();
  await snap('01_globe_orbit_sun_check.png', '01_globe_orbit_sun_check');

  // 02: 4piR^2 Architectural Plane Proof
  await page.locator('nav[aria-label="Simulation stage"] button', { hasText: '4πR²' }).click();
  await page.waitForTimeout(1150);
  const fourPiText = await page.locator('[data-qa-panel="four-pi-board"]').innerText();
  await snap('02_globe_4pi_board.png', '02_globe_4pi_board');

  // 03: Globe Textbook Rays & Season Cycle Check
  await page.locator('nav[aria-label="Simulation stage"] button', { hasText: 'Rays' }).click();
  await page.waitForTimeout(950);
  await snap('03_globe_rays_clean.png', '03_globe_rays_clean');

  // 03b: Globe Winter Axial Tilt (-23.5 deg) & snow expansion
  await page.locator('[data-qa-panel="season-bar"] button', { hasText: 'WIN' }).click();
  await page.waitForTimeout(900);
  await snap('03b_globe_winter_tilt_snow.png', '03b_globe_winter_tilt_snow');

  // Clean View [H] & Play Year cycle toggle
  await page.locator('[data-qa-panel="season-bar"] button', { hasText: 'SUM' }).click();
  await page.waitForTimeout(450);
  await page.keyboard.press('h');
  await page.waitForTimeout(300);
  const cleanHideCount = await page.locator('[data-qa-panel="region-dock"]').count();
  await page.keyboard.press('h');
  await page.waitForTimeout(300);
  const cleanRestoreCount = await page.locator('[data-qa-panel="region-dock"]').count();
  await page.locator('[data-qa-panel="season-bar"] [data-qa-action="toggle-season-play"]').click();
  await page.waitForTimeout(2650);
  await page.locator('[data-qa-panel="season-bar"] button', { hasText: 'SUM' }).click();
  await page.waitForTimeout(450);

  // 04: Simplified IBDP B.2 Equations Card (Tab)
  await page.keyboard.press('Tab');
  await page.waitForTimeout(550);
  const eqModalText = await page.locator('[data-qa-panel="equations-journal-modal"]').innerText();
  const researchIndexTabs = await page.locator('[data-qa-panel="equations-journal-modal"] button', { hasText: 'Research Index' }).count();
  await snap('04_equations_ibdp_b2.png', '04_equations_ibdp_b2');

  await page.keyboard.press('Escape');
  await page.waitForTimeout(350);
  await page.locator('nav[aria-label="Simulation stage"] button', { hasText: 'Orbit' }).click();
  await page.waitForTimeout(450);

  // 05: Deserts Calm Wide Default (Drawer collapsed by default, Timeline scrubber active, no WASD box)
  await page.locator('[data-qa-panel="region-dock"] button', { hasText: 'Deserts' }).click();
  await page.waitForTimeout(1050);
  const drawerCollapsedByDefault = (await page.locator('[data-qa-panel="island-gas-studio"]').count()) === 0;
  const wasdPadRemoved = (await page.locator('[data-qa-panel="island-wasd-pad"]').count()) === 0;
  const scrubberPresent = (await page.locator('[data-qa-panel="ocean-timeline-scrubber"]').count()) === 1;
  await page.keyboard.down('w');
  await page.keyboard.down('d');
  await page.waitForTimeout(400);
  await page.keyboard.up('w');
  await page.keyboard.up('d');
  await page.waitForTimeout(250);
  await snap('05_deserts_wide.png', '05_deserts_wide');

  // 06: Deserts Zoom: IR Mechanism (Live Wien's Law Spectrum Card + Timeline Scrubber + Spacebar freeze & Reset Camera)
  await page.locator('button', { hasText: 'Zoom: IR Mechanism' }).click();
  await page.waitForTimeout(1150);
  await page.keyboard.press(' ');
  await page.waitForTimeout(200);
  const frozenState = await page.locator('[data-qa-action="toggle-photon-freeze"]').getAttribute('aria-pressed');
  await page.keyboard.press(' ');
  await page.waitForTimeout(200);
  const resumedState = await page.locator('[data-qa-action="toggle-photon-freeze"]').getAttribute('aria-pressed');
  const resetCamCount = await page.locator('[data-qa-action="reset-island-camera"]').count();
  await page.locator('[data-qa-action="reset-island-camera"]').click();
  await page.waitForTimeout(450);
  const wienCardCount = await page.locator('[data-qa-panel="wien-spectrum-card"]').count();
  const wienCardText = wienCardCount > 0 ? await page.locator('[data-qa-panel="wien-spectrum-card"]').innerText() : '';
  await snap('06_deserts_zoom_ir_mechanism.png', '06_deserts_zoom_ir_mechanism');
  await page.locator('button', { hasText: 'Wide Island' }).click();
  await page.waitForTimeout(900);

  // Open Atmosphere drawer and verify zero collisions when open
  await page.locator('[data-qa-action="toggle-atmosphere-drawer"]').click();
  await page.waitForTimeout(350);
  const drawerOpenedCount = await page.locator('[data-qa-panel="island-gas-studio"]').count();

  // 07: Rainforests (Calm sky, subtle drift, spread molecules)
  await page.locator('[data-qa-panel="island-switcher"] button', { hasText: 'Rainforests' }).click();
  await page.waitForTimeout(800);
  await snap('07_rainforests_calm_sky.png', '07_rainforests_calm_sky');

  // 08: Temperate Air Temple + Winter
  await page.locator('[data-qa-panel="island-switcher"] button', { hasText: 'Temperate' }).click();
  await page.waitForTimeout(750);
  await snap('08_temperate_air_temple.png', '08_temperate_air_temple');
  await page.locator('[data-qa-panel="island-top-right"] button', { hasText: 'WIN' }).click();
  await page.waitForTimeout(850);
  await snap('08b_temperate_winter_snow.png', '08b_temperate_winter_snow');
  await page.locator('[data-qa-panel="island-top-right"] button', { hasText: 'SUM' }).click();
  await page.waitForTimeout(550);

  // Close drawer for calm biome transitions, re-open for preset changes
  await page.locator('[data-qa-action="toggle-atmosphere-drawer"]').click();
  await page.waitForTimeout(250);

  // 09: Poles Default
  await page.locator('[data-qa-panel="island-switcher"] button', { hasText: 'Poles' }).click();
  await page.waitForTimeout(750);
  await snap('09_poles_default.png', '09_poles_default');

  // 10: Poles Low-GHG (1850) + Year 50 via interactive scrubber -> STAYS FROZEN + Max-GHG -> MELTS!
  await page.locator('[data-qa-action="toggle-atmosphere-drawer"]').click();
  await page.waitForTimeout(250);
  await page.locator('[data-qa-panel="climate-presets"] button', { hasText: '1850 Pre-Industrial' }).click();
  await page.waitForTimeout(250);
  await setTimelineYear(page, 50);
  await page.waitForTimeout(650);
  const polesLowGhgYear50Hud = await page.locator('[data-qa-panel="island-top-left"]').innerText();
  await page.locator('[data-qa-panel="climate-presets"] button', { hasText: 'Max GHG Warming' }).click();
  await page.waitForTimeout(950);
  const polesMaxGhgHud = await page.locator('[data-qa-panel="island-top-left"]').innerText();
  await snap('10_poles_max_ghg_melted.png', '10_poles_max_ghg_melted');

  // Reset to 2026 Today & Year 0
  await page.locator('[data-qa-panel="climate-presets"] button', { hasText: '2026 Today' }).click();
  await setTimelineYear(page, 0);
  await page.waitForTimeout(450);

  // 11: Tundra Default & Winter Freeze Check
  await page.locator('[data-qa-panel="island-switcher"] button', { hasText: 'Tundra' }).click();
  await page.waitForTimeout(750);
  const tundraDefaultHud = await page.locator('[data-qa-panel="island-top-left"]').innerText();
  await snap('11_tundra_default.png', '11_tundra_default');
  await page.locator('[data-qa-panel="island-top-right"] button', { hasText: 'WIN' }).click();
  await page.waitForTimeout(850);
  const tundraWinterHud = await page.locator('[data-qa-panel="island-top-left"]').innerText();
  await snap('11b_tundra_winter_frozen.png', '11b_tundra_winter_frozen');
  await page.locator('[data-qa-panel="island-top-right"] button', { hasText: 'SUM' }).click();
  await page.waitForTimeout(550);

  // 12: Tundra 50-Yr High-GHG via Play button
  await page.locator('[data-qa-panel="climate-presets"] button', { hasText: 'Max GHG Warming' }).click();
  await page.waitForTimeout(250);
  await page.locator('[data-qa-action="toggle-feedback-loop"]').click();
  await page.waitForTimeout(2700);
  const tundraThawedHud = await page.locator('[data-qa-panel="island-top-left"]').innerText();
  await snap('12_tundra_50yr_high_ghg_thawed.png', '12_tundra_50yr_high_ghg_thawed');

  // 13: Tundra 50-Yr Low-GHG (1850 Pre-Industrial) -> FROZEN!
  await page.locator('[data-qa-panel="climate-presets"] button', { hasText: '1850 Pre-Industrial' }).click();
  await setTimelineYear(page, 50);
  await page.waitForTimeout(700);
  await snap('13_tundra_50yr_low_ghg_frozen.png', '13_tundra_50yr_low_ghg_frozen');

  // Reset to 2026 Today Year 0 for Oceans
  await page.locator('[data-qa-panel="climate-presets"] button', { hasText: '2026 Today' }).click();
  await setTimelineYear(page, 0);
  await page.waitForTimeout(450);

  // 14: Oceans Year 0
  await page.locator('[data-qa-panel="island-switcher"] button', { hasText: 'Oceans' }).click();
  await page.waitForTimeout(750);
  await snap('14_oceans_year_0.png', '14_oceans_year_0');

  // 15: Oceans Year 50 High-GHG
  await page.locator('[data-qa-panel="climate-presets"] button', { hasText: 'Max GHG Warming' }).click();
  await setTimelineYear(page, 50);
  await page.waitForTimeout(950);
  const oceansYear50Hud = await page.locator('[data-qa-panel="island-top-left"]').innerText();
  const scrubberYear50Text = await page.locator('[data-qa-panel="ocean-timeline-scrubber"]').innerText();
  await snap('15_oceans_year_50_high_ghg.png', '15_oceans_year_50_high_ghg');

  // 16: Oceans Year 50 Low-GHG Frozen
  await page.locator('[data-qa-panel="climate-presets"] button', { hasText: '1850 Pre-Industrial' }).click();
  await setTimelineYear(page, 50);
  await page.waitForTimeout(750);
  const oceansYear50LowGhgHud = await page.locator('[data-qa-panel="island-top-left"]').innerText();
  await snap('16_oceans_year_50_low_ghg_frozen.png', '16_oceans_year_50_low_ghg_frozen');

  // 17: Aerosol Cooling Reflection
  await page.locator('[data-qa-panel="climate-presets"] button', { hasText: 'Aerosol Cooling' }).click();
  await page.waitForTimeout(850);
  await snap('17_aerosol_cooling_reflection.png', '17_aerosol_cooling_reflection');

  const ibdpB2Checks =
    eqModalText.includes('S / 4') &&
    eqModalText.includes('e σ T⁴') &&
    eqModalText.includes('0.5 µm') &&
    eqModalText.includes('10 µm') &&
    eqModalText.includes('5.67 × 10⁻⁸') &&
    !eqModalText.includes('5.67e-8') &&
    !eqModalText.includes('Clausius-Clapeyron');

  const rebrandValid = topBrandText.includes('Water Fetcher');
  const clutterRemovedValid = removedAtmosCount === 0 && removedThermalCount === 0 && wasdPadRemoved;
  const luxuryLayoutValid = drawerCollapsedByDefault && drawerOpenedCount === 1 && scrubberPresent && scrubberYear50Text.includes('Yr 50');
  const lowGhgStaysFrozen = polesLowGhgYear50Hud.includes('0.71') || polesLowGhgYear50Hud.includes('0.72');
  const maxGhgMeltsPoles = !polesMaxGhgHud.includes('0.72') && (polesMaxGhgHud.includes('0.30') || polesMaxGhgHud.includes('0.31'));
  const maxGhgThawsTundra = tundraDefaultHud.includes('0.42') && (tundraThawedHud.includes('0.20') || tundraThawedHud.includes('0.21'));
  const oceansLowGhgParity = oceansYear50LowGhgHud.includes('0.08') || oceansYear50LowGhgHud.includes('0.09');
  const cleanToggleValid = cleanHideCount === 0 && cleanRestoreCount === 1;
  const wienSpectrumValid = wienCardCount === 1 && wienCardText.includes('Earth Peak');
  const islandUxControlsValid = frozenState === 'true' && resumedState === 'false' && resetCamCount === 1;
  const winterTundraFreezes = tundraWinterHud.includes('0.78');

  const totalCollisions = steps.reduce((acc, s) => acc + s.collisions.length, 0);
  const totalClipped = steps.reduce((acc, s) => acc + s.clipped.length, 0);
  const totalTruncated = steps.reduce((acc, s) => acc + s.truncated.length, 0);
  const totalUnderscores = steps.reduce((acc, s) => acc + s.underscoreMatches.length, 0);

  const passed =
    presentButtons === 0 &&
    matrixButtons === 0 &&
    researchIndexTabs === 0 &&
    rebrandValid &&
    clutterRemovedValid &&
    luxuryLayoutValid &&
    ibdpB2Checks &&
    fourPiText.includes('340.3') &&
    lowGhgStaysFrozen &&
    maxGhgMeltsPoles &&
    maxGhgThawsTundra &&
    oceansLowGhgParity &&
    cleanToggleValid &&
    wienSpectrumValid &&
    islandUxControlsValid &&
    winterTundraFreezes &&
    totalCollisions === 0 &&
    totalClipped === 0 &&
    totalTruncated === 0 &&
    totalUnderscores === 0 &&
    consoleErrors.length === 0 &&
    pageErrors.length === 0 &&
    webglErrors.length === 0;

  const report = {
    passed,
    url: BASE_URL,
    timestamp: new Date().toISOString(),
    checks: {
      rebrandValid,
      clutterRemovedValid,
      luxuryLayoutValid,
      presentBarRemoved: presentButtons === 0,
      matrixButtonRemoved: matrixButtons === 0,
      researchIndexRemoved: researchIndexTabs === 0,
      ibdpB2Checks,
      fourPiConsistent340_3: fourPiText.includes('340.3'),
      lowGhgStaysFrozen,
      polesLowGhgYear50Hud,
      maxGhgMeltsPoles,
      polesMaxGhgHud,
      maxGhgThawsTundra,
      tundraDefaultHud,
      tundraWinterHud,
      tundraThawedHud,
      oceansYear50Hud,
      oceansYear50LowGhgHud,
      oceansLowGhgParity,
      scrubberYear50Text,
      cleanToggleValid,
      wienSpectrumValid,
      islandUxControlsValid,
      winterTundraFreezes,
    },
    summary: {
      stepsCount: steps.length,
      totalCollisions,
      totalClipped,
      totalTruncated,
      totalUnderscores,
      consoleErrorsCount: consoleErrors.length,
      pageErrorsCount: pageErrors.length,
      webglErrorsCount: webglErrors.length,
    },
    consoleErrors,
    pageErrors,
    webglErrors,
    steps,
  };

  fs.writeFileSync(
    path.join(OUT_DIR, 'audit-report.json'),
    JSON.stringify(report, null, 2),
    'utf8'
  );

  await browser.close();
  console.log('COMPREHENSIVE_QA_PASSED:', passed);
  console.log('CHECKS:', JSON.stringify(report.checks));
  if (!passed) process.exit(1);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
