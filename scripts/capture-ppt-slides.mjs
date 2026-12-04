import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const BASE_URL = process.env.QA_URL || 'http://localhost:5174';
const OUT_DIR = path.resolve(process.cwd(), 'ppt-assets');
fs.mkdirSync(OUT_DIR, { recursive: true });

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

  const context = await browser.newContext({
    viewport: { width: 1920, height: 1080 },
    deviceScaleFactor: 1,
  });
  const page = await context.newPage();

  const consoleErrors = [];
  const pageErrors = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => pageErrors.push(err.message));

  await page.goto(BASE_URL, { waitUntil: 'networkidle', timeout: 30000 });
  await page.waitForTimeout(1150);

  let isClean = false;
  const setCleanView = async (wantClean) => {
    if (isClean === wantClean) return;
    await page.keyboard.press('h');
    isClean = wantClean;
    await page.waitForTimeout(260);
  };

  const savedSlides = [];
  const captureSlide = async (filename) => {
    const fullPath = path.join(OUT_DIR, filename);
    await page.screenshot({
      path: fullPath,
      animations: 'disabled',
      timeout: 60000,
    });
    savedSlides.push(fullPath);
    console.log('CAPTURED:', fullPath);
  };

  // Slide 01: Clean 3D Natural Earth in Summer orbit
  await setCleanView(true);
  await page.waitForTimeout(650);
  await captureSlide('slide01_hero_earth_orbit.png');
  await captureSlide('slide06a_season_summer_globe.png');

  // Slide 06b: Globe Winter (-23.5 deg tilt, expanded Northern snowpack & sea-ice)
  await page.locator('[data-qa-panel="season-bar"] button', { hasText: 'WIN' }).click();
  await page.waitForTimeout(950);
  await captureSlide('slide06b_season_winter_globe.png');

  await page.locator('[data-qa-panel="season-bar"] button', { hasText: 'SUM' }).click();
  await page.waitForTimeout(750);

  // Slide 02: 02 4piR^2 Architectural Plane Proof
  await setCleanView(false);
  await page.locator('nav[aria-label="Simulation stage"] button', { hasText: '4πR²' }).click();
  await page.waitForTimeout(1250);
  await captureSlide('slide02_four_pi_shadow_proof.png');

  // Slide 03b: Globe in 03 Rays
  await page.locator('nav[aria-label="Simulation stage"] button', { hasText: 'Rays' }).click();
  await page.waitForTimeout(1050);
  await setCleanView(true);
  await page.waitForTimeout(450);
  await captureSlide('slide03b_atmos_on_288k_rays.png');

  // Slide 04: Clean IBDP Physics B.2 Equations card ([TAB])
  await setCleanView(false);
  await page.locator('nav[aria-label="Simulation stage"] button', { hasText: 'Orbit' }).click();
  await page.waitForTimeout(550);
  await page.keyboard.press('Tab');
  await page.waitForTimeout(600);
  await captureSlide('slide04_ibdp_b2_equations.png');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);

  // Slide 05: Deserts in Zoom: IR Mechanism (spread sky molecules + Wien Spectrum + Scrubber)
  await page.locator('[data-qa-panel="region-dock"] button', { hasText: 'Deserts' }).click();
  await page.waitForTimeout(950);
  await page.locator('button', { hasText: 'Zoom: IR Mechanism' }).click();
  await page.waitForTimeout(1150);
  await captureSlide('slide05_zoom_ir_mechanism_wien.png');
  await page.locator('button', { hasText: 'Wide Island' }).click();
  await page.waitForTimeout(800);

  // Slide 07a: Tundra Summer
  await page.locator('[data-qa-panel="island-switcher"] button', { hasText: 'Tundra' }).click();
  await setCleanView(true);
  await page.waitForTimeout(850);
  await captureSlide('slide07a_tundra_summer_thaw.png');

  // Slide 07b: Tundra Winter
  await page.locator('[data-qa-panel="island-top-right"] button', { hasText: 'WIN' }).click();
  await page.waitForTimeout(1050);
  await captureSlide('slide07b_tundra_winter_frozen.png');
  await page.locator('[data-qa-panel="island-top-right"] button', { hasText: 'SUM' }).click();
  await setCleanView(false);
  await page.waitForTimeout(600);

  // Slide 08a: Rainforests (calm luxury view)
  await page.locator('[data-qa-panel="island-switcher"] button', { hasText: 'Rainforests' }).click();
  await page.waitForTimeout(950);
  await captureSlide('slide08a_rainforests_low_albedo.png');

  // Slide 08b: Temperate Zone in Autumn
  await page.locator('[data-qa-panel="island-switcher"] button', { hasText: 'Temperate' }).click();
  await page.locator('[data-qa-panel="island-top-right"] button', { hasText: 'AUT' }).click();
  await setCleanView(true);
  await page.waitForTimeout(1050);
  await captureSlide('slide08b_temperate_autumn_leaves.png');
  await page.locator('[data-qa-panel="island-top-right"] button', { hasText: 'SUM' }).click();
  await setCleanView(false);
  await page.waitForTimeout(600);

  // Slide 09: Oceans on Aerosol Cooling preset (open collapsible drawer -> apply preset)
  await page.locator('[data-qa-panel="island-switcher"] button', { hasText: 'Oceans' }).click();
  await page.waitForTimeout(750);
  await page.locator('[data-qa-action="toggle-atmosphere-drawer"]').click();
  await page.waitForTimeout(300);
  await page.locator('[data-qa-panel="climate-presets"] button', { hasText: 'Aerosol Cooling' }).click();
  await page.locator('[data-qa-action="toggle-atmosphere-drawer"]').click();
  await page.waitForTimeout(950);
  await captureSlide('slide09_aerosol_cooling_so2_pm.png');

  // Slide 11a: Oceans at Year 50 under 1850 Pre-Industrial (sea-ice intact & frozen)
  await page.locator('[data-qa-action="toggle-atmosphere-drawer"]').click();
  await page.locator('[data-qa-panel="climate-presets"] button', { hasText: '1850 Pre-Industrial' }).click();
  await page.locator('[data-qa-action="toggle-atmosphere-drawer"]').click();
  await setTimelineYear(page, 50);
  await page.waitForTimeout(850);
  await captureSlide('slide11a_oceans_year0_vs_low_ghg_frozen.png');

  // Slide 11b: Oceans at Year 50 under Max GHG Warming + Floating Timeline Scrubber
  await page.locator('[data-qa-action="toggle-atmosphere-drawer"]').click();
  await page.locator('[data-qa-panel="climate-presets"] button', { hasText: 'Max GHG Warming' }).click();
  await page.locator('[data-qa-action="toggle-atmosphere-drawer"]').click();
  await setTimelineYear(page, 50);
  await page.waitForTimeout(1050);
  await captureSlide('slide11b_oceans_year50_max_ghg_feedback.png');

  await browser.close();

  console.log('PPT_SLIDES_COUNT:', savedSlides.length);
  console.log('PPT_ERRORS:', JSON.stringify({ consoleErrors, pageErrors }));
  if (consoleErrors.length > 0 || pageErrors.length > 0) {
    process.exit(1);
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
