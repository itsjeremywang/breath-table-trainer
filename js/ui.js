// Small DOM helpers shared by the screens.

export const $ = (selector, root = document) => root.querySelector(selector);
export const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

let toastTimer = 0;

export function toast(message) {
  const el = $('#toast');
  el.textContent = message;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 3500);
}

/**
 * Modal with a title, a message and buttons. Resolves to the chosen button's value,
 * or null if dismissed. Message text is set as text, never as HTML.
 */
export function ask(title, message, buttons) {
  const dialog = $('#dialog');
  if (dialog.open) dialog.close();
  dialog.replaceChildren();
  const heading = document.createElement('h2');
  heading.textContent = title;
  const body = document.createElement('p');
  body.textContent = message;
  dialog.append(heading, body);
  return new Promise((resolve) => {
    const onClose = () => {
      // A late event from an earlier dialog must not answer this one.
      if (!dialog.open) settle(null);
    };
    const settle = (value) => {
      dialog.removeEventListener('close', onClose);
      resolve(value);
    };
    for (const { label, value, style = 'secondary' } of buttons) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = `btn ${style}`;
      button.textContent = label;
      button.addEventListener('click', () => {
        settle(value);
        dialog.close();
      });
      dialog.append(button);
    }
    dialog.addEventListener('close', onClose);
    dialog.showModal();
  });
}

export function closeDialog() {
  const dialog = $('#dialog');
  if (dialog.open) dialog.close();
}
