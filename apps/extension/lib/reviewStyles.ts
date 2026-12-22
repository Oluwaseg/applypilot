// Styles for the in-page review drawer shown before values are written to a form.
export const REVIEW_STYLES = `
  :host { all: initial; }
  * { box-sizing: border-box; }
  .overlay {
    position: fixed;
    inset: 0;
    display: flex;
    justify-content: flex-end;
    background: rgba(16, 24, 40, 0.44);
    backdrop-filter: blur(2px);
    font: 13px/1.5 "Inter", ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    color: #101828;
    letter-spacing: normal;
    text-align: left;
    animation: apFade 0.16s ease-out;
  }
  .drawer {
    width: min(480px, 100vw);
    height: 100%;
    display: flex;
    flex-direction: column;
    background: #f7f8fa;
    box-shadow: -16px 0 48px rgba(16, 24, 40, 0.18);
    animation: apSlide 0.22s cubic-bezier(0.2, 0.8, 0.2, 1);
  }
  .head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 14px 14px 14px 20px;
    background: #ffffff;
    border-bottom: 1px solid #e4e7ec;
    flex-shrink: 0;
  }
  .brand { display: flex; align-items: center; gap: 10px; min-width: 0; }
  .logo {
    width: 30px;
    height: 30px;
    border-radius: 8px;
    overflow: hidden;
    flex-shrink: 0;
    box-shadow: 0 0 0 1px rgba(16, 24, 40, 0.06);
  }
  .logo img { width: 100%; height: 100%; display: block; object-fit: cover; }
  .title { margin: 0; font-size: 15px; font-weight: 650; letter-spacing: -0.015em; line-height: 1.2; }
  .sub { margin: 3px 0 0; font-size: 11.5px; color: #667085; }
  .icon-btn {
    width: 32px;
    height: 32px;
    border: 1px solid transparent;
    border-radius: 7px;
    background: transparent;
    color: #667085;
    display: grid;
    place-items: center;
    cursor: pointer;
    flex-shrink: 0;
    transition: background 0.12s, color 0.12s;
  }
  .icon-btn:hover { background: #f2f4f7; color: #101828; }
  .icon-btn:disabled { opacity: 0.5; cursor: default; }
  .icon-btn svg { width: 16px; height: 16px; }
  .body {
    flex: 1;
    overflow-y: auto;
    padding: 16px 20px 22px;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .body::-webkit-scrollbar { width: 8px; }
  .body::-webkit-scrollbar-thumb { background: #d0d5dd; border-radius: 999px; border: 2px solid #f7f8fa; }
  .note {
    display: flex;
    gap: 8px;
    align-items: flex-start;
    font-size: 12.5px;
    line-height: 1.5;
    color: #1e40af;
    background: #eff4ff;
    border: 1px solid #c7d7fe;
    border-radius: 10px;
    padding: 10px 12px;
  }
  .note svg { width: 15px; height: 15px; color: #2563eb; flex-shrink: 0; margin-top: 1px; }
  .fields { display: flex; flex-direction: column; gap: 10px; }
  .field-card {
    display: flex;
    flex-direction: column;
    gap: 7px;
    padding: 12px;
    background: #ffffff;
    border: 1px solid #e4e7ec;
    border-radius: 10px;
    box-shadow: 0 1px 2px rgba(16, 24, 40, 0.03);
  }
  .field-card.ai {
    border-color: #f5d68a;
    background: #fffdf7;
    box-shadow: inset 2px 0 0 #f79009;
  }
  .field-card.has-error {
    border-color: #fda29b;
    box-shadow: 0 0 0 3px rgba(240, 68, 56, 0.1);
  }
  .field-error {
    display: none;
    font-size: 11.5px;
    color: #b42318;
  }
  .field-card.has-error .field-error { display: block; }
  .field-top {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 8px;
  }
  .field-label { font-size: 12.5px; font-weight: 600; line-height: 1.4; color: #101828; }
  .badges { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; justify-content: flex-end; }
  .badge {
    display: inline-flex;
    align-items: center;
    height: 20px;
    padding: 0 6px;
    font-size: 10px;
    font-weight: 650;
    text-transform: uppercase;
    letter-spacing: 0.03em;
    border-radius: 5px;
    white-space: nowrap;
  }
  .badge.rules { background: #eff4ff; color: #1d4ed8; }
  .badge.template { background: #f2f4f7; color: #475467; }
  .badge.ai { background: #fffaeb; color: #b54708; }
  .badge.review { background: #fef3f2; color: #b42318; }
  .control {
    width: 100%;
    height: 38px;
    padding: 0 11px;
    border: 1px solid #d0d5dd;
    border-radius: 8px;
    background: #ffffff;
    color: #101828;
    font: 13px/1.4 inherit;
    font-family: inherit;
    outline: none;
    transition: border-color 0.12s, box-shadow 0.12s;
  }
  textarea.control { height: auto; min-height: 86px; padding: 8px 11px; resize: vertical; }
  .control:hover { border-color: #b8c0cc; }
  .control:focus { border-color: #2563eb; box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.16); }
  .resume-card {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 11px 12px;
    background: #ffffff;
    border: 1px solid #e4e7ec;
    border-radius: 10px;
  }
  .resume-icon {
    width: 34px;
    height: 34px;
    border-radius: 8px;
    background: #eff4ff;
    color: #2563eb;
    display: grid;
    place-items: center;
    flex-shrink: 0;
  }
  .resume-icon svg { width: 17px; height: 17px; }
  .resume-info { min-width: 0; flex: 1; }
  .resume-name {
    font-size: 12.5px;
    font-weight: 600;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .resume-meta { font-size: 11.5px; color: #667085; margin-top: 1px; }
  .error {
    display: none;
    background: #fef3f2;
    border: 1px solid #fecdca;
    color: #912018;
    border-radius: 9px;
    padding: 10px 12px;
    font-size: 12.5px;
    line-height: 1.5;
  }
  .error.show { display: block; }
  .foot {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 12px 20px 16px;
    background: #ffffff;
    border-top: 1px solid #e4e7ec;
    flex-shrink: 0;
  }
  .actions { display: flex; gap: 8px; }
  .btn {
    flex: 1;
    height: 40px;
    border-radius: 8px;
    font: 600 13px/1 "Inter", ui-sans-serif, system-ui, sans-serif;
    letter-spacing: -0.005em;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    transition: background 0.12s, border-color 0.12s, box-shadow 0.12s, opacity 0.12s;
  }
  .btn:disabled { opacity: 0.5; cursor: default; }
  .btn-ghost {
    background: #ffffff;
    border: 1px solid #d0d5dd;
    color: #344054;
    box-shadow: 0 1px 2px rgba(16, 24, 40, 0.04);
  }
  .btn-ghost:hover:not(:disabled) { background: #f9fafb; }
  .btn-primary {
    background: #2563eb;
    border: 1px solid #2563eb;
    color: #ffffff;
    box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.14), 0 1px 2px rgba(16, 24, 40, 0.1);
  }
  .btn-primary:hover:not(:disabled) { background: #1d4ed8; border-color: #1d4ed8; }
  .foot-note { margin: 0; text-align: center; font-size: 11.5px; color: #667085; }
  @keyframes apFade { from { opacity: 0; } to { opacity: 1; } }
  @keyframes apSlide {
    from { transform: translateX(18px); opacity: 0.7; }
    to { transform: translateX(0); opacity: 1; }
  }
`;
