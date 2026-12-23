/**
 * DevVault Pro v2.0.0 — Sandboxed Browser Code Runner
 * Replaces unsafe raw eval() from v1.0.1 with an isolated opaque-origin iframe
 * (no allow-same-origin) + nonce-authenticated postMessage + hard timeout guard.
 */

import { RUNNER_TIMEOUT_MS } from '../config/constants';
import type { RunnerOutputEntry, SnippetLanguage } from '../types/snippet';
import { createUniqueId } from './formatters';

interface SandboxMessagePayload {
  channel: 'devvault-runner';
  runId: string;
  kind: 'log' | 'warn' | 'error' | 'result' | 'done';
  text?: string;
}

export interface RunSnippetResult {
  entries: RunnerOutputEntry[];
  previewHtml?: string;
}

function makeEntry(type: RunnerOutputEntry['type'], text: string): RunnerOutputEntry {
  return { id: createUniqueId('out'), type, text };
}

function buildHtmlPreviewDocument(code: string, language: SnippetLanguage): string {
  if (language === 'css' && !code.includes('<')) {
    return `<!doctype html>
<html lang="id">
<head>
  <meta charset="UTF-8" />
  <style>
    body { font-family: system-ui, sans-serif; padding: 16px; margin: 0; color: #0f172a; }
    ${code}
  </style>
</head>
<body>
  <div class="preview-box">
    <h3>Pratinjau CSS</h3>
    <p>Gaya CSS Anda diterapkan pada dokumen sandbox ini.</p>
    <button type="button">Contoh Tombol</button>
  </div>
</body>
</html>`;
  }
  return code;
}

function buildJsSandboxDocument(userCode: string, runId: string): string {
  const safeRunId = JSON.stringify(runId);
  const serializedCode = JSON.stringify(userCode);

  return `<!doctype html>
<html lang="id">
<head><meta charset="UTF-8" /></head>
<body>
<script>
(function () {
  var RUN_ID = ${safeRunId};
  var USER_CODE = ${serializedCode};
  var MAX_LOGS = 200;
  var logCount = 0;

  function send(kind, text) {
    if (kind !== 'done' && logCount >= MAX_LOGS) {
      if (logCount === MAX_LOGS) {
        logCount++;
        parent.postMessage({
          channel: 'devvault-runner',
          runId: RUN_ID,
          kind: 'warn',
          text: 'Output dibatasi maksimal 200 baris untuk mencegah freeze.'
        }, '*');
      }
      return;
    }
    if (kind !== 'done') logCount++;
    parent.postMessage({
      channel: 'devvault-runner',
      runId: RUN_ID,
      kind: kind,
      text: text
    }, '*');
  }

  function formatArg(val) {
    if (typeof val === 'string') return val;
    if (val === undefined) return 'undefined';
    if (val === null) return 'null';
    if (typeof val === 'function') return val.toString();
    if (val instanceof Error) return val.name + ': ' + val.message;
    try {
      return JSON.stringify(val, null, 2);
    } catch (_) {
      return String(val);
    }
  }

  console.log = function () {
    var parts = [];
    for (var i = 0; i < arguments.length; i++) parts.push(formatArg(arguments[i]));
    send('log', parts.join(' '));
  };
  console.info = console.log;
  console.warn = function () {
    var parts = [];
    for (var i = 0; i < arguments.length; i++) parts.push(formatArg(arguments[i]));
    send('warn', parts.join(' '));
  };
  console.error = function () {
    var parts = [];
    for (var i = 0; i < arguments.length; i++) parts.push(formatArg(arguments[i]));
    send('error', parts.join(' '));
  };

  window.onerror = function (msg) {
    send('error', 'Runtime error: ' + String(msg));
  };

  try {
    var runner = new Function(USER_CODE);
    var returnVal = runner();
    if (returnVal && typeof returnVal.then === 'function') {
      returnVal
        .then(function (resolved) {
          if (resolved !== undefined) send('result', 'Nilai kembali: ' + formatArg(resolved));
          send('done');
        })
        .catch(function (err) {
          send('error', 'Promise ditolak: ' + formatArg(err));
          send('done');
        });
      return;
    }
    if (returnVal !== undefined) {
      send('result', 'Nilai kembali: ' + formatArg(returnVal));
    }
    send('done');
  } catch (err) {
    send('error', formatArg(err));
    send('done');
  }
})();
</script>
</body>
</html>`;
}

