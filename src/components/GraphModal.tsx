import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { api } from "../api";
import type { GraphSnapshot } from "../types";

interface GraphModalProps {
  activePath: string | null;
  onClose: () => void;
  onOpenNote: (path: string) => void;
}

export function GraphModal({ activePath, onClose, onOpenNote }: GraphModalProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [snap, setSnap] = useState<GraphSnapshot | null>(null);
  const [localOnly, setLocalOnly] = useState(false);
  const [includeOrphans, setIncludeOrphans] = useState(true);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const dragRef = useRef<{ active: boolean; lx: number; ly: number }>({
    active: false,
    lx: 0,
    ly: 0,
  });

  useEffect(() => {
    let cancelled = false;
    api
      .getGraph(localOnly && activePath ? activePath : undefined, 2, includeOrphans)
      .then((data) => {
        if (!cancelled) setSnap(data);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [localOnly, includeOrphans, activePath]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !snap) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const styles = getComputedStyle(document.documentElement);
    const bg = styles.getPropertyValue("--bg").trim() || "#141417";
    const accent = styles.getPropertyValue("--accent").trim() || "#8b5cf6";
    const muted = styles.getPropertyValue("--muted").trim() || "#8e8e9e";
    const text = styles.getPropertyValue("--text").trim() || "#e8e8ee";

    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    ctx.save();
    ctx.translate(w / 2 + pan.x, h / 2 + pan.y);
    ctx.scale(zoom, zoom);
    ctx.translate(-snap.width / 2, -snap.height / 2);

    const pos = new Map(snap.nodes.map((n) => [n.id, n]));
    ctx.strokeStyle = muted;
    ctx.globalAlpha = 0.45;
    ctx.lineWidth = 1.2 / zoom;
    for (const e of snap.edges) {
      const a = pos.get(e.source);
      const b = pos.get(e.target);
      if (!a || !b) continue;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    ctx.font = "11px -apple-system, BlinkMacSystemFont, sans-serif";
    ctx.textAlign = "center";
    for (const n of snap.nodes) {
      const r = Math.min(16, 6 + Math.min(8, n.degree) * 1.3);
      ctx.fillStyle = n.id === activePath ? "#34d399" : accent;
      ctx.beginPath();
      ctx.arc(n.x, n.y, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = text;
      ctx.fillText(n.title, n.x, n.y + r + 13);
    }
    ctx.restore();
  }, [snap, zoom, pan, activePath]);

  const hitTestNode = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas || !snap) return null;
    const rect = canvas.getBoundingClientRect();
    const cx = ((clientX - rect.left) / rect.width) * canvas.width;
    const cy = ((clientY - rect.top) / rect.height) * canvas.height;
    const gx = (cx - canvas.width / 2 - pan.x) / zoom + snap.width / 2;
    const gy = (cy - canvas.height / 2 - pan.y) / zoom + snap.height / 2;
    for (const n of snap.nodes) {
      const r = Math.min(18, 9 + Math.min(8, n.degree) * 1.3);
      if (Math.hypot(gx - n.x, gy - n.y) <= r) return n;
    }
    return null;
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card"
        style={{ width: "min(920px, 92vw)", height: "min(640px, 84vh)", display: "flex", flexDirection: "column" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "10px 14px", borderBottom: "1px solid var(--border)" }}>
          <strong>
            Graph View {snap ? `· ${snap.nodes.length} nodes, ${snap.edges.length} edges` : ""}
          </strong>
          <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
            <button onClick={() => setLocalOnly(false)} className={!localOnly ? "active" : ""}>
              Global
            </button>
            <button onClick={() => setLocalOnly(true)} className={localOnly ? "active" : ""}>
              Local
            </button>
            <button
              onClick={() => setIncludeOrphans((v) => !v)}
              className={includeOrphans ? "active" : ""}
            >
              Orphans
            </button>
            <button onClick={() => setZoom((z) => Math.max(0.3, z - 0.2))}>−</button>
            <button
              onClick={() => {
                setZoom(1);
                setPan({ x: 0, y: 0 });
              }}
            >
              {Math.round(zoom * 100)}%
            </button>
            <button onClick={() => setZoom((z) => Math.min(4, z + 0.2))}>+</button>
            <button onClick={onClose} aria-label="Close graph">
              <X size={16} />
            </button>
          </div>
        </div>
        <div style={{ flex: 1, overflow: "hidden", position: "relative" }}>
          <canvas
            ref={canvasRef}
            width={900}
            height={560}
            style={{ width: "100%", height: "100%", cursor: "grab" }}
            onWheel={(e) => {
              e.preventDefault();
              setZoom((z) => Math.min(4, Math.max(0.3, z + (e.deltaY < 0 ? 0.12 : -0.12))));
            }}
            onMouseDown={(e) => {
              dragRef.current = { active: true, lx: e.clientX, ly: e.clientY };
            }}
            onMouseMove={(e) => {
              if (!dragRef.current.active) return;
              const dx = e.clientX - dragRef.current.lx;
              const dy = e.clientY - dragRef.current.ly;
              dragRef.current.lx = e.clientX;
              dragRef.current.ly = e.clientY;
              setPan((p) => ({ x: p.x + dx, y: p.y + dy }));
            }}
            onMouseUp={() => {
              dragRef.current.active = false;
            }}
            onMouseLeave={() => {
              dragRef.current.active = false;
            }}
            onClick={(e) => {
              const hit = hitTestNode(e.clientX, e.clientY);
              if (hit) {
                onOpenNote(hit.id);
                onClose();
              }
            }}
          />
        </div>
      </div>
    </div>
  );
}
