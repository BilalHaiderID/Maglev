package com.maglev.engine.browser

/** Runs only in the isolated top frame. No values, titles or DOM nodes cross the channel. */
internal object PreviewProbe {
    const val SCRIPT = """
        (() => {
          if (window !== window.top || location.protocol !== 'https:') return;
          const bridge = MaglevPreview;
          let ticket = '', changed = false;
          const stop = () => { watch.disconnect(); ticket = ''; };
          const drop = () => {
            if (ticket) bridge.postMessage('drop:' + ticket);
            stop();
          };
          const watch = new MutationObserver(drop);
          const input = () => { changed = true; drop(); };
          document.addEventListener('input', input, true);
          document.addEventListener('submit', input, true);
          document.addEventListener('focusin', e => {
            if (e.target?.matches?.('input,textarea,select,[contenteditable],[role=textbox]')) input();
          }, true);
          window.addEventListener('pagehide', input, true);
          const safe = () => {
            if (changed || !document.body || document.readyState !== 'complete') return false;
            if (localStorage.length || sessionStorage.length) return false;
            if (/account|checkout|payment|pass(word|code)|sign[ -]?(in|out)|log[ -]?(in|out)|inbox|banking|wallet|verification|private/i.test(document.title)) return false;
            const elements = document.getElementsByTagName('*');
            if (elements.length > 4096) return false;
            for (const el of elements) if (el.shadowRoot || el.localName.includes('-')) return false;
            return !document.querySelector('input,textarea,select,form,[contenteditable],[role=textbox],iframe,frame,object,embed,canvas,video,dialog,[autocomplete],[aria-modal=true]');
          };
          bridge.onmessage = event => {
            const [op, id, ...parts] = event.data.split(':');
            if (op === 'stop') { if (ticket === id) stop(); return; }
            if (op === 'check') { stop(); ticket = id; }
            if (!ticket || id !== ticket) return;
            try {
              if (location.href !== parts.join(':') || !safe()) return drop();
              if (op === 'check') {
                watch.observe(document, { attributes: true, childList: true, subtree: true, characterData: true });
                bridge.postMessage('allow:' + id);
              } else if (op === 'verify') bridge.postMessage('verified:' + id);
            } catch (_) { drop(); }
          };
          const ready = () => bridge.postMessage('ready');
          if (document.readyState === 'complete') ready();
          else window.addEventListener('load', ready, { once: true });
        })();
    """
}
