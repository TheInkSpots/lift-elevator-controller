import React, { useMemo, useRef } from 'react';
import { AlertTriangle, Cpu, Play, RotateCcw, Code } from 'lucide-react';
import { compilePolicyToCode, createStarterEngineerCode } from '../engine/policyCompiler';
import { ControllerTelemetry, LevelSpec, PolicyConfig } from '../types/game';

interface Mode2EditorProps {
  level: LevelSpec;
  code: string;
  policy: PolicyConfig;
  telemetry?: ControllerTelemetry;
  onChangeCode: (next: string) => void;
  onApplyAndRestart: () => void;
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** Lightweight deterministic JS syntax highlighter for our CAD terminal editor */
function highlightJS(source: string): string {
  const tokenRegex =
    /(\/\/[^\n]*|\/\*[\s\S]*?\*\/|'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|`(?:\\.|[^`\\])*`|\b(?:export|function|const|let|var|if|else|for|while|return|new|true|false|null|undefined|of|in|typeof|break|continue|Math|Array|Set|Map)\b|\b\d+(?:\.\d+)?\b|\b(?:onHallCall|onCarIdle|onFloorArrival|onTick|queueStop|setQueue|moveTo|setBypass|assignCall|canServe)\b)/g;

  let result = '';
  let lastIdx = 0;
  let match: RegExpExecArray | null;

  while ((match = tokenRegex.exec(source)) !== null) {
    result += escapeHtml(source.slice(lastIdx, match.index));
    const tok = match[0];
    const escaped = escapeHtml(tok);

    if (tok.startsWith('//') || tok.startsWith('/*')) {
      result += `<span class="tok-com">${escaped}</span>`;
    } else if (tok.startsWith("'") || tok.startsWith('"') || tok.startsWith('`')) {
      result += `<span class="tok-str">${escaped}</span>`;
    } else if (/^\d/.test(tok)) {
      result += `<span class="tok-num">${escaped}</span>`;
    } else if (
      /^(onHallCall|onCarIdle|onFloorArrival|onTick|queueStop|setQueue|moveTo|setBypass|assignCall|canServe)$/.test(
        tok
      )
    ) {
      result += `<span class="tok-fn">${escaped}</span>`;
    } else {
      result += `<span class="tok-kw">${escaped}</span>`;
    }

    lastIdx = tokenRegex.lastIndex;
  }

  result += escapeHtml(source.slice(lastIdx));
  return result + '\n';
}

export const Mode2Editor: React.FC<Mode2EditorProps> = ({
  level,
  code,
  policy,
  telemetry,
  onChangeCode,
  onApplyAndRestart,
}) => {
  const scrollRef = useRef<HTMLDivElement>(null);
  const gutterRef = useRef<HTMLDivElement>(null);

  const lines = useMemo(() => code.split('\n'), [code]);
  const highlightedHtml = useMemo(() => highlightJS(code), [code]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      onApplyAndRestart();
      return;
    }
    if (e.key === 'Tab') {
      e.preventDefault();
      const ta = e.currentTarget;
      const start = ta.selectionStart;
      const end = ta.selectionEnd;
      const next = code.slice(0, start) + '  ' + code.slice(end);
      onChangeCode(next);
      requestAnimationFrame(() => {
        ta.selectionStart = ta.selectionEnd = start + 2;
      });
    }
  };

  const syncScroll = () => {
    if (scrollRef.current && gutterRef.current) {
      gutterRef.current.scrollTop = scrollRef.current.scrollTop;
    }
  };

  const activeHookLine = useMemo(() => {
    if (!telemetry?.lastHook) return -1;
    return lines.findIndex((l) => l.includes(`function ${telemetry.lastHook}`));
  }, [lines, telemetry?.lastHook]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', padding: 10, gap: 8, minHeight: 0 }}>
      {/* Engineer Telemetry & Action Toolbar */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 6,
          padding: '6px 8px',
          background: 'var(--bg-inset)',
          border: '1px solid var(--border-mid)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, fontSize: 10 }}>
          <span style={{ display: 'flex', alignItems: 'center', gap: 5, color: 'var(--amber)', fontWeight: 700 }}>
            <Cpu size={12} /> SANDBOX WORKER
          </span>
          <span>
            <span style={{ color: 'var(--text-muted)' }}>PC HOOK: </span>
            <strong style={{ color: 'var(--cyan)' }}>{telemetry?.lastHook ?? 'IDLE'}</strong>
          </span>
          <span>
            <span style={{ color: 'var(--text-muted)' }}>EXEC: </span>
            <strong style={{ color: 'var(--green)' }}>{telemetry?.lastExecUs ?? 0}µs</strong>
          </span>
          <span>
            <span style={{ color: 'var(--text-muted)' }}>CALLS: </span>
            <span>{telemetry?.totalCalls ?? 0}</span>
          </span>
          <span>
            <span style={{ color: 'var(--text-muted)' }}>DCS: </span>
            <strong style={{ color: level.dcsEnabled ? 'var(--green)' : 'var(--text-dim)' }}>
              {level.dcsEnabled ? 'ENABLED' : 'OFF'}
            </strong>
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <button
            className="btn"
            style={{ fontSize: 10, padding: '3px 7px' }}
            onClick={() => onChangeCode(compilePolicyToCode(policy, level))}
            title="Import compiled code from Mode 1 Switchboard"
          >
            <Code size={11} /> IMPORT MODE 1
          </button>
          <button
            className="btn"
            style={{ fontSize: 10, padding: '3px 7px' }}
            onClick={() => onChangeCode(createStarterEngineerCode(level))}
            title="Reset to default Mode 2 starter code"
          >
            <RotateCcw size={11} /> STARTER
          </button>
          <button
            className="btn btn-amber"
            style={{ fontSize: 10, padding: '3px 9px' }}
            onClick={onApplyAndRestart}
            title="Compile & Restart Simulation (Ctrl+Enter)"
          >
            <Play size={11} /> COMPILE & LOAD (CTRL+ENTER)
          </button>
        </div>
      </div>

      {/* Inline Watchdog / Syntax / Runtime Fault Callout */}
      {(telemetry?.error || telemetry?.watchdogFault) && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            padding: '7px 10px',
            background: 'rgba(255, 71, 87, 0.16)',
            border: '1px solid var(--red)',
            color: '#ff9aa3',
            fontSize: 11,
          }}
        >
          <AlertTriangle size={14} color="var(--red)" style={{ flexShrink: 0 }} />
          <div>
            <strong style={{ color: 'var(--red)' }}>
              {telemetry.watchdogFault ? 'CONTROLLER WATCHDOG FAULT: ' : 'CONTROLLER FAULT: '}
            </strong>
            {telemetry.error}
            {telemetry.errorLine ? ` (Line ${telemetry.errorLine})` : ''}
          </div>
        </div>
      )}

