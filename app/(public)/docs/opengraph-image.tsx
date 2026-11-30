import { ImageResponse } from "next/og";

export const alt =
  "Note It! Documentation — User guide for Canvas & List views, shortcuts, browser storage, JSON backups, and self-hosting";
export const size = {
  width: 1200,
  height: 630,
};
export const contentType = "image/png";

export default function DocsOpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          backgroundColor: "#151619",
          backgroundImage:
            "radial-gradient(circle, rgba(255,255,255,0.08) 1.5px, transparent 1.5px)",
          backgroundSize: "32px 32px",
          color: "#F4F4F6",
          padding: "56px 64px",
          fontFamily: "sans-serif",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "14px" }}>
            <div
              style={{
                display: "flex",
                fontSize: "34px",
                fontWeight: 800,
                letterSpacing: "-0.03em",
              }}
            >
              note it!
            </div>
            <div
              style={{
                display: "flex",
                fontSize: "18px",
                color: "#231E10",
                backgroundColor: "#FAF0B8",
                borderRadius: "999px",
                padding: "4px 14px",
                fontWeight: 600,
              }}
            >
              Documentation
            </div>
          </div>
          <div style={{ display: "flex", gap: "8px" }}>
            <div
              style={{
                width: "12px",
                height: "12px",
                borderRadius: "999px",
                backgroundColor: "#FAF0B8",
              }}
            />
            <div
              style={{
                width: "12px",
                height: "12px",
                borderRadius: "999px",
                backgroundColor: "#FAD8C4",
              }}
            />
            <div
              style={{
                width: "12px",
                height: "12px",
                borderRadius: "999px",
                backgroundColor: "#D5ECD7",
              }}
            />
            <div
              style={{
                width: "12px",
                height: "12px",
                borderRadius: "999px",
                backgroundColor: "#E2DAF9",
              }}
            />
          </div>
        </div>

        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: "20px",
            maxWidth: "920px",
          }}
        >
          <div
            style={{
              display: "flex",
              fontSize: "56px",
              fontWeight: 700,
              lineHeight: 1.1,
              letterSpacing: "-0.03em",
            }}
          >
            User Guide &amp; Reference
          </div>
          <div
            style={{
              display: "flex",
              fontSize: "24px",
              lineHeight: 1.45,
              color: "#B4B8C4",
            }}
          >
            Learn how to create, organize, and back up sticky notes across
            Canvas and List views, keyboard and mobile controls, IndexedDB
            storage, and optional PostgreSQL self-hosting.
          </div>

          <div style={{ display: "flex", gap: "12px", marginTop: "8px" }}>
            {[
              { label: "Canvas & List", bg: "#FAF0B8", fg: "#231E10" },
              { label: "Shortcuts & Touch", bg: "#FAD8C4", fg: "#271913" },
              { label: "IndexedDB & Backup", bg: "#D5ECD7", fg: "#142417" },
              { label: "Self-Hosting", bg: "#E2DAF9", fg: "#1C1729" },
            ].map((item) => (
              <div
                key={item.label}
                style={{
                  display: "flex",
                  backgroundColor: item.bg,
                  color: item.fg,
                  borderRadius: "10px",
                  padding: "10px 16px",
                  fontSize: "17px",
                  fontWeight: 600,
                }}
              >
                {item.label}
              </div>
            ))}
          </div>
        </div>

        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            borderTop: "1px solid rgba(255,255,255,0.1)",
            paddingTop: "20px",
            fontSize: "17px",
            color: "#8E93A0",
          }}
        >
          <div style={{ display: "flex" }}>
            Getting started · Controls · Storage · Backups · FAQ
          </div>
          <div style={{ display: "flex", color: "#FAF0B8" }}>/docs</div>
        </div>
      </div>
    ),
    {
      ...size,
    }
  );
}
