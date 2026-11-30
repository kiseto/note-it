import { ImageResponse } from "next/og";

export const alt =
  "Note It! — Local-first sticky-note workspace with pastel notes on a charcoal canvas";
export const size = {
  width: 1200,
  height: 630,
};
export const contentType = "image/png";

export default function OpenGraphImage() {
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
                fontSize: "36px",
                fontWeight: 800,
                letterSpacing: "-0.03em",
              }}
            >
              note it!
            </div>
            <div style={{ display: "flex", gap: "8px", marginLeft: "6px" }}>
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
              fontSize: "18px",
              color: "#A1A5B0",
              border: "1px solid rgba(255,255,255,0.14)",
              borderRadius: "999px",
              padding: "8px 18px",
              backgroundColor: "rgba(28,30,35,0.9)",
            }}
          >
            Local-first sticky-note workspace
          </div>
        </div>

        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "44px",
          }}
        >
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              maxWidth: "560px",
              gap: "18px",
            }}
          >
            <div
              style={{
                display: "flex",
                fontSize: "52px",
                fontWeight: 700,
                lineHeight: 1.12,
                letterSpacing: "-0.03em",
              }}
            >
              A calm sticky-note canvas that stays on your device.
            </div>
            <div
              style={{
                display: "flex",
                fontSize: "22px",
                lineHeight: 1.45,
                color: "#B4B8C4",
              }}
            >
              Freeform canvas and mobile list views. Saved in your browser by
              default with portable JSON backups and optional PostgreSQL.
            </div>
          </div>

          {/* Three pastel sticky notes */}
          <div
            style={{
              display: "flex",
              position: "relative",
              width: "460px",
              height: "330px",
            }}
          >
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                position: "absolute",
                top: "12px",
                left: "0px",
                width: "220px",
                height: "180px",
                borderRadius: "16px",
                backgroundColor: "#FAF0B8",
                border: "2px solid #DEC96A",
                color: "#231E10",
                overflow: "hidden",
              }}
            >
              <div
                style={{
                  display: "flex",
                  height: "34px",
                  backgroundColor: "#F2E398",
                  borderBottom: "1px solid #DEC96A",
                  padding: "0 12px",
                  alignItems: "center",
                  fontSize: "13px",
                  fontWeight: 600,
                }}
              >
                To do
              </div>
              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  padding: "12px 14px",
                  gap: "6px",
                }}
              >
                <div style={{ display: "flex", fontSize: "16px", fontWeight: 700 }}>
                  Morning priorities
                </div>
                <div style={{ display: "flex", fontSize: "13px", color: "#5C5130" }}>
                  Capture quick tasks and arrange them spatially.
                </div>
              </div>
            </div>

            <div
              style={{
                display: "flex",
                flexDirection: "column",
                position: "absolute",
                top: "124px",
                left: "110px",
                width: "220px",
                height: "180px",
                borderRadius: "16px",
                backgroundColor: "#D5ECD7",
                border: "2px solid #97C49D",
                color: "#142417",
                overflow: "hidden",
              }}
            >
              <div
                style={{
                  display: "flex",
                  height: "34px",
                  backgroundColor: "#BEE0C2",
                  borderBottom: "1px solid #97C49D",
                  padding: "0 12px",
                  alignItems: "center",
                  fontSize: "13px",
                  fontWeight: 600,
                }}
              >
                In progress
              </div>
              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  padding: "12px 14px",
                  gap: "6px",
                }}
              >
                <div style={{ display: "flex", fontSize: "16px", fontWeight: 700 }}>
                  4096 × 4096 canvas
                </div>
                <div style={{ display: "flex", fontSize: "13px", color: "#3A5940" }}>
                  Pan, zoom, keyboard nudge, and touch list view.
                </div>
              </div>
            </div>

            <div
              style={{
                display: "flex",
                flexDirection: "column",
                position: "absolute",
                top: "30px",
                left: "238px",
                width: "220px",
                height: "180px",
                borderRadius: "16px",
                backgroundColor: "#E2DAF9",
                border: "2px solid #B29FE3",
                color: "#1C1729",
                overflow: "hidden",
              }}
            >
              <div
                style={{
                  display: "flex",
                  height: "34px",
                  backgroundColor: "#D0C3F3",
                  borderBottom: "1px solid #B29FE3",
                  padding: "0 12px",
                  alignItems: "center",
                  fontSize: "13px",
                  fontWeight: 600,
                }}
              >
                Done
              </div>
              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  padding: "12px 14px",
                  gap: "6px",
                }}
              >
                <div style={{ display: "flex", fontSize: "16px", fontWeight: 700 }}>
                  JSON backups
                </div>
                <div style={{ display: "flex", fontSize: "13px", color: "#4D426B" }}>
                  IndexedDB default with atomic restore.
                </div>
              </div>
            </div>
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
            IndexedDB · JSON Backup &amp; Restore · Optional PostgreSQL
          </div>
          <div style={{ display: "flex", color: "#FAF0B8" }}>
            X 2048 · Y 2048
          </div>
        </div>
      </div>
    ),
    {
      ...size,
    }
  );
}
