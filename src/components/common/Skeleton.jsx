import React from 'react';

// Shimmer placeholders (styles/loading.css). Screen reader ko ek hi "Loading" sunai de — andar sab aria-hidden.
// Har shape asal layout jaisi rakho taake data aane par page uchhle nahi.

const w = (i, list) => list[i % list.length];

export function Skel({ className = '', style, width, height, round }) {
  return (
    <span
      aria-hidden="true"
      className={`skel ${className}`}
      style={{ width, height, ...(round ? { borderRadius: '50%' } : {}), ...style }}
    />
  );
}

function Wrap({ label = 'Loading', className = '', style, children }) {
  return (
    <div className={`skel-wrap ${className}`} role="status" aria-busy="true" aria-live="polite" style={style}>
      <span className="sr-only" style={SR}>{label}</span>
      {children}
    </div>
  );
}
const SR = { position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap' };

/** Paragraph jaisi lines */
export function SkeletonLines({ lines = 3, label, style }) {
  return (
    <Wrap label={label} style={style}>
      {Array.from({ length: lines }, (_, i) => (
        <Skel key={i} className="skel-line" width={i === lines - 1 ? '55%' : w(i, ['100%', '92%', '84%'])} />
      ))}
    </Wrap>
  );
}

/** Avatar + 2 lines wali list (inbox, activity, sessions, needs-you) */
export function SkeletonList({ rows = 5, avatar = true, action = false, label, style, dense = false }) {
  return (
    <Wrap label={label} style={{ gap: dense ? 12 : 16, ...style }}>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="skel-row">
          {avatar && <Skel className="skel-circle" width={36} height={36} />}
          <div className="skel-grow">
            <Skel className="skel-line" width={w(i, ['46%', '38%', '52%', '34%'])} />
            <Skel className="skel-line sm" width={w(i, ['78%', '64%', '70%', '58%'])} />
          </div>
          {action && <Skel className="skel-btn" width={72} height={28} />}
        </div>
      ))}
    </Wrap>
  );
}

/** Table: header + rows (cols = column count). bare = sirf <tr> rows (kisi table ke tbody mein) */
export function SkeletonTable({ rows = 6, cols = 5, label, style, bare = false }) {
  const body = Array.from({ length: rows }, (_, r) => (
    <tr key={r} aria-hidden="true">
      {Array.from({ length: cols }, (_, c) => (
        <td key={c}>
          <Skel className={c === 0 ? 'skel-line' : 'skel-line sm'} width={c === 0 ? w(r, ['72%', '60%', '80%']) : w(r + c, ['56%', '40%', '64%', '48%'])} />
          {c === 0 && <Skel className="skel-line sm" width="40%" style={{ marginTop: 7 }} />}
        </td>
      ))}
    </tr>
  ));
  if (bare) return <>{body}</>;
  return (
    <Wrap label={label} style={style}>
      <div style={{ overflowX: 'auto' }}>
        <table className="skel-table">
          <thead>
            <tr>{Array.from({ length: cols }, (_, c) => <th key={c}><Skel /></th>)}</tr>
          </thead>
          <tbody>{body}</tbody>
        </table>
      </div>
    </Wrap>
  );
}

/** Cards grid (listings, projects, RTO entries). image = upar photo block */
export function SkeletonCards({ count = 6, image = true, label, style }) {
  return (
    <Wrap label={label} style={style}>
      <div className="skel-cards">
        {Array.from({ length: count }, (_, i) => (
          <div key={i} className="card skel-card">
            {image && <Skel height={130} style={{ borderRadius: 10 }} />}
            <Skel className="skel-line lg" width={w(i, ['70%', '58%', '76%'])} />
            <Skel className="skel-line sm" width={w(i, ['48%', '40%', '54%'])} />
            <div className="skel-row" style={{ marginTop: 4 }}>
              <Skel className="skel-chip" />
              <Skel className="skel-chip" width={56} />
            </div>
          </div>
        ))}
      </div>
    </Wrap>
  );
}

/** KPI tiles */
export function SkeletonStats({ count = 4, label, style }) {
  return (
    <Wrap label={label} style={style}>
      <div className="skel-stats">
        {Array.from({ length: count }, (_, i) => (
          <div key={i} className="card skel-card">
            <Skel className="skel-line sm" width="50%" />
            <Skel height={26} width={w(i, ['60%', '45%', '55%'])} />
            <Skel className="skel-line sm" width="70%" />
          </div>
        ))}
      </div>
    </Wrap>
  );
}

/** Detail / form page: title, meta, then sections of label + field */
export function SkeletonDetail({ sections = 2, fields = 4, media = false, label, style }) {
  return (
    <Wrap label={label} style={{ gap: 18, ...style }}>
      <div className="skel-row" style={{ justifyContent: 'space-between' }}>
        <div className="skel-grow" style={{ maxWidth: 520 }}>
          <Skel className="skel-title" width="60%" />
          <Skel className="skel-line sm" width="40%" />
        </div>
        <Skel className="skel-btn" />
      </div>
      {media && <Skel height={220} style={{ borderRadius: 12 }} />}
      {Array.from({ length: sections }, (_, s) => (
        <div key={s} className="card" style={{ padding: 18, display: 'grid', gap: 14 }}>
          <Skel className="skel-line lg" width="30%" />
          <div style={{ display: 'grid', gap: 14, gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 220px), 1fr))' }}>
            {Array.from({ length: fields }, (_, f) => (
              <div key={f} style={{ display: 'grid', gap: 7 }}>
                <Skel className="skel-line sm" width="38%" />
                <Skel height={38} />
              </div>
            ))}
          </div>
        </div>
      ))}
    </Wrap>
  );
}

/** Chart jagah (bars) */
export function SkeletonChart({ height = 180, bars = 14, label, style }) {
  return (
    <Wrap label={label} style={style}>
      <div style={{ height, display: 'flex', alignItems: 'flex-end', gap: 6, padding: '8px 4px' }} aria-hidden="true">
        {Array.from({ length: bars }, (_, i) => (
          <Skel key={i} style={{ flex: 1, borderRadius: 4 }} height={`${w(i, [42, 66, 30, 80, 55, 70, 38, 60, 48, 74, 35, 62, 50, 68])}%`} />
        ))}
      </div>
    </Wrap>
  );
}