export function runSnippetInSandbox(
  code: string,
  language: SnippetLanguage,
  timeoutMs = RUNNER_TIMEOUT_MS
): Promise<RunSnippetResult> {
  if (language === 'python') {
    return Promise.resolve({
      entries: [
        makeEntry('info', 'Python tidak dapat dieksekusi langsung di browser.'),
        makeEntry('info', 'Gunakan interpreter lokal atau server terpisah. Snippet tersimpan sebagai referensi di Google Sheets.'),
      ],
    });
  }

  if (language === 'cpp') {
    return Promise.resolve({
      entries: [
        makeEntry('info', 'C++ / MQL5 membutuhkan kompilasi dan tidak berjalan langsung di browser.'),
        makeEntry('info', 'Gunakan compiler lokal (GCC/Clang/MetaEditor). Snippet tersimpan sebagai referensi di Google Sheets.'),
      ],
    });
  }

  if (language === 'html' || language === 'css' || (language === 'javascript' && /^\s*</.test(code))) {
    const previewHtml = buildHtmlPreviewDocument(code, language);
    return Promise.resolve({
      entries: [makeEntry('success', 'Dokumen HTML/CSS dirender dalam iframe sandbox terisolasi.')],
      previewHtml,
    });
  }

  // Isolated opaque-origin JavaScript execution
  return new Promise<RunSnippetResult>((resolve) => {
    const runId = createUniqueId('run');
    const entries: RunnerOutputEntry[] = [];
    let settled = false;

    const iframe = document.createElement('iframe');
    iframe.setAttribute('sandbox', 'allow-scripts');
    iframe.setAttribute('aria-hidden', 'true');
    iframe.style.display = 'none';

    const cleanup = () => {
      window.removeEventListener('message', onMessage);
      window.clearTimeout(timerId);
      if (iframe.parentNode) {
        iframe.parentNode.removeChild(iframe);
      }
    };

    const finish = (extra?: RunnerOutputEntry) => {
      if (settled) return;
      settled = true;
      if (extra) entries.push(extra);
      if (entries.length === 0) {
        entries.push(
          makeEntry('success', 'Kode selesai dijalankan tanpa output (tidak ada console.log atau nilai kembali).')
        );
      }
      cleanup();
      resolve({ entries });
    };

    const onMessage = (event: MessageEvent) => {
      if (event.source !== iframe.contentWindow) return;
      const data = event.data as Partial<SandboxMessagePayload> | null;
      if (!data || data.channel !== 'devvault-runner' || data.runId !== runId) return;

      if (data.kind === 'done') {
        finish();
        return;
      }

      const text = typeof data.text === 'string' ? data.text : '';
      if (data.kind === 'error') entries.push(makeEntry('error', text));
      else if (data.kind === 'warn') entries.push(makeEntry('warning', text));
      else if (data.kind === 'result') entries.push(makeEntry('success', text));
      else entries.push(makeEntry('info', text));
    };

    const timerId = window.setTimeout(() => {
      finish(
        makeEntry(
          'warning',
          `Eksekusi dihentikan otomatis setelah ${timeoutMs / 1000} detik (batas keamanan anti-loop tak terbatas).`
        )
      );
    }, timeoutMs);

    window.addEventListener('message', onMessage);
    iframe.srcdoc = buildJsSandboxDocument(code, runId);
    document.body.appendChild(iframe);
  });
}
