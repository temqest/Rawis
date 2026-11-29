import { expect, test, type Page } from '@playwright/test';

const DEV_EMAIL = process.env.RAWI_OPERATOR_EMAIL || 'operator@rawi.local';
const DEV_PASSWORD = process.env.RAWI_OPERATOR_PASSWORD || 'bicol-dev-2026';

async function signInToDashboard(page: Page) {
  await page.goto('/login');
  await page.getByLabel('Operator Email').fill(DEV_EMAIL);
  await page.getByLabel('Password').fill(DEV_PASSWORD);
  await page.getByTestId('login-submit').click();
  await expect(page).toHaveURL(/\/dashboard$/);
}

test.describe('Animated Storm Timeline Simulation', () => {
  test('opens Storm Timeline player, animates storm eye, and updates cascade impact counts on scrub/play', async ({
    page,
  }) => {
    await signInToDashboard(page);

    await expect(page.getByRole('heading', { name: 'Rawi' })).toBeVisible();

    // Activate Storm Timeline mode
    const toggleBtn = page.getByTestId('toggle-storm-timeline');
    await toggleBtn.click();
    await expect(toggleBtn).toHaveAttribute('aria-pressed', 'true');

    const player = page.getByTestId('simulation-player');
    await expect(player).toBeVisible();
    await expect(page.getByTestId('sim-time-readout')).toContainText('T-12h');

    // Verify storm eye & track overlay are rendered on the map (SVG fallback or Mapbox)
    const svgEye = page.getByTestId('svg-storm-eye');
    if (await svgEye.isVisible().catch(() => false)) {
      const cxBefore = await svgEye.getAttribute('cx');

      // Scrub to Landfall (T=0h)
      const scrubber = page.getByTestId('sim-scrubber');
      await scrubber.fill('0');
      await expect(page.getByTestId('sim-time-readout')).toContainText('LANDFALL');
      await expect(page.getByTestId('sim-phase-label')).toContainText('Naga & Cam Sur Eyewall');

      const cxAtLandfall = await svgEye.getAttribute('cx');
      expect(cxAtLandfall).not.toBe(cxBefore);
    } else {
      const scrubber = page.getByTestId('sim-scrubber');
      await scrubber.fill('0');
      await expect(page.getByTestId('sim-time-readout')).toContainText('LANDFALL');
    }

    // Verify high/critical power count is non-zero at landfall
    const powerCountText = await page.getByTestId('sim-power-count').innerText();
    const powerAffected = Number(powerCountText.split('/')[0]);
    expect(powerAffected).toBeGreaterThan(20);

    // Toggle Play and verify time advances
    await page.getByTestId('sim-play-pause').click();
    await page.waitForTimeout(800);
    await page.getByTestId('sim-play-pause').click();
    const timeAfterPlay = await page.getByTestId('sim-time-readout').innerText();
    expect(timeAfterPlay).not.toContain('LANDFALL');

    // Exit simulation cleanly
    await page.getByTestId('sim-exit').click();
    await expect(player).toBeHidden();
  });

  test('opens Storm Simulator left tab, builds a custom storm, and displays 10:30 PM PHT schedule', async ({
    page,
  }) => {
    await signInToDashboard(page);

    await page.getByTestId('nav-storm-simulator').click();
    await expect(page.getByTestId('storm-simulator-view')).toBeVisible();

    // Switch to Custom Storm Builder
    await page.getByTestId('sim-mode-custom').click();
    await page.getByTestId('custom-storm-name').fill('Typhoon Pepito Custom');
    await page.getByTestId('custom-landfall-select').selectOption('naga-city');

    // Set Philippine Time Landfall to 10:30 PM PHT and jump to Landfall
    await page.getByTestId('sim-landfall-time').fill('2026-11-26T22:30');
    await page.getByTestId('sim-scrubber').fill('0');

    await expect(page.getByTestId('sim-pht-readout')).toContainText('10:30 PM PHT');
    await expect(page.getByTestId('sim-time-readout')).toContainText('LANDFALL');
  });

  test('supports collapsing Storm Scenario Studio, fullscreen focus mode, and clickable timeline ticks', async ({
    page,
  }) => {
    await signInToDashboard(page);

    await page.getByTestId('nav-storm-simulator').click();
    await expect(page.getByTestId('storm-simulator-view')).toBeVisible();

    // Prominent PHT Time HUD is visible at the top of the simulator
    await expect(page.getByTestId('sim-time-hud')).toBeVisible();

    // Storm Scenario Studio starts open on desktop and can be hidden
    const studio = page.getByTestId('storm-scenario-studio');
    await expect(studio).toHaveAttribute('aria-hidden', 'false');
    await page.getByTestId('close-studio').click();
    await expect(studio).toHaveAttribute('aria-hidden', 'true');

    // Re-open via toggle button
    await page.getByTestId('toggle-studio').click();
    await expect(studio).toHaveAttribute('aria-hidden', 'false');

    // Clickable Landfall (0h) tick jumps directly to landfall
    await page.getByTestId('sim-tick-0').click();
    await expect(page.getByTestId('sim-time-readout')).toContainText('LANDFALL');

    // Enter Fullscreen / Focus mode hides outer sidebar
    await page.getByTestId('sim-fullscreen-toggle').click();
    await expect(page.getByTestId('nav-storm-simulator')).toBeHidden();

    // Exit Fullscreen restores outer sidebar
    await page.getByTestId('sim-fullscreen-toggle').click();
    await expect(page.getByTestId('nav-storm-simulator')).toBeVisible();
  });
});
