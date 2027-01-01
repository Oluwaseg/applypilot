// Styles for the in-page assistant panel and launcher (rendered inside a shadow root).
export const PANEL_STYLES = `
  :host { all: initial; }
  .ap-root {
    position: fixed;
    inset: 0;
    z-index: 2147483646;
    pointer-events: none;
    font: 13px/1.5 "Inter", ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    color: #101828;
    -webkit-font-smoothing: antialiased;
  }
  .ap-root *, .ap-root *::before, .ap-root *::after { box-sizing: border-box; }
  .ap-root button, .ap-root select, .ap-root input, .ap-root textarea { font: inherit; }
  .ap-root svg { display: block; }

  /* Launcher: logo-only floating button */
  .ap-launcher-area {
    position: fixed;
    right: 18px;
    top: 18px;
    pointer-events: none;
    z-index: 2147483647;
    width: 50px;
    height: 50px;
  }
  .ap-launcher-area.ap-placed { right: auto; top: auto; }
  .ap-launcher {
    pointer-events: auto;
    touch-action: none;
    user-select: none;
    display: grid;
    place-items: center;
    width: 50px;
    height: 50px;
    padding: 0;
    border: 1px solid #e4e7ec;
    border-radius: 50%;
    background: #ffffff;
    cursor: pointer;
    box-shadow: 0 10px 26px rgba(16, 24, 40, 0.16), 0 1px 3px rgba(16, 24, 40, 0.1);
    transition: box-shadow 0.18s ease, border-color 0.18s ease, transform 0.18s ease;
  }
  .ap-launcher:hover, .ap-launcher-area:hover .ap-launcher {
    transform: translateY(-2px);
    border-color: #b9efd8;
    box-shadow: 0 0 0 4px rgba(0, 214, 143, 0.14), 0 14px 30px rgba(16, 24, 40, 0.2);
  }
  .ap-launcher:active { transform: translateY(0) scale(0.97); }
  .ap-launcher-mark {
    width: 34px;
    height: 34px;
    border-radius: 10px;
    overflow: hidden;
    flex-shrink: 0;
    box-shadow: 0 0 0 1px rgba(16, 24, 40, 0.06);
  }
  .ap-launcher-mark img { width: 100%; height: 100%; display: block; object-fit: cover; }

  /* Small close badge on hover: hide until next visit */
  .ap-launcher-x {
    position: absolute;
    top: -6px;
    left: -6px;
    width: 22px;
    height: 22px;
    padding: 0;
    display: grid;
    place-items: center;
    border: 1px solid #d0d5dd;
    border-radius: 50%;
    background: #ffffff;
    color: #344054;
    cursor: pointer;
    pointer-events: auto;
    box-shadow: 0 2px 6px rgba(16, 24, 40, 0.14);
    opacity: 0;
    visibility: hidden;
    transform: scale(0.8);
    transition: opacity 0.14s ease, transform 0.14s ease, visibility 0.14s, background 0.12s, color 0.12s;
    z-index: 2;
  }
  .ap-launcher-x svg { width: 11px; height: 11px; }
  .ap-launcher-x:hover { background: #101828; color: #ffffff; border-color: #101828; }
  .ap-launcher-area:hover .ap-launcher-x,
  .ap-launcher-area:focus-within .ap-launcher-x {
    opacity: 1;
    visibility: visible;
    transform: scale(1);
  }

  /* Hover menu: hide options */
  .ap-launcher-menu {
    position: absolute;
    top: 100%;
    right: 0;
    padding-top: 10px;
    opacity: 0;
    visibility: hidden;
    transform: translateY(-4px);
    pointer-events: none;
    transition: opacity 0.14s ease, transform 0.14s ease, visibility 0.14s;
    z-index: 3;
  }
  .ap-launcher-area:hover .ap-launcher-menu,
  .ap-launcher-area:focus-within .ap-launcher-menu {
    opacity: 1;
    visibility: visible;
    transform: translateY(0);
    pointer-events: auto;
  }
  .ap-launcher-menu-card {
    display: flex;
    flex-direction: column;
    min-width: 196px;
    padding: 6px;
    border: 1px solid #e4e7ec;
    border-radius: 12px;
    background: #ffffff;
    box-shadow: 0 16px 36px rgba(16, 24, 40, 0.18), 0 2px 6px rgba(16, 24, 40, 0.06);
  }
  .ap-launcher-menu-item {
    display: flex;
    align-items: center;
    width: 100%;
    height: 36px;
    padding: 0 10px;
    border: 0;
    border-radius: 8px;
    background: transparent;
    color: #101828;
    font: 500 13px/1 "Inter", ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    text-align: left;
    white-space: nowrap;
    cursor: pointer;
    transition: background 0.12s, color 0.12s;
  }
  .ap-launcher-menu-item:hover { background: #f2f4f7; }
  .ap-launcher-menu-item.ap-danger:hover { background: #fef3f2; color: #b42318; }

  /* Panel */
  .ap-panel {
    position: fixed;
    top: 0;
    right: 0;
    bottom: 0;
    pointer-events: auto;
    z-index: 2147483647;
    width: min(404px, 100vw);
    display: flex;
    flex-direction: column;
    background: linear-gradient(180deg, #e9faf2 0%, #f6f8f7 300px);
    color: #101828;
    border-left: 1px solid #e1ebe6;
    box-shadow: -18px 0 54px rgba(16, 24, 40, 0.14);
    animation: apPanelIn 0.24s cubic-bezier(0.2, 0.8, 0.2, 1);
  }

  .ap-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    height: 58px;
    padding: 0 10px 0 14px;
    background: #ffffff;
    border-bottom: 1px solid #e6ece9;
    flex-shrink: 0;
  }
  .ap-brand { display: flex; align-items: center; gap: 9px; min-width: 0; }
  .ap-logo {
    width: 30px;
    height: 30px;
    border-radius: 9px;
    overflow: hidden;
    flex-shrink: 0;
    box-shadow: 0 0 0 1px rgba(16, 24, 40, 0.06);
  }
  .ap-logo img { width: 100%; height: 100%; display: block; object-fit: cover; }
  .ap-brand-text { min-width: 0; }
  .ap-brand-name { font-size: 14.5px; font-weight: 700; letter-spacing: -0.015em; line-height: 1.2; color: #101828; }
  .ap-status {
    display: flex;
    align-items: center;
    gap: 5px;
    margin-top: 3px;
    font-size: 11px;
    font-weight: 500;
    color: #667085;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .ap-dot { width: 6px; height: 6px; border-radius: 50%; background: #d0d5dd; flex-shrink: 0; }
  .ap-dot.ok { background: #00c47a; }
  .ap-dot.bad { background: #f04438; }
  .ap-dot.warn { background: #f79009; }
  .ap-sep { width: 3px; height: 3px; border-radius: 50%; background: #d0d5dd; flex-shrink: 0; }
  .ap-ws { overflow: hidden; text-overflow: ellipsis; color: #475467; font-weight: 550; }
  .ap-head-tools { display: flex; align-items: center; gap: 6px; flex-shrink: 0; }
  .ap-icon-btn {
    width: 32px;
    height: 32px;
    border-radius: 50%;
    border: 1px solid #e4e7ec;
    background: #ffffff;
    color: #475467;
    display: grid;
    place-items: center;
    cursor: pointer;
    flex-shrink: 0;
    transition: background 0.12s, color 0.12s, border-color 0.12s;
  }
  .ap-icon-btn:hover { background: #f2f4f7; color: #101828; border-color: #d0d5dd; }
  .ap-icon-btn svg { width: 15px; height: 15px; }
  .ap-icon-btn-close { background: #101828; border-color: #101828; color: #ffffff; }
  .ap-icon-btn-close:hover { background: #344054; border-color: #344054; color: #ffffff; }

  .ap-body {
    flex: 1;
    overflow-y: auto;
    padding: 14px;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .ap-body::-webkit-scrollbar { width: 8px; }
  .ap-body::-webkit-scrollbar-thumb { background: #cfd8d3; border-radius: 999px; border: 2px solid transparent; background-clip: padding-box; }
  .ap-body::-webkit-scrollbar-track { background: transparent; }

  .ap-card {
    background: #ffffff;
    border: 1px solid #e3ebe7;
    border-radius: 16px;
    padding: 14px;
    box-shadow: 0 2px 10px rgba(16, 24, 40, 0.04);
  }
  .ap-card strong { font-weight: 600; }
  .ap-skeleton { text-align: center; color: #667085; font-size: 12px; padding: 20px 14px; }

  /* Job card */
  .ap-job {
    padding: 15px;
    border-radius: 16px;
    background: #ffffff;
    border: 1px solid #e3ebe7;
    box-shadow: 0 6px 20px rgba(16, 24, 40, 0.06);
  }
  .ap-job-top { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 11px; }
  .ap-job-co { display: flex; align-items: center; gap: 10px; min-width: 0; }
  .ap-co-avatar {
    width: 42px;
    height: 42px;
    border-radius: 11px;
    display: grid;
    place-items: center;
    color: #ffffff;
    font-size: 17px;
    font-weight: 700;
    flex-shrink: 0;
    box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.25), 0 2px 6px rgba(16, 24, 40, 0.14);
  }
  .ap-co-text { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
  .ap-co-name {
    font-size: 13.5px;
    font-weight: 650;
    letter-spacing: -0.01em;
    color: #101828;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .ap-co-sub {
    font-size: 11.5px;
    font-weight: 500;
    color: #667085;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .ap-ring {
    --ring: #00c47a;
    width: 46px;
    height: 46px;
    border-radius: 50%;
    flex-shrink: 0;
    display: grid;
    place-items: center;
    position: relative;
    background: conic-gradient(var(--ring) calc(var(--pct, 0) * 1%), #e6f1ec 0);
  }
  .ap-ring.weak { --ring: #f79009; }
  .ap-ring.medium { --ring: #2563eb; }
  .ap-ring::before {
    content: "";
    position: absolute;
    inset: 4px;
    border-radius: 50%;
    background: #ffffff;
  }
  .ap-ring-label {
    position: relative;
    font-size: 12px;
    font-weight: 700;
    letter-spacing: -0.02em;
    color: #101828;
    font-variant-numeric: tabular-nums;
  }
  .ap-app-pill {
    display: inline-flex;
    align-items: center;
    height: 22px;
    padding: 0 9px;
    border-radius: 999px;
    font-size: 10.5px;
    font-weight: 650;
    text-transform: capitalize;
    background: #eff4ff;
    color: #1d4ed8;
    white-space: nowrap;
  }
  .ap-app-pill.applied, .ap-app-pill.offer { background: #e9fbf3; color: #067647; }
  .ap-app-pill.interview { background: #fffaeb; color: #b54708; }
  .ap-app-pill.rejected { background: #fef3f2; color: #b42318; }
  .ap-app-pill.withdrawn { background: #f2f4f7; color: #475467; }
  .ap-job-title {
    margin: 0 0 7px;
    font-size: 18px;
    line-height: 1.28;
    font-weight: 700;
    letter-spacing: -0.025em;
    color: #101828;
  }
  .ap-job-meta {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 12px;
    font-size: 12px;
    color: #667085;
    font-weight: 500;
  }
  .ap-meta-item { display: inline-flex; align-items: center; gap: 5px; min-width: 0; text-transform: capitalize; }
  .ap-meta-item svg { width: 13px; height: 13px; color: #98a2b3; flex-shrink: 0; }
  .ap-job-foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    margin-top: 13px;
    padding-top: 11px;
    border-top: 1px solid #eef2f0;
  }
  .ap-job-status-label { font-size: 12px; font-weight: 600; color: #344054; }

  .ap-label {
    font-size: 11px;
    font-weight: 650;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: #667085;
  }
  .ap-sec-title {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    font-size: 13px;
    font-weight: 650;
    letter-spacing: -0.01em;
    color: #101828;
  }
  .ap-sec-icon {
    width: 26px;
    height: 26px;
    border-radius: 8px;
    background: #e9fbf3;
    color: #067647;
    display: grid;
    place-items: center;
    flex-shrink: 0;
  }
  .ap-sec-icon svg { width: 14px; height: 14px; }
  .ap-resume { display: flex; flex-direction: column; gap: 10px; }
  .ap-resume-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
  .ap-resume-tools { display: flex; align-items: center; gap: 6px; }
  .ap-resume > div:not([class]) { display: flex; flex-direction: column; gap: 2px; }
  .ap-resume > div:not([class]) > strong { font-size: 12px; font-weight: 600; color: #101828; margin-top: 4px; }
  .ap-hint { margin: 0; font-size: 12px; color: #667085; line-height: 1.5; }
  .ap-select-wrap { position: relative; }
  .ap-select-wrap::after {
    content: "";
    position: absolute;
    right: 12px;
    top: 50%;
    width: 6px;
    height: 6px;
    border-right: 1.6px solid #667085;
    border-bottom: 1.6px solid #667085;
    transform: translateY(-70%) rotate(45deg);
    pointer-events: none;
  }
  .ap-select {
    width: 100%;
    appearance: none;
    -webkit-appearance: none;
    height: 38px;
    padding: 0 34px 0 11px;
    border: 1px solid #d6e0da;
    border-radius: 10px;
    background: #ffffff;
    color: #101828;
    font-size: 12.5px;
    font-weight: 550;
    line-height: 1.4;
    cursor: pointer;
    outline: none;
    transition: border-color 0.12s, box-shadow 0.12s;
  }
  .ap-select:hover:not(:disabled) { border-color: #b6c6bd; }
  .ap-select:focus { border-color: #00c47a; box-shadow: 0 0 0 3px rgba(0, 196, 122, 0.18); }
  .ap-select:disabled { opacity: 0.55; cursor: default; }
  .ap-select-sm { width: 140px; flex-shrink: 0; }
  .ap-select-sm .ap-select { height: 32px; padding: 0 28px 0 10px; font-size: 12px; border-radius: 9px; }
  .ap-select-sm::after { right: 10px; }

  .ap-band {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    flex-shrink: 0;
    height: 22px;
    padding: 0 7px;
    border-radius: 6px;
    font-size: 11px;
    font-weight: 650;
    letter-spacing: -0.005em;
    background: #eff4ff;
    color: #1d4ed8;
    text-transform: capitalize;
    white-space: nowrap;
  }
  .ap-band-dot { width: 5px; height: 5px; border-radius: 50%; background: currentColor; }
  .ap-band.weak { background: #fffaeb; color: #b54708; }
  .ap-band.medium { background: #eff4ff; color: #1d4ed8; }
  .ap-band.strong { background: #e9fbf3; color: #067647; }
  .ap-ghost-btn {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    height: 26px;
    padding: 0 7px;
    border: 0;
    border-radius: 6px;
    background: transparent;
    color: #0b8a5f;
    font: 650 11.5px/1 "Inter", ui-sans-serif, system-ui, sans-serif;
    cursor: pointer;
    transition: background 0.12s;
  }
  .ap-ghost-btn:hover:not(:disabled) { background: #e9fbf3; }
  .ap-ghost-btn:disabled { opacity: 0.5; cursor: default; }
  .ap-ghost-btn svg { width: 12px; height: 12px; }

  .ap-meter { height: 5px; border-radius: 999px; background: #e9f0ec; overflow: hidden; }
  .ap-meter span { display: block; height: 100%; border-radius: 999px; background: #2563eb; }
  .ap-meter span.strong { background: #00c47a; }
  .ap-meter span.medium { background: #2563eb; }
  .ap-meter span.weak { background: #f79009; }

  /* Alerts */
  .ap-alert {
    display: flex;
    align-items: flex-start;
    gap: 9px;
    padding: 10px 12px;
    border: 1px solid transparent;
    border-radius: 12px;
    font-size: 12.5px;
    line-height: 1.5;
  }
  .ap-alert > svg { width: 15px; height: 15px; flex-shrink: 0; margin-top: 2px; }
  .ap-alert strong { display: block; margin-bottom: 1px; font-size: 12.5px; font-weight: 600; }
  .ap-alert p { margin: 0; }
  .ap-alert code { font-size: 11px; padding: 1px 5px; border-radius: 5px; background: rgba(16, 24, 40, 0.07); }
  .ap-alert-detail { margin-top: 4px !important; font-size: 11.5px; opacity: 0.9; overflow-wrap: anywhere; }
  .ap-alert-error { background: #fef3f2; border-color: #fecdca; color: #912018; }
  .ap-alert-success { background: #e9fbf3; border-color: #a8edd0; color: #05603a; }
  .ap-alert-warn { background: #fffaeb; border-color: #fedf89; color: #93370d; }
  .ap-alert-info { background: #eff4ff; border-color: #c7d7fe; color: #1e40af; }

  /* Empty states and CTA */
  .ap-empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 5px;
    padding: 28px 20px;
    text-align: center;
    background: #ffffff;
    border: 1px dashed #c9d8d1;
    border-radius: 16px;
  }
  .ap-empty-icon {
    width: 40px;
    height: 40px;
    margin-bottom: 3px;
    border-radius: 11px;
    background: #e9fbf3;
    color: #067647;
    display: grid;
    place-items: center;
  }
  .ap-empty-icon svg { width: 18px; height: 18px; }
  .ap-empty strong { font-size: 13.5px; font-weight: 650; }
  .ap-empty p { margin: 0; font-size: 12px; color: #667085; line-height: 1.5; }

  .ap-cta { display: flex; flex-direction: column; gap: 12px; }
  .ap-cta-top { display: flex; align-items: center; gap: 10px; }
  .ap-cta-icon {
    width: 38px;
    height: 38px;
    border-radius: 10px;
    background: #e9fbf3;
    color: #067647;
    display: grid;
    place-items: center;
    flex-shrink: 0;
  }
  .ap-cta-icon svg { width: 17px; height: 17px; }
  .ap-cta-copy { flex: 1; min-width: 0; }
  .ap-cta-copy strong { display: block; font-size: 13.5px; font-weight: 650; }
  .ap-cta-copy p { margin: 2px 0 0; font-size: 12px; color: #667085; }
  .ap-cta-btn { width: 100%; }

  /* Buttons */
  .ap-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 7px;
    height: 40px;
    padding: 0 14px;
    border: 1px solid transparent;
    border-radius: 11px;
    font: 650 13px/1 "Inter", ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    letter-spacing: -0.005em;
    cursor: pointer;
    white-space: nowrap;
    transition: background 0.14s, border-color 0.14s, box-shadow 0.14s, opacity 0.14s, transform 0.14s;
  }
  .ap-btn svg { width: 15px; height: 15px; flex-shrink: 0; }
  .ap-btn:disabled { opacity: 0.55; cursor: default; }
  .ap-btn-lg { height: 46px; font-size: 14.5px; border-radius: 13px; }
  .ap-btn-primary {
    background: linear-gradient(180deg, #19e39c 0%, #00d68f 100%);
    border-color: #00cf8a;
    color: #04241a;
    box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.4), 0 6px 16px rgba(0, 190, 124, 0.28);
  }
  .ap-btn-primary:hover:not(:disabled) {
    background: linear-gradient(180deg, #10d894 0%, #00c682 100%);
    border-color: #00bd7c;
    transform: translateY(-1px);
    box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.36), 0 8px 20px rgba(0, 190, 124, 0.34);
  }
  .ap-btn-primary:active:not(:disabled) { transform: translateY(0); }
  .ap-btn-primary svg { color: #04241a; }
  .ap-btn-secondary {
    background: #eef4f1;
    border-color: #deeae4;
    color: #103a2c;
    box-shadow: none;
  }
  .ap-btn-secondary:hover:not(:disabled) { background: #e4efea; border-color: #cfe0d8; }
  .ap-btn-secondary svg { color: #0b8a5f; }
  .ap-btn-icon {
    width: 40px;
    padding: 0;
    flex-shrink: 0;
    background: #ffffff;
    border-color: #d6e0da;
    color: #475467;
  }
  .ap-btn-icon:hover:not(:disabled) { background: #f6f8f7; color: #101828; }
  .ap-grow { flex: 1; }
  .ap-actions { display: flex; flex-direction: column; gap: 9px; }
  .ap-action-main, .ap-action-second { width: 100%; }
  .ap-spinner {
    display: inline-block;
    width: 14px;
    height: 14px;
    border: 2px solid currentColor;
    border-right-color: transparent;
    border-radius: 50%;
    animation: apSpin 0.7s linear infinite;
  }

  /* Tailoring history */
  .ap-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
  .ap-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 8px 9px;
    border: 1px solid #e3ebe7;
    border-radius: 10px;
    background: #fcfdfd;
  }
  .ap-row .ap-hint { min-width: 0; overflow-wrap: anywhere; color: #344054; font-weight: 500; }
  .ap-row .ap-btn { height: 28px; padding: 0 9px; font-size: 12px; border-radius: 7px; flex-shrink: 0; }

  /* Tabs */
  .ap-tabs {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 2px;
    padding: 3px;
    background: #e7eeea;
    border-radius: 11px;
  }
  .ap-tab {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    height: 32px;
    border: none;
    border-radius: 9px;
    background: transparent;
    color: #475467;
    font: 650 12.5px/1 "Inter", ui-sans-serif, system-ui, sans-serif;
    cursor: pointer;
    transition: background 0.12s, color 0.12s, box-shadow 0.12s;
  }
  .ap-tab:hover { color: #101828; }
  .ap-tab.active {
    background: #ffffff;
    color: #101828;
    box-shadow: 0 1px 3px rgba(16, 24, 40, 0.12);
  }
  .ap-tab-count {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 20px;
    height: 18px;
    padding: 0 6px;
    border-radius: 999px;
    background: #dbe5e0;
    color: #475467;
    font-size: 10.5px;
    font-weight: 650;
    font-variant-numeric: tabular-nums;
  }
  .ap-tab.active .ap-tab-count { background: #e9fbf3; color: #067647; }
  .ap-tab-count.info { background: #fef0c7; color: #93370d; }

  /* Answer lists */
  .ap-list-card { display: flex; flex-direction: column; gap: 10px; }
  .ap-summary-row { display: flex; flex-wrap: wrap; gap: 5px; }
  .ap-sum-pill {
    display: inline-flex;
    align-items: center;
    height: 22px;
    padding: 0 8px;
    border-radius: 6px;
    font-size: 11px;
    font-weight: 650;
  }
  .ap-sum-pill.ok { background: #e9fbf3; color: #067647; }
  .ap-sum-pill.warn { background: #fffaeb; color: #b54708; }

  .ap-field-list, .ap-needs-list {
    display: flex;
    flex-direction: column;
    border: 1px solid #e3ebe7;
    border-radius: 11px;
    background: #ffffff;
    overflow: hidden;
  }
  .ap-field-row, .ap-need-row {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 10px;
    padding: 9px 10px;
  }
  .ap-field-row + .ap-field-row, .ap-need-row + .ap-need-row { border-top: 1px solid #f0f2f5; }
  .ap-field-row.ap-field-review { background: #fffcf5; box-shadow: inset 2px 0 0 #f79009; }
  .ap-field-main { min-width: 0; display: flex; flex-direction: column; gap: 2px; }
  .ap-field-label {
    font-size: 11.5px;
    font-weight: 500;
    color: #667085;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .ap-field-value {
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
    font-size: 12.5px;
    font-weight: 550;
    color: #101828;
    line-height: 1.4;
    overflow-wrap: anywhere;
  }
  .ap-source {
    flex-shrink: 0;
    display: inline-flex;
    align-items: center;
    height: 20px;
    padding: 0 6px;
    border-radius: 5px;
    font-size: 10px;
    font-weight: 650;
    letter-spacing: 0.03em;
    text-transform: uppercase;
    white-space: nowrap;
  }
  .ap-source.rules { background: #e9fbf3; color: #067647; }
  .ap-source.template { background: #f2f4f7; color: #475467; }
  .ap-source.ai { background: #fffaeb; color: #b54708; }
  .ap-field-review .ap-source { background: #fef0c7; color: #93370d; }

  .ap-need-label { font-size: 12.5px; line-height: 1.45; color: #101828; font-weight: 500; }
  .ap-need-tags { display: flex; align-items: center; gap: 4px; flex-shrink: 0; flex-wrap: wrap; justify-content: flex-end; }
  .ap-kind, .ap-req, .ap-opt {
    display: inline-flex;
    align-items: center;
    height: 20px;
    padding: 0 6px;
    border-radius: 5px;
    font-size: 10px;
    font-weight: 650;
    letter-spacing: 0.03em;
    text-transform: uppercase;
    white-space: nowrap;
  }
  .ap-kind { background: #f2f4f7; color: #475467; }
  .ap-req { background: #fef3f2; color: #b42318; }
  .ap-opt { background: #f2f4f7; color: #667085; }
  .ap-link {
    align-self: flex-start;
    padding: 2px 0;
    border: none;
    background: none;
    color: #0b8a5f;
    font: 650 12px/1.3 "Inter", ui-sans-serif, system-ui, sans-serif;
    cursor: pointer;
  }
  .ap-link:hover { color: #067647; text-decoration: underline; }

  .ap-warnings {
    display: flex;
    gap: 8px;
    padding: 10px 12px;
    border-radius: 12px;
    background: #fffaeb;
    border: 1px solid #fedf89;
    color: #93370d;
    font-size: 12px;
    line-height: 1.5;
  }
  .ap-warnings > svg { width: 15px; height: 15px; flex-shrink: 0; margin-top: 1px; }
  .ap-warnings ul { margin: 0; padding-left: 16px; }
  .ap-warnings li + li { margin-top: 2px; }

  .ap-foot {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 12px 14px;
    background: #ffffff;
    border-top: 1px solid #e6ece9;
    box-shadow: 0 -4px 16px -12px rgba(16, 24, 40, 0.12);
    flex-shrink: 0;
  }
  .ap-actions-row { display: flex; gap: 8px; }
  .ap-foot-hint { margin: 0; text-align: center; font-size: 11px; color: #667085; }

  @keyframes apSpin { to { transform: rotate(360deg); } }
  @keyframes apPanelIn {
    from { transform: translateX(18px); opacity: 0.7; }
    to { transform: translateX(0); opacity: 1; }
  }
`;
