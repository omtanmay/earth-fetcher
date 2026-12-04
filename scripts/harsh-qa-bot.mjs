import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const OUT_DIR = path.resolve(process.cwd(), 'qa-audit');
fs.mkdirSync(OUT_DIR, { recursive: true });

const BASE_URL = process.env.QA_URL || 'http://localhost:5173';

function rectsOverlap(a, b, pad = 1) {
  return !(
    a.right <= b.left + pad ||
    a.left >= b.right - pad ||
    a.bottom <= b.top + pad ||
    a.top >= b.bottom - pad
  );
}

async function auditStep(page, stepName) {
  const result = await page.evaluate(() => {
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
        rect: { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height },
      };
    });

    const clipped = [];
    const truncated = [];

    const checkTargets = [
      ...panelEls.map((el) => ({ el, label: `panel:${el.getAttribute('data-qa-panel')}` })),
      ...[...document.querySelectorAll('button')].filter(isVisible).map((el) => ({
        el,
        label: `button:${el.textContent?.trim().slice(0, 32) || 'icon'}`,
      })),
    ];

    for (const { el, label } of checkTargets) {
      const r = el.getBoundingClientRect();
      if (r.left < -1 || r.top < -1 || r.right > vw + 1 || r.bottom > vh + 1) {
        clipped.push({ label, rect: { left: r.left, top: r.top, right: r.right, bottom: r.bottom }, vw, vh });
      }
    }

    const textEls = [...document.querySelectorAll('button, button *, [data-qa-panel] div, [data-qa-panel] span')].filter(isVisible);
    for (const el of textEls) {
      if (el.children.length === 0 && el.textContent && el.textContent.trim().length > 0) {
        if (el.scrollWidth > el.clientWidth + 1) {
          truncated.push({
            text: el.textContent.trim().slice(0, 48),
            scrollWidth: el.scrollWidth,
            clientWidth: el.clientWidth,
          });
        }
      }
    }

    const buttons = [...document.querySelectorAll('button')].filter(isVisible).map((el) => {
      const r = el.getBoundingClientRect();
      return {
        text: el.textContent?.trim().slice(0, 32) || 'icon',
        rect: { left: r.left, top: r.top, right: r.right, bottom: r.bottom },
      };
    });

    return { panels, buttons, clipped, truncated, vw, vh };
  });

  const collisions = [];
  for (let i = 0; i < result.panels.length; i++) {
    for (let j = i + 1; j < result.panels.length; j++) {
      const a = result.panels[i];
      const b = result.panels[j];
      if (rectsOverlap(a.rect, b.rect, 0)) {
        collisions.push({ kind: 'panel-overlap', a: a.name, b: b.name, aRect: a.rect, bRect: b.rect });
      }
    }
  }
  for (let i = 0; i < result.buttons.length; i++) {
    for (let j = i + 1; j < result.buttons.length; j++) {
      const a = result.buttons[i];
      const b = result.buttons[j];
      if (rectsOverlap(a.rect, b.rect, 0)) {
        collisions.push({ kind: 'button-overlap', a: a.text, b: b.text, aRect: a.rect, bRect: b.rect });
      }
    }
  }

  return {
    step: stepName,
    viewport: { width: result.vw, height: result.vh },
    collisions,
    clipped: result.clipped,
    truncated: result.truncated,
  };
}

