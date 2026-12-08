/* dialog.js — arcade replacement for window.confirm(). */
(() => {
  function arcadeConfirm(opts) {
    const o = typeof opts === 'string' ? { message: opts } : (opts || {});
    return new Promise(resolve => {
      const previous = document.activeElement;
      const root = document.createElement('div');
      root.className = 'arcade-dialog arcade-dialog--' + (o.tone || 'info');
      root.setAttribute('role', 'alertdialog');
      root.setAttribute('aria-modal', 'true');
      root.setAttribute('aria-labelledby', 'arcadeDialogTitle');
      root.setAttribute('aria-describedby', 'arcadeDialogMsg');

      const panel = document.createElement('div');
      panel.className = 'arcade-dialog__panel';

      const title = document.createElement('p');
      title.className = 'arcade-dialog__title';
      title.id = 'arcadeDialogTitle';
      title.textContent = o.title || 'ARE YOU SURE?';

      const msg = document.createElement('p');
      msg.className = 'arcade-dialog__msg';
      msg.id = 'arcadeDialogMsg';
      msg.textContent = o.message || '';

      const actions = document.createElement('div');
      actions.className = 'arcade-dialog__actions';

      const cancel = document.createElement('button');
      cancel.type = 'button';
      cancel.className = 'arcade-btn arcade-btn--cancel';
      cancel.textContent = o.cancelLabel || 'CANCEL';

      const ok = document.createElement('button');
      ok.type = 'button';
      ok.className = 'arcade-btn arcade-btn--ok';
      ok.textContent = o.okLabel || 'OK';

      actions.append(cancel, ok);
      panel.append(title, msg, actions);
      root.append(panel);
      document.body.append(root);

      const close = result => {
        document.removeEventListener('keydown', onKey, true);
        root.remove();
        if (previous && typeof previous.focus === 'function') previous.focus();
        resolve(result);
      };

      const onKey = e => {
        if (e.key === 'Escape') { e.preventDefault(); close(false); }
        else if (e.key === 'Tab') {
          e.preventDefault();
          (document.activeElement === cancel ? ok : cancel).focus();
        }
      };

      cancel.onclick = () => close(false);
      ok.onclick = () => close(true);
      root.addEventListener('mousedown', e => { if (e.target === root) close(false); });
      document.addEventListener('keydown', onKey, true);
      (o.tone === 'info' ? ok : cancel).focus();
    });
  }
  window.arcadeConfirm = arcadeConfirm;
})();
