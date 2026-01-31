// Lightweight visualizations (no external libs)

const Viz = (() => {
  function clamp(n, min, max) {
    return Math.max(min, Math.min(max, n));
  }

  function pct(n) {
    if (!Number.isFinite(n)) return '—';
    return `${Math.round(n * 1000) / 10}%`;
  }

  function colorForProb(p) {
    if (!Number.isFinite(p)) return '#9ca3af';
    if (p > 0.6) return '#10b981';
    if (p >= 0.4) return '#f59e0b';
    return '#ef4444';
  }

  function sparkline(canvas, points, opts = {}) {
    const ctx = canvas.getContext('2d');
    const dpr = window.devicePixelRatio || 1;
    const w = opts.width || canvas.clientWidth || 120;
    const h = opts.height || canvas.clientHeight || 36;
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);
    ctx.scale(dpr, dpr);

    ctx.clearRect(0, 0, w, h);

    if (!points || points.length < 2) {
      // placeholder line
      ctx.strokeStyle = 'rgba(255,255,255,0.12)';
      ctx.beginPath();
      ctx.moveTo(0, h / 2);
      ctx.lineTo(w, h / 2);
      ctx.stroke();
      return;
    }

    const ys = points.map(p => p.y);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);
    const pad = 2;

    const normX = (i) => (i / (points.length - 1)) * (w - pad * 2) + pad;
    const normY = (y) => {
      if (maxY === minY) return h / 2;
      return (h - pad) - ((y - minY) / (maxY - minY)) * (h - pad * 2);
    };

    // area fill
    ctx.beginPath();
    ctx.moveTo(normX(0), h - pad);
    points.forEach((p, i) => ctx.lineTo(normX(i), normY(p.y)));
    ctx.lineTo(normX(points.length - 1), h - pad);
    ctx.closePath();
    ctx.fillStyle = 'rgba(59,130,246,0.15)';
    ctx.fill();

    // line
    ctx.beginPath();
    points.forEach((p, i) => {
      const x = normX(i);
      const y = normY(p.y);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.strokeStyle = opts.stroke || '#60a5fa';
    ctx.lineWidth = 2;
    ctx.stroke();

    // last point
    const last = points[points.length - 1];
    ctx.fillStyle = opts.stroke || '#60a5fa';
    ctx.beginPath();
    ctx.arc(normX(points.length - 1), normY(last.y), 2.8, 0, Math.PI * 2);
    ctx.fill();
  }

  function gaugeSVG(prob) {
    const p = clamp(prob ?? 0, 0, 1);
    const angle = -90 + (p * 180);
    const color = colorForProb(p);
    const label = pct(p);

    return `
      <svg viewBox="0 0 200 120" width="100%" height="120" role="img" aria-label="Probability gauge">
        <defs>
          <linearGradient id="g" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stop-color="#ef4444"/>
            <stop offset="50%" stop-color="#f59e0b"/>
            <stop offset="100%" stop-color="#10b981"/>
          </linearGradient>
          <filter id="shadow" x="-50%" y="-50%" width="200%" height="200%">
            <feDropShadow dx="0" dy="2" stdDeviation="3" flood-color="rgba(0,0,0,0.45)"/>
          </filter>
        </defs>

        <path d="M 20 100 A 80 80 0 0 1 180 100" fill="none" stroke="url(#g)" stroke-width="14" stroke-linecap="round"/>
        <path d="M 20 100 A 80 80 0 0 1 180 100" fill="none" stroke="rgba(255,255,255,0.10)" stroke-width="18" stroke-linecap="round"/>

        <g filter="url(#shadow)" transform="translate(100 100) rotate(${angle})">
          <line x1="0" y1="0" x2="72" y2="0" stroke="${color}" stroke-width="4" stroke-linecap="round"/>
          <circle cx="0" cy="0" r="7" fill="#111827" stroke="${color}" stroke-width="3"/>
        </g>

        <text x="100" y="62" text-anchor="middle" font-size="28" fill="#f9fafb" font-weight="700">${label}</text>
        <text x="100" y="84" text-anchor="middle" font-size="12" fill="#9ca3af">YES probability</text>
      </svg>
    `;
  }

  function progressRingSVG(value0to100, label) {
    const v = clamp(Number(value0to100) || 0, 0, 100);
    const r = 22;
    const c = 2 * Math.PI * r;
    const off = c * (1 - v / 100);
    const color = v >= 70 ? '#ef4444' : v >= 40 ? '#f59e0b' : '#10b981';
    return `
      <svg viewBox="0 0 60 60" width="60" height="60" role="img" aria-label="${label}">
        <circle cx="30" cy="30" r="22" fill="none" stroke="rgba(255,255,255,0.10)" stroke-width="8"/>
        <circle cx="30" cy="30" r="22" fill="none" stroke="${color}" stroke-width="8" stroke-linecap="round"
          stroke-dasharray="${c}" stroke-dashoffset="${off}" transform="rotate(-90 30 30)"/>
        <text x="30" y="34" text-anchor="middle" font-size="14" fill="#f9fafb" font-weight="700">${Math.round(v)}</text>
      </svg>
    `;
  }

  return { pct, colorForProb, sparkline, gaugeSVG, progressRingSVG };
})();