async function main() {
  const browser = await chromium.launch({
    headless: true,
    args: [
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-webgl',
      '--enable-unsafe-swiftshader',
      '--ignore-gpu-blocklist',
    ],
  });

  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();

  const consoleErrors = [];
  const pageErrors = [];
  const webglErrors = [];

  page.on('console', (msg) => {
    const type = msg.type();
    const txt = msg.text();
    if (type === 'error') {
      consoleErrors.push(txt);
    } else if (/webgl|glsl|shader/i.test(txt) && !/ReadPixels/i.test(txt)) {
      webglErrors.push(`[${type}] ${txt}`);
    }
  });
  page.on('pageerror', (err) => {
    pageErrors.push(String(err));
  });

  await page.goto(BASE_URL, { waitUntil: 'networkidle' });
  await page.waitForSelector('canvas', { timeout: 10000 });
  await page.waitForTimeout(2000);

  const steps = [];
  const snap = async (filename, stepName) => {
    const filePath = path.join(OUT_DIR, filename);
    await page.screenshot({ path: filePath, animations: 'disabled', timeout: 45000 });
    const audit = await auditStep(page, stepName);
    steps.push({ ...audit, screenshot: filename });
    console.log(
      `[${filename}] collisions=${audit.collisions.length} clipped=${audit.clipped.length} truncated=${audit.truncated.length}`
    );
  };

  // 01: Orbit Initial (Natural Earth coastlines)
  await snap('01_orbit_initial.png', '01_orbit_initial');

  // 02: Drag 360 across globe
  await page.mouse.move(720, 450);
  await page.mouse.down();
  await page.mouse.move(540, 420, { steps: 12 });
  await page.mouse.up();
  await page.waitForTimeout(500);
  await snap('02_drag_360.png', '02_drag_360');

  // 03: 02 4piR^2 Visual Proof mode
  await page.locator('nav[aria-label="Simulation stage"] button', { hasText: '4πR²' }).click();
  await page.waitForTimeout(850);
  await snap('03_four_pi_board.png', '03_four_pi_board');

  // 04: 03 Rays + Hover Ray Focus Isolation ("Reflected (α)")
  await page.locator('nav[aria-label="Simulation stage"] button', { hasText: 'Rays' }).click();
  await page.waitForTimeout(950);
  await page.locator('[data-qa-panel="rays-legend"] button', { hasText: 'Reflected' }).hover();
  await page.waitForTimeout(400);
  await snap('04_textbook_rays_and_focus_hover.png', '04_textbook_rays_and_focus_hover');

  // 05: Presentation Mode Step 1 -> Step 2 -> Step 3
  await page.mouse.move(50, 50);
  await page.locator('button', { hasText: 'Present' }).click();
  await page.waitForTimeout(450);
  await page.locator('button[aria-label="Next presentation step"]').click();
  await page.waitForTimeout(450);
  await snap('05_present_step_1_to_5.png', '05_present_step_1_to_5');
  // Toggle presentation off for clean hover test
  await page.locator('button', { hasText: 'Present' }).click();
  await page.waitForTimeout(250);

  // 06: Hover Deserts region pill
  await page.locator('[data-qa-panel="region-dock"] button', { hasText: 'Deserts' }).hover();
  await page.waitForTimeout(450);
  await snap('06_region_hover.png', '06_region_hover');

  // 07: Click Deserts -> enter 3D Island -> fly WASD Sky-Glider (W + D)
  await page.locator('[data-qa-panel="region-dock"] button', { hasText: 'Deserts' }).click();
  await page.waitForTimeout(950);
  await page.keyboard.down('w');
  await page.keyboard.down('d');
  await page.waitForTimeout(550);
  await page.keyboard.up('w');
  await page.keyboard.up('d');
  await page.waitForTimeout(300);
  await snap('07_deserts_3d_wasd_island.png', '07_deserts_3d_wasd_island');

  // 07b: Quick check Poles & Rainforests sculpted dioramas
  await page.locator('[data-qa-panel="island-switcher"] button', { hasText: 'Poles' }).click();
  await page.waitForTimeout(650);
  await snap('07b_poles_3d_island.png', '07b_poles_3d_island');

  await page.locator('[data-qa-panel="island-switcher"] button', { hasText: 'Rainforests' }).click();
  await page.waitForTimeout(650);
  await snap('07c_rainforests_3d_island.png', '07c_rainforests_3d_island');

  // 08: Switch to Oceans -> Run 50-Yr Ocean Feedback Loop
  await page.locator('[data-qa-panel="island-switcher"] button', { hasText: 'Oceans' }).click();
  await page.waitForTimeout(500);
  await page.locator('button', { hasText: 'Run 50-Yr Ocean Feedback' }).click();
  await page.waitForTimeout(1400);
  await snap('08_oceans_feedback_loop_running.png', '08_oceans_feedback_loop_running');

  // 09: Adjust CO2 & PM2.5 gas sliders
  await page.locator('input[aria-label="Carbon Dioxide"]').fill('720');
  await page.locator('input[aria-label="Carbon Dioxide"]').dispatchEvent('change');
  await page.locator('input[aria-label="Fine Particulates"]').fill('78');
  await page.locator('input[aria-label="Fine Particulates"]').dispatchEvent('change');
  await page.waitForTimeout(450);
  await snap('09_gas_sliders_updated.png', '09_gas_sliders_updated');

  // 10: Open Region & Gas Matrix + Global Weighted Average
  await page.locator('button', { hasText: 'Matrix' }).first().click();
  await page.waitForTimeout(500);
  await snap('10_region_gas_matrix_global_avg.png', '10_region_gas_matrix_global_avg');

  // 10b: Select individual H2O gas pill inside Matrix
  await page
    .locator('[data-qa-panel="region-matrix-modal"] button', { hasText: 'H₂O' })
    .first()
    .click();
  await page.waitForTimeout(350);
  await snap('10b_matrix_h2o_selected.png', '10b_matrix_h2o_selected');

  // 11: Press Tab to open Equations & Quantum Lab Journal
  await page.keyboard.press('Tab');
  await page.waitForTimeout(500);
  await snap('11_equations_journal_tab.png', '11_equations_journal_tab');

  // 11b: Switch to 2. Research Index tab
  await page
    .locator('[data-qa-panel="equations-journal-modal"] button', { hasText: '2. Research Index' })
    .click();
  await page.waitForTimeout(350);
  await snap('11b_journal_research_index.png', '11b_journal_research_index');

  const totalCollisions = steps.reduce((acc, s) => acc + s.collisions.length, 0);
  const totalClipped = steps.reduce((acc, s) => acc + s.clipped.length, 0);
  const totalTruncated = steps.reduce((acc, s) => acc + s.truncated.length, 0);
  const passed =
    totalCollisions === 0 &&
    totalClipped === 0 &&
    totalTruncated === 0 &&
    consoleErrors.length === 0 &&
    pageErrors.length === 0 &&
    webglErrors.length === 0;

  const report = {
    passed,
    url: BASE_URL,
    timestamp: new Date().toISOString(),
    summary: {
      stepsCount: steps.length,
      totalCollisions,
      totalClipped,
      totalTruncated,
      consoleErrorsCount: consoleErrors.length,
      pageErrorsCount: pageErrors.length,
      webglErrorsCount: webglErrors.length,
    },
    consoleErrors,
    pageErrors,
    webglErrors,
    steps,
  };

  fs.writeFileSync(path.join(OUT_DIR, 'qa-report.json'), JSON.stringify(report, null, 2));
  console.log('QA_PASSED:', passed);
  await browser.close();
  if (!passed) process.exitCode = 1;
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
