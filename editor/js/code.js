// The Code tab: the map's src/Custom.cs. Monaco (the editor of VS Code) is loaded from a CDN the first time the tab opens; offline, a
// plain text box does the job. The code is compiled by HalfGripTools when the game starts: errors show in BepInEx/LogOutput.log.
const MONACO = 'https://cdn.jsdelivr.net/npm/monaco-editor@0.52.0/min/vs';

export class CodeTab {
  constructor(host, store) {
    this.host = host;
    this.store = store;
    this.editor = null;
    this.textarea = null;
    this.loading = null;
  }

  show() {
    if (this.editor || this.textarea) { this.load(); this.editor?.layout(); return; }
    if (!this.loading) this.loading = this.boot();
  }

  async boot() {
    this.host.textContent = 'Loading the code editor…';
    try {
      await loadScript(MONACO + '/loader.js');
      /* global require, monaco */
      require.config({ paths: { vs: MONACO } });
      await new Promise((res, rej) => require(['vs/editor/editor.main'], res, rej));
      this.host.textContent = '';
      this.editor = monaco.editor.create(this.host, {
        value: this.store.code, language: 'csharp', theme: 'vs-dark', automaticLayout: true,
        fontSize: 13, minimap: { enabled: false }, insertSpaces: false, tabSize: 4, scrollBeyondLastLine: false,
      });
      this.editor.onDidChangeModelContent(() => this.changed(this.editor.getValue()));
    } catch (e) {
      // Offline, or the CDN is blocked: a plain text box.
      this.host.textContent = '';
      this.textarea = document.createElement('textarea');
      this.textarea.className = 'code-fallback';
      this.textarea.spellcheck = false;
      this.textarea.value = this.store.code;
      this.textarea.addEventListener('input', () => this.changed(this.textarea.value));
      this.textarea.addEventListener('keydown', (ev) => {
        if (ev.key !== 'Tab') return;
        ev.preventDefault();
        const t = this.textarea, s = t.selectionStart;
        t.value = t.value.slice(0, s) + '\t' + t.value.slice(t.selectionEnd);
        t.selectionStart = t.selectionEnd = s + 1;
        this.changed(t.value);
      });
      this.host.append(this.textarea);
    }
  }

  changed(text) {
    this.store.code = text;
    this.store.dirty = true;
    this.store.scheduleSave();
  }

  // The store's code changed under us (undo, open, new): show it.
  load() {
    const v = this.store.code;
    if (this.editor && this.editor.getValue() !== v) this.editor.setValue(v);
    if (this.textarea && this.textarea.value !== v) this.textarea.value = v;
  }
}

function loadScript(src) {
  return new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = res;
    s.onerror = () => rej(new Error('could not load ' + src));
    document.head.append(s);
  });
}
