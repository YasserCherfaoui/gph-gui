import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { api } from "../api";

interface CanvasModalProps {
  dark: boolean;
  onClose: () => void;
}

export function CanvasModal({ dark, onClose }: CanvasModalProps) {
  const [canvases, setCanvases] = useState<{ path: string; size_bytes: number; modified_unix: number }[]>([]);
  const [active, setActive] = useState<string | null>(null);
  const [svg, setSvg] = useState<string>("");
  const [zoom, setZoom] = useState(1);

  useEffect(() => {
    void api
      .listCanvases()
      .then((list) => {
        setCanvases(list);
        if (list.length > 0) setActive(list[0].path);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!active) {
      setSvg("");
      return;
    }
    let cancelled = false;
    api
      .readCanvasSvg(active, dark)
      .then((markup) => {
        if (!cancelled) setSvg(markup);
      })
      .catch(() => {
        if (!cancelled) setSvg("");
      });
    return () => {
      cancelled = true;
    };
  }, [active, dark]);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card"
        style={{ width: "min(960px, 92vw)", height: "min(660px, 84vh)", display: "flex", flexDirection: "column" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="modal-header"
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            padding: "10px 14px",
            borderBottom: "1px solid var(--border)",
          }}
        >
          <strong>Canvas Viewer {active ? `· ${active}` : ""}</strong>
          <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
            <button onClick={() => setZoom((z) => Math.max(0.25, z - 0.25))}>−</button>
            <button onClick={() => setZoom(1)}>{Math.round(zoom * 100)}%</button>
            <button onClick={() => setZoom((z) => Math.min(4, z + 0.25))}>+</button>
            <button onClick={onClose} aria-label="Close canvas">
              <X size={16} />
            </button>
          </div>
        </div>
        <div style={{ flex: 1, display: "flex", minHeight: 0 }}>
          <div
            style={{
              width: 210,
              borderRight: "1px solid var(--border)",
              padding: 10,
              overflowY: "auto",
              display: "flex",
              flexDirection: "column",
              gap: 4,
            }}
          >
            {canvases.length === 0 ? (
              <div style={{ fontSize: 12, color: "var(--muted)" }}>
                No `.canvas` files found in vault.
              </div>
            ) : (
              canvases.map((c) => (
                <button
                  key={c.path}
                  className={c.path === active ? "active" : ""}
                  style={{ textAlign: "left", fontSize: 12 }}
                  onClick={() => {
                    setActive(c.path);
                    setZoom(1);
                  }}
                >
                  {c.path}
                </button>
              ))
            )}
          </div>
          <div style={{ flex: 1, overflow: "auto", padding: 16 }}>
            {svg ? (
              <div
                style={{
                  transform: `scale(${zoom})`,
                  transformOrigin: "top left",
                }}
                dangerouslySetInnerHTML={{ __html: svg }}
              />
            ) : (
              <div style={{ fontSize: 13, color: "var(--muted)" }}>
                Select a `.canvas` file to preview it.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
