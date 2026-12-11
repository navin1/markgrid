import { type ActionType, launchWorkspace, makeAction } from '../shared/launch';
import { applyTheme, initialTheme, storedTheme } from '../shared/theme';
import { validateOpenUrl } from '../io/url-validate';
import './popup.css';

applyTheme(initialTheme());
void storedTheme().then((t) => t && applyTheme(t));

async function run(type: ActionType, url?: string) {
  try {
    await launchWorkspace(makeAction(type, url));
    window.close();
  } catch (e) {
    showError(`Could not open the workspace: ${(e as Error).message}`);
  }
}

function showError(msg: string) {
  const el = document.getElementById('url-error')!;
  el.textContent = msg;
  el.hidden = !msg;
}

document.addEventListener('DOMContentLoaded', () => {
  document.querySelectorAll<HTMLButtonElement>('button[data-action]').forEach((btn) => {
    btn.addEventListener('click', () => void run(btn.dataset.action as ActionType));
  });
  const form = document.getElementById('url-form') as HTMLFormElement;
  const input = document.getElementById('url-input') as HTMLInputElement;
  input.addEventListener('input', () => showError(''));
  form.addEventListener('submit', (ev) => {
    ev.preventDefault();
    const res = validateOpenUrl(input.value);
    if (!res.ok) {
      showError(res.error);
      input.focus();
      return;
    }
    void run('open-url', res.url.href);
  });
});