      {/* Main Code Editor with Line Numbers, Program Counter Indicator & Syntax Highlighting */}
      <div className="code-editor-wrap">
        <div ref={gutterRef} className="code-gutter">
          {lines.map((_, i) => {
            const lineNum = i + 1;
            const isErr = telemetry?.errorLine === lineNum;
            const isPc = activeHookLine === i && !isErr;
            return (
              <div
                key={lineNum}
                style={{
                  paddingRight: 4,
                  color: isErr ? '#fff' : isPc ? 'var(--amber)' : undefined,
                  background: isErr
                    ? 'var(--red)'
                    : isPc
                      ? 'rgba(255, 176, 0, 0.18)'
                      : 'transparent',
                  fontWeight: isErr || isPc ? 700 : 400,
                }}
              >
                {isPc ? '▶' : ''}
                {lineNum}
              </div>
            );
          })}
        </div>

        <div ref={scrollRef} className="code-scroll-area" onScroll={syncScroll}>
          <pre
            className="code-highlight-layer"
            aria-hidden="true"
            dangerouslySetInnerHTML={{ __html: highlightedHtml }}
          />
          <textarea
            className="code-textarea"
            value={code}
            onChange={(e) => onChangeCode(e.target.value)}
            onKeyDown={handleKeyDown}
            spellCheck={false}
            autoCapitalize="off"
            autoComplete="off"
            autoCorrect="off"
            style={{ height: `${Math.max(lines.length * 18 + 60, 420)}px` }}
          />
        </div>
      </div>

      {/* Quick API Cheatsheet Footer */}
      <div style={{ fontSize: 10, color: 'var(--text-dim)', display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
        <span>
          <strong style={{ color: 'var(--cyan)' }}>car:</strong> .queueStop(f, urgent?) · .setQueue(arr) · .moveTo(f) · .setBypass(bool) · .assignCall(f, dst?) · .canServe(f)
        </span>
        <span>
          <strong style={{ color: 'var(--amber)' }}>building:</strong> .cars · .calls · .elapsedSec · .dcsEnabled · .state
        </span>
      </div>
    </div>
  );
};
