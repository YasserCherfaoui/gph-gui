import { useState } from "react";
import { Sparkles } from "lucide-react";
import { api } from "../api";
import type { ProofreadEdit, RagAnswer, VerifyResult } from "../types";

interface AiPanelProps {
  activePath: string | null;
  onApplyText: (find: string, replace: string) => void;
  onAppendMarkdown: (snippet: string) => void;
  onOpenNote: (path: string) => void;
}

export function AiPanel({
  activePath,
  onApplyText,
  onAppendMarkdown,
  onOpenNote,
}: AiPanelProps) {
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [edits, setEdits] = useState<ProofreadEdit[]>([]);
  const [verifyRes, setVerifyRes] = useState<VerifyResult | null>(null);
  const [askQuery, setAskQuery] = useState("");
  const [ragAnswer, setRagAnswer] = useState<RagAnswer | null>(null);
  const [digest, setDigest] = useState<string | null>(null);
  const [diagramPrompt, setDiagramPrompt] = useState("");

  async function run<T>(label: string, fn: () => Promise<T>, onOk: (val: T) => void) {
    setBusy(true);
    setStatus(`${label}…`);
    try {
      const val = await fn();
      onOk(val);
      setStatus(null);
    } catch (err) {
      setStatus(String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="ai-panel" style={{ borderTop: "1px solid var(--border)", paddingTop: 10, marginTop: 10 }}>
      <div className="panel-header" style={{ paddingLeft: 0 }}>
        <Sparkles size={13} />
        <span>AI Tools</span>
      </div>

      <div style={{ display: "flex", flexWrap: "wrap", gap: 4, marginBottom: 8 }}>
        <button
          disabled={busy || !activePath}
          onClick={() =>
            activePath &&
            run("Proofreading", () => api.aiProofreadNote(activePath), (res) => {
              setEdits(res.edits);
              if (res.edits.length === 0) setStatus("No edits suggested.");
            })
          }
        >
          Proofread
        </button>
        <button
          disabled={busy || !activePath}
          onClick={() =>
            activePath &&
            run("Verifying", () => api.aiVerifyNote(activePath, true), (res) => {
              setVerifyRes(res);
            })
          }
        >
          Verify
        </button>
        <button
          disabled={busy}
          onClick={() =>
            run("Digest", () => api.aiDigest(7), (res) => {
              setDigest(res);
            })
          }
        >
          Digest
        </button>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          const q = askQuery.trim();
          if (!q) return;
          run("Asking vault", () => api.aiAskVault(q, 5), (res) => setRagAnswer(res));
        }}
        style={{ display: "flex", gap: 4, marginBottom: 6 }}
      >
        <input
          className="text-input"
          placeholder="Ask your vault…"
          value={askQuery}
          onChange={(e) => setAskQuery(e.target.value)}
          style={{ flex: 1, minWidth: 0 }}
        />
        <button type="submit" disabled={busy}>Ask</button>
      </form>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          const idea = diagramPrompt.trim();
          if (!idea || !activePath) return;
          run("Generating diagram", () => api.aiGenerateMermaid(idea, "full"), (code) => {
            onAppendMarkdown(`\n\n\`\`\`mermaid\n${code}\n\`\`\`\n`);
            setDiagramPrompt("");
          });
        }}
        style={{ display: "flex", gap: 4, marginBottom: 8 }}
      >
        <input
          className="text-input"
          placeholder="Mermaid idea…"
          value={diagramPrompt}
          onChange={(e) => setDiagramPrompt(e.target.value)}
          style={{ flex: 1, minWidth: 0 }}
        />
        <button type="submit" disabled={busy || !activePath}>Diagram</button>
      </form>

      {status && (
        <div style={{ fontSize: 11, color: "var(--muted)", marginBottom: 6 }}>{status}</div>
      )}

      {edits.map((ed, idx) => (
        <div
          key={`${idx}-${ed.original.slice(0, 12)}`}
          style={{
            border: "1px solid var(--border)",
            borderRadius: 6,
            padding: 8,
            marginBottom: 6,
            fontSize: 11,
          }}
        >
          <div style={{ opacity: 0.75, marginBottom: 3 }}>{ed.reason}</div>
          <div style={{ color: "#f87171" }}>- {ed.original}</div>
          <div style={{ color: "#4ade80", marginBottom: 4 }}>+ {ed.replacement}</div>
          <div style={{ display: "flex", gap: 4 }}>
            <button
              onClick={() => {
                onApplyText(ed.original, ed.replacement);
                setEdits((prev) => prev.filter((_, i) => i !== idx));
              }}
            >
              Accept
            </button>
            <button onClick={() => setEdits((prev) => prev.filter((_, i) => i !== idx))}>
              Reject
            </button>
          </div>
        </div>
      ))}

      {verifyRes && (
        <div style={{ marginBottom: 8 }}>
          {verifyRes.reports.map((rep, i) => (
            <div
              key={i}
              style={{
                border: "1px solid var(--border)",
                borderRadius: 6,
                padding: 8,
                marginBottom: 6,
                fontSize: 11,
              }}
            >
              <strong style={{ color: rep.verdict === "supported" ? "#4ade80" : rep.verdict === "disputed" ? "#f87171" : "#fbbf24" }}>
                {rep.verdict.replace("_", " ")}
              </strong>
              <div>{rep.claim}</div>
              <div style={{ opacity: 0.75 }}>{rep.explanation}</div>
            </div>
          ))}
          {verifyRes.reports.some((r) => r.sources.length > 0) && (
            <button
              onClick={() => {
                const seen = new Set<string>();
                const lines: string[] = [];
                for (const r of verifyRes.reports) {
                  for (const s of r.sources) {
                    if (!seen.has(s.url)) {
                      seen.add(s.url);
                      lines.push(`- [${s.title || s.url}](${s.url})`);
                    }
                  }
                }
                if (lines.length > 0) {
                  onAppendMarkdown(`\n\n## Sources\n${lines.join("\n")}\n`);
                }
              }}
            >
              Insert Sources
            </button>
          )}
        </div>
      )}

      {ragAnswer && (
        <div
          style={{
            border: "1px solid var(--border)",
            borderRadius: 6,
            padding: 8,
            marginBottom: 8,
            fontSize: 11,
          }}
        >
          <div style={{ whiteSpace: "pre-wrap", marginBottom: 4 }}>{ragAnswer.answer}</div>
          {ragAnswer.sources.map((s) => (
            <button
              key={s.note_path}
              style={{ display: "block", fontSize: 11, marginTop: 2 }}
              onClick={() => onOpenNote(s.note_path)}
            >
              [[{s.note_path}]]
            </button>
          ))}
        </div>
      )}

      {digest && (
        <div
          style={{
            border: "1px solid var(--border)",
            borderRadius: 6,
            padding: 8,
            marginBottom: 8,
            fontSize: 11,
          }}
        >
          <div style={{ whiteSpace: "pre-wrap", marginBottom: 4 }}>{digest}</div>
          <button
            onClick={() => {
              onAppendMarkdown(`\n\n## Weekly Digest\n\n${digest}\n`);
              setDigest(null);
            }}
          >
            Insert Digest
          </button>
        </div>
      )}
    </div>
  );
}
